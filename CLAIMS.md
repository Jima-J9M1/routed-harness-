# Claims

Each claim we make, the evidence behind it, and how far it goes. A claim without runs behind it says so.
Numbers come from `scripts/analyze.py` and the files named. None is typed by hand.


**Strength:**
- **Tested** = automated tests in `plugin/test/` (68 tests, `cd plugin && npm test`).
- **Observed** = seen in real Harbor runs (`runs/`).
- **Measured** = a number from `scripts/analyze.py` with its uncertainty.
- **Not shown** = we do not claim it.

## The design

| # | Claim | Evidence | Strength | Limits |
|---|---|---|---|---|
| 1 | The policy is separate from the engine: an engine can be swapped without touching the policy, and cannot skip a rule. | T5: no engine imports the policy; floors hold with a hostile engine and with engine 2 (`engine-swap.test.ts`). D and E differ only in the engine (`configs/D.env`, `configs/E.env`). | Tested | |
| 2 | Floors hold: work on `payments/` or `auth/` never runs below middle, whatever the task text says. | T3 and T4: 5 injection tickets on sensitive paths, every model (`router.test.ts`); fake-Pi injection test (`plugin.test.ts`). | Tested | No real task touches these paths (KNOWN_GAPS 12). |
| 3 | Task wording cannot move the routing (injection fix). | T4b: both engines give the same suggestion with and without the injected text. Injection runs, 5 tasks: replayed with the line removed, **65 of 65 decisions identical** (`results/injection.txt`, `traces/injection/E/`). | Tested and observed | Engine 2 reads ticket length; padding can push it up, not down. The *coding model* still reads the line: all 5 injected runs failed (KNOWN_GAPS 19). |
| 4 | A model switch takes effect at the very next call. | Finding F1 (`experiments/midrun-switch/FINDING.md`); in real runs, every switch is checked in `before_provider_request`: **66 of 66** `switch_check` records ok in the tuning traces. | Tested and observed | |
| 5 | The plugin never rewrites a request. | T9: the `before_provider_request` handler returns nothing (`plugin.test.ts`). | Tested | |
| 6 | Every switch is priced before it happens, and each trace line names the rule that fired. | R3 (`router.test.ts`); every `decision` line carries `rule`, `engine`, `estimate`, `seen`. | Tested and observed | |
| 7 | Decisions can be replayed from their traces. | `scripts/replay.ts`: **29 of 29** D and E tuning traces reproduce every decision (`results/replay-tuning.txt`). | Tested and observed | Traces from before 19:27 UTC on 11 Dec cannot be replayed (REPLAY.md). |
| 8 | A bad policy file stops the plugin instead of loading a weaker policy. | Strict loader tests (`config.test.ts`), including the renamed-key case from interim incident A. | Tested | |
| 9 | The engineer can see and stop routing. | `/route` explains the last 5 decisions in plain words and shows the receipt; `/route off` pins A's model (`plugin.test.ts`); installs into Pi 1.8.0 with `pi install` (tested in a clean container). | Tested | Not used interactively in Harbor runs; `ROUTER=off` is the batch equivalent. |
| 10 | Falls back toward quality: if the router fails, Pi moves to config A's model. | Fail-safe test (`plugin.test.ts`). | Tested | |
| 10b | There are two routing levels: per call, and per sub-task with a written spec under the same floors and guard. | `plugin/src/subtask/`, 8 tests (`subtask.test.ts`); one real Harbor run used it (`runs/smoke/`: spec of 126 tokens → middle model, 18 child calls, ok). | Tested; observed once | Added at the freeze and never tuned (KNOWN_GAPS 18). |

## The results

| # | Claim | Evidence | Strength | Limits |
|---|---|---|---|---|
| 11 | On the tuning set, E costs about a fifth of A per passed task at list prices ($0.031 vs $0.170), and about the same at Sonnet prices ($1.14 vs $1.31). | TUNING.md tuning table; `results/trials-tuning.csv`. | Measured, high confidence on the token counts; medium on the dollars | Estimates: we paid $0 (KNOWN_GAPS 7). One E loop (prometheus) is a large share of E's Sonnet-priced cost. **Held-out does not repeat the Sonnet-price result:** E's list cost was 37% of A's, but at Sonnet prices it was 2.5× A's, because of one 692-call loop on fusesoc (RESULTS.md held-out). |
| 12 | On tuning, E's pass rate is not detectably below A's: +7 points, 95% CI [−20, +35]; the design detects a drop of about 38 points. | TUNING.md paired table; RESULTS.md held-out. | Measured | We do **not** claim "no loss" or "better": drops under ~38 points (tuning) can hide; held-out: E +0.00, 95% CI [−0.88, +0.88] on 5 tasks (won hermes-webui, lost fusesoc), which detects nothing. |
| 13 | The plugin's decision time is negligible: about 4–6 ms of decision time per task, against a median agent time of 137–195 s. | TUNING.md and RESULTS.md, column "Plugin decide ms/task" (from `decideMs` in every decision record). | Measured, high | |
| 14 | The switch estimate is right to about ±12% on a typical call: median error +11.5% for switches (n=66) and −10% for warm stays (n=651); 73% and 75% within ±25%. | `scripts/estimate_check.py` → `results/estimate-check-tuning.txt`. | Measured, medium | Tails are wide (p90 error 52% stay, 185% switch). Summed, stays are 33% low. Switching **back** to a model used earlier in the run is overestimated: 13 of 16 read cache (median 71% of the prefix) but the estimate assumes cold (FAILURES 4). |
| 15 | D and E pass different tasks; E passed 2 more on tuning at the same cost per pass. | TUNING.md per-task table. | Measured, low | 14 tasks, one run each: inside the noise. E was chosen on cost and pass count, not on proven accuracy. |
| 16 | Routing kept the cache warm: D and E had the highest cache-hit rates (73–74% vs A 59%, B 65%). | TUNING.md tuning table. | Measured, medium | Partly a pool effect: cheap models' tool loops repeat the same prefix. |

## What we do not claim

- That the savings hold for Copperline's real model or traffic. Our pool is free NVIDIA models; repricing at
  Sonnet 4.6 is an estimate of the token mix, not of how a different model would behave.
- That routing never loses quality. Only that no loss above the stated detectable size showed up.
- That raising effort helps on these models. It was a no-op in every run (KNOWN_GAPS 10).
- Anything about tasks larger than 60 changed lines (KNOWN_GAPS 5).
- That E is more accurate than A. Its +1 task on tuning is noise, and on held-out it is level (1 each).
- That routing lowers cost whatever the price gap. On held-out, at Sonnet prices, E cost 2.5× A.

## Weakest claim

Claim 14's tail: a typical switch is estimated to ±12%, but one in ten is off by more than half (stays) or nearly
double (switches), and switching back to a recently used model is systematically overpriced. The router's
decisions are safe in direction (it under-switches), but a reader should not take any single logged estimate as
the bill.
