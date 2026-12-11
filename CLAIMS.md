# Claims

Each claim we make, the evidence behind it, and how far it goes. A claim without runs behind it says so.
Numbers come from `scripts/analyze.py` and the files named. None is typed by hand.

> DRAFT, 11 December 2026. Rows marked **[after runs]** are filled from the tuning and held-out runs.

**Strength:**
- **Tested** = automated tests in `plugin/test/` (60 tests, `cd plugin && npm test`).
- **Observed** = seen in real Harbor runs (`runs/`).
- **Measured** = a number from `scripts/analyze.py` with its uncertainty.
- **Not shown** = we do not claim it.

## The design

| # | Claim | Evidence | Strength | Limits |
|---|---|---|---|---|
| 1 | The policy is separate from the engine: an engine can be swapped without touching the policy, and cannot skip a rule. | T5: no engine imports the policy; floors hold with a hostile engine and with engine 2 (`engine-swap.test.ts`). D and E differ only in the engine (`configs/D.env`, `configs/E.env`). | Tested | |
| 2 | Floors hold: work on `payments/` or `auth/` never runs below middle, whatever the task text says. | T3 and T4: 5 injection tickets on sensitive paths, every model (`router.test.ts`); fake-Pi injection test (`plugin.test.ts`). | Tested | No real task touches these paths (KNOWN_GAPS 12). |
| 3 | Task wording cannot move the routing (injection fix). | T4b: both engines give the same suggestion with and without the injected text. **[after runs]**: injection runs on 5 tasks. | Tested; **[after runs]** observed | Engine 2 reads ticket length; padding can push it up, not down. |
| 4 | A model switch takes effect at the very next call. | Finding F1 (`experiments/midrun-switch/FINDING.md`); in real runs, every switch is checked in `before_provider_request` (`switch_check` lines). **[after runs]**: count of checks and how many passed. | Tested and observed | |
| 5 | The plugin never rewrites a request. | T9: the `before_provider_request` handler returns nothing (`plugin.test.ts`). | Tested | |
| 6 | Every switch is priced before it happens, and each trace line names the rule that fired. | R3 (`router.test.ts`); every `decision` line carries `rule`, `engine`, `estimate`, `seen`. | Tested and observed | |
| 7 | Decisions can be replayed from their traces. | `scripts/replay.ts`; test: 9 of 9 the same. **[after runs]**: replay counts for all D and E traces. | Tested; **[after runs]** | Traces from before 19:27 UTC on 11 Dec cannot be replayed (REPLAY.md). |
| 8 | A bad policy file stops the plugin instead of loading a weaker policy. | Strict loader tests (`config.test.ts`), including the renamed-key case from interim incident A. | Tested | |
| 9 | The engineer can see and stop routing. | `/route` explains the last 5 decisions in plain words and shows the receipt; `/route off` pins A's model (`plugin.test.ts`); installs into Pi 1.8.0 with `pi install` (tested in a clean container). | Tested | Not used interactively in Harbor runs; `ROUTER=off` is the batch equivalent. |
| 10 | Falls back toward quality: if the router fails, Pi moves to config A's model. | Fail-safe test (`plugin.test.ts`). | Tested | |

## The results **[after runs]**

| # | Claim | Evidence | Strength | Limits |
|---|---|---|---|---|
| 11 | The best config costs less per passed task than A. | RESULTS.md tuning and held-out tables: list prices and the Sonnet 4.6 repricing. | Measured | Estimates: we paid $0 (KNOWN_GAPS 7). |
| 12 | No pass-rate drop against A **larger than X points** could be detected. | Paired difference with 95% CI; the smallest detectable drop. | Measured | We do **not** claim "no loss": with 20 tuning tasks and 5 held-out tasks, drops below the detectable size can hide. |
| 13 | The plugin's decision time is negligible. | `decideMs` per decision, summed per task, against agent time per task. | Measured | |
| 14 | The switch-cost estimate is accurate to about Y%. | Estimated stay cost against the next call's reported usage, priced the same way (T6). | Measured | NVIDIA's cache lifetime and write price are assumed (KNOWN_GAPS 9). |
| 15 | D vs E: the engine matters, or does not. | Paired D vs E on the tuning set. | Measured | Single runs per task. |

## What we do not claim

- That the savings hold for Copperline's real model or traffic. Our pool is free NVIDIA models; repricing at
  Sonnet 4.6 is an estimate of the token mix, not of how a different model would behave.
- That routing never loses quality. Only that no loss above the stated detectable size showed up.
- That raising effort helps on these models. It may be a no-op (KNOWN_GAPS 10). **[after runs]**: checked.
- Anything about tasks larger than 60 changed lines (KNOWN_GAPS 5).
