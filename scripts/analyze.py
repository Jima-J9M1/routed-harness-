"""Turn runs/ into the RESULTS tables. Every number in RESULTS.md comes from this script.

    python3 scripts/analyze.py --tasks tasks/tuning.txt  > results/tuning.md
    python3 scripts/analyze.py --tasks tasks/heldout.txt > results/heldout.md

Reads, for every trial under runs/<CONFIG>/<job>/<trial>/:
  result.json                 Harbor: reward, timings, exception
  agent/pi.txt                Pi: one message_end per LLM call (usage, durationMs, model, error)
  agent/routed/decisions.jsonl our plugin: decisions, switches, decision time
Also writes results/trials.csv (one row per trial) so any table row can be checked by hand.

Costs: what we paid (0, free tier) is reported separately; list-price costs use the pool's published prices
(configs/models-nvidia.yaml) and a repricing at a reference model (default: Claude Sonnet 4.6 from plugin/models.yaml,
the model we assume Copperline runs). Both are ESTIMATES.
Statistics: paired differences against A over tasks both configs ran (mean of attempts per task), 95% t-interval,
and the smallest pass-rate drop the design could detect (80% power, two-sided 5%).
"""
import argparse
import csv
import json
import math
import re
import statistics
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "scripts"))


def load_yaml_models(path):
    """Minimal reader for our models.yaml layout (models: list of flat maps)."""
    models, cur = {}, None
    for raw in Path(path).read_text().splitlines():
        line = re.sub(r"(^|\s)#.*$", "", raw).rstrip()
        m = re.match(r"^\s*-\s+id:\s*(\S+)", line)
        if m:
            cur = {"id": m.group(1)}
            models[cur["id"]] = cur
            continue
        m = re.match(r"^\s+(\w+):\s*(\S+)$", line)
        if cur is not None and m:
            k, v = m.groups()
            try:
                cur[k] = float(v)
            except ValueError:
                cur[k] = v
    return models


def cost(u, p):
    """Dollars for one call at price sheet p ($/M). Cache write is never cheaper than input (finding F3)."""
    w = max(p["input"], p.get("write", p["input"]))
    return {"uncached": u["input"] * p["input"] / 1e6, "cached": u["cacheRead"] * p["read"] / 1e6 + u["cacheWrite"] * w / 1e6,
            "output": u["output"] * p["output"] / 1e6}


T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
        2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042]
T80 = [1.376, 1.061, 0.978, 0.941, 0.920, 0.906, 0.896, 0.889, 0.883, 0.879, 0.876, 0.873, 0.870, 0.868, 0.866,
       0.865, 0.863, 0.862, 0.861, 0.860, 0.859, 0.858, 0.858, 0.857, 0.856, 0.856, 0.855, 0.855, 0.854, 0.854]
t975 = lambda df: T975[min(df, 30) - 1] if df >= 1 else float("nan")
t80 = lambda df: T80[min(df, 30) - 1] if df >= 1 else float("nan")


def pct(xs, q):
    if not xs:
        return float("nan")
    xs = sorted(xs)
    k = (len(xs) - 1) * q
    lo, hi = math.floor(k), math.ceil(k)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def read_trial(d: Path, config: str, list_prices, ref):
    r = json.loads((d / "result.json").read_text())
    exc = (r.get("exception_info") or {}).get("exception_type")
    reward = ((r.get("verifier_result") or {}).get("rewards") or {}).get("reward")
    t = {"config": config, "task": r["task_name"].split("/", 1)[1], "trial": r["trial_name"], "job": d.parent.name,
         "reward": reward, "exception": exc or "", "started": r.get("started_at"), "finished": r.get("finished_at")}
    ae = r.get("agent_execution") or {}
    from datetime import datetime
    ts = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00")) if s else None
    t["wall_s"] = (ts(r["finished_at"]) - ts(r["started_at"])).total_seconds() if r.get("finished_at") else None
    t["agent_s"] = (ts(ae["finished_at"]) - ts(ae["started_at"])).total_seconds() if ae.get("finished_at") else None
    calls, lat, models, errors = [], [], {}, 0
    pi = d / "agent" / "pi.txt"
    if pi.exists():
        for line in pi.read_text(errors="replace").splitlines():
            if '"message_end"' not in line:
                continue
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            m = e.get("message") or {}
            if m.get("role") != "assistant" or not m.get("usage"):
                continue
            u = {k: m["usage"].get(k, 0) or 0 for k in ("input", "cacheRead", "cacheWrite", "output")}
            calls.append((m.get("model") or "", u))
            if m.get("durationMs"):
                lat.append(m["durationMs"] / 1000)
            if m.get("errorMessage"):
                errors += 1
            models[m.get("model")] = models.get(m.get("model"), 0) + 1
    t["calls"], t["call_errors"] = len(calls), errors
    t["latencies"] = lat
    for k in ("input", "cacheRead", "cacheWrite", "output"):
        t[k] = sum(u[k] for _, u in calls)
    prompt = t["input"] + t["cacheRead"] + t["cacheWrite"]
    t["cache_hit"] = t["cacheRead"] / prompt if prompt else None
    lc = {"uncached": 0.0, "cached": 0.0, "output": 0.0}
    rc = {"uncached": 0.0, "cached": 0.0, "output": 0.0}
    for model, u in calls:
        if model in list_prices:
            for k, v in cost(u, list_prices[model]).items():
                lc[k] += v
        for k, v in cost(u, ref).items():
            rc[k] += v
    t.update({f"list_{k}": v for k, v in lc.items()}, list_total=sum(lc.values()))
    t.update({f"ref_{k}": v for k, v in rc.items()}, ref_total=sum(rc.values()))
    t["paid"] = 0.0
    t["models"] = ";".join(f"{k.split('/')[-1]}:{v}" for k, v in models.items())
    switches, decide = 0, []
    dj = d / "agent" / "routed" / "decisions.jsonl"
    if dj.exists():
        for line in dj.read_text().splitlines():
            try:
                e = json.loads(line)
            except json.JSONDecodeError:
                continue
            if e.get("ev") == "decision":
                if e.get("action") == "switch" and e.get("applied"):
                    switches += 1
                if "decideMs" in e:
                    decide.append(e["decideMs"])
    t["switches"], t["decide_ms_total"] = switches, sum(decide)
    return t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tasks", required=True, help="task list file; only these tasks are counted")
    ap.add_argument("--runs", default=str(REPO / "runs"))
    ap.add_argument("--configs", default="A,B,C,D,E,F")
    ap.add_argument("--pool", default=str(REPO / "configs/models-nvidia.yaml"))
    ap.add_argument("--ref-pool", default=str(REPO / "plugin/models.yaml"))
    ap.add_argument("--ref-model", default="anthropic/claude-sonnet-4.6")
    ap.add_argument("--after", default="", help="only trials started at or after this ISO time (held-out: after the tag)")
    ap.add_argument("--csv", default=str(REPO / "results/trials.csv"))
    a = ap.parse_args()

    tasks = [l.strip() for l in Path(a.tasks).read_text().splitlines() if l.strip() and not l.startswith("#")]
    list_prices, ref = load_yaml_models(a.pool), load_yaml_models(a.ref_pool)[a.ref_model]
    trials = []
    for c in a.configs.split(","):
        for rj in sorted(Path(a.runs, c).glob("*/*/result.json")):
            t = read_trial(rj.parent, c, list_prices, ref)
            if t["task"] in tasks and (not a.after or (t["started"] or "") >= a.after):
                trials.append(t)

    Path(a.csv).parent.mkdir(parents=True, exist_ok=True)
    cols = ["config", "task", "trial", "job", "reward", "exception", "started", "wall_s", "agent_s", "calls", "call_errors",
            "input", "cacheRead", "cacheWrite", "output", "cache_hit", "switches", "decide_ms_total", "models", "paid",
            "list_uncached", "list_cached", "list_output", "list_total", "ref_uncached", "ref_cached", "ref_output", "ref_total"]
    with open(a.csv, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        w.writerows(trials)

    out = []
    p = out.append
    p(f"Generated by `scripts/analyze.py --tasks {a.tasks}{' --after ' + a.after if a.after else ''}`. "
      f"Per-trial rows: `{Path(a.csv).resolve().relative_to(REPO) if Path(a.csv).resolve().is_relative_to(REPO) else a.csv}`.\n")
    p("Agent time = Pi's run inside the container (comparable across configs). Wall time also includes container setup "
      "and the first image download, which falls on whichever config ran first for a task.\n")
    p("Costs are estimates: we paid $0 (free tier). 'List' = published prices of our pool's models; "
      f"'Ref' = the same tokens repriced at {a.ref_model} (the model we assume Copperline runs).\n")
    p("| Config | Trials | Infra errors | Passed | Pass rate | List $/passed task (uncached / cached / output) | "
      "Ref $/passed task | Cache hit | Latency/call median, p90 (s) | Agent time/task median (s) | Wall/task median (s) | Plugin decide ms/task | Switches/task |")
    p("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    by_cfg = {}
    for t in trials:
        by_cfg.setdefault(t["config"], []).append(t)
    for c, ts in by_cfg.items():
        scored = [t for t in ts if t["reward"] is not None]
        passed = [t for t in scored if t["reward"] >= 1]
        n_pass = len(passed)
        per = lambda k: sum(t[k] for t in ts) / n_pass if n_pass else float("nan")
        lat = [x for t in ts for x in t["latencies"]]
        hits = [t["cache_hit"] for t in ts if t["cache_hit"] is not None]
        money = (f"${per('list_total'):.4f} ({per('list_uncached'):.4f} / {per('list_cached'):.4f} / {per('list_output'):.4f}) | "
                 f"${per('ref_total'):.3f}") if n_pass else "n/a (no task passed) | n/a"
        p(f"| {c} | {len(ts)} | {len(ts) - len(scored)} | {n_pass} | {n_pass / len(scored):.0%} | "
          f"{money} |"
          f" {statistics.mean(hits):.0%} | {pct(lat, .5):.1f}, {pct(lat, .9):.1f} | "
          f"{pct([t['agent_s'] for t in scored if t['agent_s']], .5):.0f} | {pct([t['wall_s'] for t in scored if t['wall_s']], .5):.0f} | {statistics.mean([t['decide_ms_total'] for t in ts]):.1f} | "
          f"{statistics.mean([t['switches'] for t in ts]):.1f} |"
          if scored else f"| {c} | {len(ts)} | {len(ts)} | 0 | n/a | | | | | | | | |")

    def task_mean(c):
        m = {}
        for t in by_cfg.get(c, []):
            if t["reward"] is not None:
                m.setdefault(t["task"], []).append(t["reward"])
        return {k: statistics.mean(v) for k, v in m.items()}

    base = task_mean("A")
    p("\nPaired pass-rate difference against A (per task: mean over attempts; infra errors excluded):\n")
    p("| Config | Paired tasks | Mean difference | 95% CI | Smallest detectable drop (observed sd) | (if sd = 0.5) |")
    p("|---|---|---|---|---|---|")
    for c in by_cfg:
        if c == "A":
            continue
        other = task_mean(c)
        common = sorted(set(base) & set(other))
        n = len(common)
        if n < 2:
            p(f"| {c} | {n} | n/a | n/a | n/a | n/a |")
            continue
        diffs = [other[k] - base[k] for k in common]
        mean, sd = statistics.mean(diffs), statistics.stdev(diffs)
        half = t975(n - 1) * sd / math.sqrt(n)
        mde = (t975(n - 1) + t80(n - 1)) * sd / math.sqrt(n)
        mde_half = (t975(n - 1) + t80(n - 1)) * 0.5 / math.sqrt(n)
        p(f"| {c} | {n} | {mean:+.2f} | [{mean - half:+.2f}, {mean + half:+.2f}] | {mde:.2f} | {mde_half:.2f} |")
    p("\nA drop smaller than the 'smallest detectable drop' could be present and unseen. "
      "When observed sd is 0 (all pairs agree), the second column gives the drop detectable if half the pairs disagreed.")
    print("\n".join(out))


if __name__ == "__main__":
    main()
