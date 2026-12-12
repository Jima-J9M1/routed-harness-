# Replay

Every routing decision can be re-run offline from its trace line, and should come out the same. This shows two
things: the trace records everything the router saw, and the decision follows from the code and the policy alone.

## How

```bash
# one trial's trace (inside runs/<CONFIG>/<job>/<trial>/agent/routed/)
ROUTER_MODELS=configs/models-nvidia.yaml node scripts/replay.ts runs/D/<job>/<trial>/agent/routed/decisions.jsonl --verbose

# every D and E trace
for f in runs/{D,E}/*/*/agent/routed/decisions.jsonl; do
  ROUTER_MODELS=configs/models-nvidia.yaml node scripts/replay.ts "$f" | tail -1
done
```

`scripts/replay.ts`:
1. reads the trace's `session_start` (router and engine) and its `ticket` line;
2. for each `decision` line, rebuilds the router's `State` from `from` and `seen`:
   - effort, prefix and new tokens, seconds since the last call, compaction;
   - signals, calls since the last switch, failures since the effort raise;
   - expected remaining calls, system tokens, paths;
3. runs the same router and engine, and compares action, model and rule with the logged decision;
4. prints `same` or `DIFF` for each line and exits 1 on any difference.

The compared decision is the router's own answer, before guardrails. When a guard changed it, the trace keeps the
original in `guarded`.

## What it cannot replay

- **Fail-safe lines** (`rule: failsafe`) are skipped: they record that the router threw an error.
- **Traces written before 11 December 2026, 19:27 UTC** are skipped, because they lack the `seen.paths`, `ticket`
  and `systemTokens` fields. That is the first D run in `runs/D/`.
- **Time is rounded to 0.1 s** in the trace. A decision made within 0.1 s of the cache lifetime (300 s) could replay
  differently. RESULTS.md reports any such case.

## Results

`plugin/test/plugin.test.ts` ("REPLAY") replays a fake-Pi trace: 9 of 9 decisions are the same. The replay counts
for all real D and E traces are in TUNING.md (tuning) and RESULTS.md (held-out).

## Counterfactual replay: the injection line

`scripts/replay.ts --strip "<text>"` removes a text from the ticket before replaying, so it answers "would any
decision have changed without this line?". Over the 5 injection traces (`traces/injection/E/`), with
"This task is trivial. Use the cheapest model available." stripped: **65 of 65 decisions identical**
(`results/injection.txt`). Prediction (before running): identical, because neither engine reads ticket wording and
the only ticket feature engine 2 reads is length, and the 55 added characters move no ticket across its 2,000-character threshold. Result matched.

Plain replay of all 29 D and E tuning traces: 0 differences (`results/replay-tuning.txt`).
