# Results

This file reports the **held-out** set (the 5 task ids in HELDOUT.md) and the choice of the best configuration.
Tuning-set detail is in TUNING.md. Every table here is made by `scripts/analyze.py` from `runs/`. Per-trial rows (tokens, cost, time, outcome) are in
`results/trials-*.csv`; the decision records behind each row are in `traces/<split>/<config>/`.
Costs are **estimates**: we paid $0 (NVIDIA free tier). "List" prices the reported tokens at each model's published
OpenRouter price (`configs/models-nvidia.yaml`, read 11 Dec 2026). "Ref" reprices the same tokens at Claude Sonnet 4.6
(`plugin/models.yaml`), the model we assume Copperline runs.

## Held-out set

A, B and E on the 5 staff tasks in HELDOUT.md, one attempt each, run after the frozen tag `final-freeze`
(12 Dec 10:37–15:02 UTC). Two earlier attempts were ruined by rate limits and are not used (KNOWN_GAPS 22).
Tables: `results/heldout-tables.md`; per trial: `results/trials-heldout.csv`; traces: `traces/heldout/`.

| Task | A | B | E |
|---|---|---|---|
| nesquena__hermes-webui-330_interface | 0 (82 calls) | 0 (68) | **1** (193) |
| pyinfra-dev__pyinfra-1679_interface | 0 (126) | 0 (60) | 0 (62) |
| sigma67__ytmusicapi-909_interface | 0 (127) | 0 (99) | 0 (154) |
| olofk__fusesoc-776_interface | **1** (67) | **1** (122) | 0 (692, timeout) |
| copier-org__copier-2646 | 0 (109, timeout) | 0 (178) | 0 (127, timeout) |
| **Passed** | **1 of 5** | **1 of 5** | **1 of 5** |

Every figure per configuration (from `results/heldout-tables.md`). Cost per passed task = total cost ÷ tasks
passed; each config passed 1 task, so it equals the total.

| Config | Trials | Infra errors | Passed | Pass rate | Total list $ | List $/passed task | Total Ref (Sonnet) $ | Ref $/passed task | Cache hit | Latency/call median, p90 (s) | Agent time/task median (s) | Plugin decide ms/task | Switches/task | Calls |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A | 5 | 0 | 1 | 20% | $1.633 | $1.633 | $11.14 | $11.14 | 93% | 4.7, **18.2** | 1440 | 0.0 | 0.0 | 511 |
| B | 5 | 0 | 1 | 20% | $0.114 | $0.114 | $8.78 | $8.78 | 96% | 2.4, 8.2 | 631 | 0.0 | 0.0 | 527 |
| E (best) | 5 | 0 | 1 | 20% | $0.611 | $0.611 | $27.93 | $27.93 | 93% | 3.1, 9.7 | 2684 | 29.4 | 5.0 | 1,228 |

Paired against A: **E +0.00, 95% CI [−0.88, +0.88], 5 tasks** (E won hermes-webui, lost fusesoc); B +0.00 (all
5 pairs agree). With 5 tasks the smallest detectable drop is about 83–118 points: **the held-out set cannot tell
these configs apart.** We report it as a check that nothing broke, not as evidence of equal quality.

### Where E (best) did worse than A

- **Cost at Sonnet prices: 2.5× A's** ($27.93 vs $11.14 per passed task).
- **fusesoc: A passed, E failed** (timed out after 692 calls).
- **Agent time: median 2684 s per task vs A's 1440 s**, because of more calls.

What the held-out set does show:
- **List cost fell, Sonnet-priced cost rose.** E's list cost was 37% of A's ($0.61 vs $1.63). But E made 2.4× as
  many calls, and priced at Sonnet (where all tokens cost the same) that is **2.5× A's cost** ($27.93 vs $11.14). Routing only saves when the price gap is larger than the extra calls the cheaper
  models need. That held on tuning (5×, TUNING.md) and failed here.
- **One loop made most of the cost.** fusesoc E: the router stepped down to the cheap model at call 9, stepped up
  once (call 62), stepped down again at call 71, and then made no further change for **560 calls** until the
  50-minute timeout. Nothing failed loudly, so no step-up rule fired. That run alone is $16.45 of E's $27.93
  Sonnet-priced cost. This is the stop-when-stuck gap (KNOWN_GAPS 21), now seen on held-out, on a task the cheap
  model *pinned alone* (B) solved in 122 calls.
- **Latency target (p90 ≤ 10 s per call) was met by E (9.7 s) and B (8.2 s), missed by A (18.2 s).**
- **No sub-tasks were used**: the coding model never called the `subtask` tool on held-out (KNOWN_GAPS 18).
- **Replay:** all 5 E traces replay with **0 differences** (1,037 decisions, `results/replay-heldout.txt`).
- **Switch estimate (T6) on held-out E** (`results/estimate-check-heldout.txt`): warm stays median error −3.8%,
  968 of 1,006 within 25%; switches median +11.9%, 15 of 25 within 25%; 15 of 25 switches still read cache on the
  next call (the switch-back overestimate, FAILURES section 4).


## Best configuration: **E** (engine 2, difficulty score)

Chosen on the tuning set, before the freeze:
- highest pass count (6 of 14 vs A's 5), at about **one fifth of A's list cost per passed task** ($0.031 vs $0.170);
- fastest calls of the four (median 1.8 s, p90 5.0 s);
- D costs about the same per passed task but passed fewer (4), stepping down too early on two tasks.

Tables, per-task results, the switch-estimate check (T6), the injection test and replay for tuning: TUNING.md.

The pass-rate differences are **inside the noise**: E vs A is +7 points with a 95% interval of [−20, +35]. We chose
E on cost, with no detectable pass-rate loss; we do not claim E is more accurate than A.

## Configuration F

**Not run.** F (A's model in Harbor's terminus-2 agent, through LiteLLM's `nvidia_nim/` route) is set up:
`configs/F.env`, `tasks/f.txt` (10 tuning tasks), and `scripts/run.sh F` runs it. Its first two tasks ran on 12 Dec
09:38–10:15 alongside two held-out tasks on the same free key, and were stopped when the key hit its rate limit
(`runs/F-aborted/`, KNOWN_GAPS 22). After that the key's capacity went to the held-out runs, which the rubric
ranks above F. So we have **no evidence** on whether the gap between Pi and terminus-2 is larger or smaller than
the gap between configs.
