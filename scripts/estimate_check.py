#!/usr/bin/env python3
"""Test T6: the switch-cost estimate against the usage the provider reported.

For every decision in the traces, take the estimate for what the router chose
(stay or effort -> estimate.stay on the same model; switch -> estimate.switch on the new model) and compare it
with the input-side cost of the NEXT successful call, priced from the reported input / cacheRead / cacheWrite
at the same list prices (configs/models-nvidia.yaml). Calls that failed (429, 0 tokens) are skipped.

  python3 scripts/estimate_check.py traces/tuning/D traces/tuning/E
"""
import json, re, sys, statistics as st
from pathlib import Path

prices, cur = {}, None
for line in open("configs/models-nvidia.yaml"):
    if m := re.match(r"\s*- id: (\S+)", line): cur = m.group(1); prices[cur] = {}
    elif cur and (m := re.match(r"\s+(input|read|write): ([\d.]+)", line)): prices[cur][m.group(1)] = float(m.group(2))

def billed(u, model):
    p = prices[model]
    return (u["input"] * p["input"] + u["cacheRead"] * p["read"] + u["cacheWrite"] * p["write"]) / 1e6

rows = []
for root in sys.argv[1:]:
    for f in sorted(Path(root).glob("*.jsonl")):
        ev = [json.loads(l) for l in f.read_text().splitlines() if l.strip()]
        ev = [e for e in ev if "subtask" not in e]  # child records are not the parent's next call
        for i, d in enumerate(ev):
            if d.get("ev") != "decision" or not d.get("estimate") or not d.get("applied", True):
                continue
            kind = "switch" if d["action"] == "switch" else "stay"
            est = d["estimate"].get(kind)
            model = d["to"] if kind == "switch" else d["from"]
            nxt = next((e for e in ev[i + 1:] if e.get("ev") == "usage" and (e.get("input") or e.get("cacheRead"))), None)
            if est is None or not nxt or nxt.get("model") != model or model not in prices:
                continue
            b = billed({k: nxt.get(k) or 0 for k in ("input", "cacheRead", "cacheWrite")}, model)
            if b > 0:
                rows.append((kind, d["estimate"].get("warm"), est, b, (est - b) / b, f.name, d["call"], nxt.get("cacheRead") or 0))

def summ(name, r):
    if not r: print(f"{name}: none"); return
    err = [x[4] for x in r]
    a = [abs(e) for e in err]
    print(f"{name}: n={len(r)}  median error {st.median(err):+.1%}  median |error| {st.median(a):.1%}  "
          f"p90 |error| {sorted(a)[int(0.9 * (len(a) - 1))]:.1%}  within 25%: {sum(x <= .25 for x in a)}/{len(a)}  "
          f"total est ${sum(x[2] for x in r):.4f} vs billed ${sum(x[3] for x in r):.4f}")

summ("stay (warm cache)", [x for x in rows if x[0] == "stay" and x[1]])
summ("stay (cold cache)", [x for x in rows if x[0] == "stay" and not x[1]])
summ("switch", [x for x in rows if x[0] == "switch"])
sw = [x for x in rows if x[0] == "switch"]
print(f"switches whose next call read from cache anyway (estimate assumed cold): {sum(x[7] > 0 for x in sw)}/{len(sw)}")
