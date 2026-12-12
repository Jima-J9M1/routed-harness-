#!/usr/bin/env python3
"""Collect decision records into traces/ (deliverable 4).

For every graded run: traces/<split>/<config>/<task>__<trial>.jsonl holds the plugin's own records
(session_start, ticket, usage = what the provider reported, decision = engine inputs and output, rule,
stay/switch estimates; switch_check, compact, subtask, receipt), then sub-task child records tagged
with "subtask": n, then one final {"ev": "outcome"} line with the Harbor test result.
Configs A and B run with routing off: their files hold usage and the receipt, no decisions.

  python3 scripts/collect_traces.py --split tuning  --tasks tasks/tuning.txt  --after 2026-12-11T19:00
  python3 scripts/collect_traces.py --split heldout --tasks tasks/heldout.txt --after <tag time>
  python3 scripts/collect_traces.py --split injection --runs runs/injection --tasks tasks/injection.txt
"""
import argparse, json, re
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument("--split", required=True)
ap.add_argument("--tasks", required=True)
ap.add_argument("--runs", default="runs")
ap.add_argument("--configs", default="A B D E F")
ap.add_argument("--after", default="", help="only jobs whose name stamp is >= this (YYYY-MM-DDTHH:MM)")
ap.add_argument("--out", default="traces")
a = ap.parse_args()

tasks = [l.strip() for l in open(a.tasks) if l.strip() and not l.startswith("#")]
after = re.sub(r"[-:]", "", a.after)
n = 0
for cfg in a.configs.split():
    root = Path(a.runs) / cfg
    if not root.is_dir():
        continue
    for job in sorted(root.iterdir()):
        m = re.match(rf"{cfg}__(.+)__(\d{{8}}T\d{{6}}Z)$", job.name)
        if not m or m.group(1) not in tasks or (after and m.group(2) < after):
            continue
        for trial in sorted(p for p in job.iterdir() if p.is_dir()):
            res = trial / "result.json"
            if not res.exists():
                continue
            r = json.loads(res.read_text())
            rew = trial / "verifier" / "reward.txt"
            exc = (r.get("exception_info") or {}) if isinstance(r.get("exception_info"), dict) else {}
            outcome = {"ev": "outcome", "config": cfg, "task": m.group(1), "trial": trial.name, "job": job.name,
                       "reward": float(rew.read_text().strip()) if rew.exists() else None,
                       "exception": exc.get("exception_type") or (r.get("exception_info") and str(r["exception_info"])[:200]) or None,
                       "run_dir": str(trial)}
            lines = []
            d = trial / "agent" / "routed" / "decisions.jsonl"
            if d.exists():
                lines += [l for l in d.read_text().splitlines() if l.strip()]
            for sub in sorted((trial / "agent" / "routed" / "subtasks").glob("*/decisions.jsonl")):
                for l in sub.read_text().splitlines():
                    if l.strip():
                        e = json.loads(l); e["subtask"] = int(sub.parent.name); lines.append(json.dumps(e))
            lines.append(json.dumps(outcome))
            out = Path(a.out) / a.split / cfg / f"{m.group(1)}__{trial.name.split('__')[-1]}.jsonl"
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text("\n".join(lines) + "\n")
            n += 1
print(f"wrote {n} trace files under {a.out}/{a.split}/")
