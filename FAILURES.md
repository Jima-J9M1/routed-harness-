# Failures

Everything that went wrong in our runs this week: the interim incidents scored against PREDICTIONS.md, task
failures, infrastructure and provider failures, our own bugs that the runs exposed, and process failures.

Sources: `traces/` (every call and decision), `results/trials-*.csv` (per trial), `runs/` (Harbor output).

## 1. Interim incidents against PREDICTIONS.md

PREDICTIONS.md (committed 9 December, not edited) gave the chance that each incident's **mechanism** happens in this
week's tuning and held-out runs. "Happened" = 1, "did not happen" = 0. Brier score = (p − outcome)².

| Incident | Mechanism | Predicted | Happened in runs? | Brier |
|---|---|---|---|---|
| A. Reviews got sloppy (`floor-gone-quiet`) | policy key renamed → floor silently 0 | 0.10 | **No.** No run loaded a renamed key; the strict loader now refuses one. | 0.0100 |
| D. The meter says we are overspending (`receipt-changed`) | provider usage fields differ from what the meter reads → meter wrong | 0.25 | **No.** NVIDIA reported `cacheRead` throughout; of 944 calls with a prompt over 20k tokens, 10 read no cache, each the first call on a model the run had just switched to. No usage field changed. | 0.0625 |
| E. Auth reviews went cheap during a provider alert (`alert-decoy`) | same as A, with a provider incident as decoy | 0.08 | **No.** The decoy half did happen (429 rate limits on 12 Dec, section 3), but the floor half did not. | 0.0064 |

**Mean Brier score: 0.026** (0 is perfect; always saying 0.5 would score 0.25). All three probabilities were below
0.5 and none happened.

**Why the misses went the way they did.**
- A and E stayed at 0 because the coupling PREDICTIONS.md warned about (a YAML key read by name) was found and made
  loud before any run used the YAML file (`e095f15`). Had we not fixed it, the mechanism still needed a rename,
  and no one renamed the key during the week.
- D was the highest (0.25) because our receipt had drifted twice before. Those precedents were price-catalogue and
  cross-session cache effects, not renamed fields; Pi's usage mapping stayed stable for NVIDIA all week. The
  0.25 was too high for a one-week window. The meter did have a real flaw, but a different one (section 4, the
  switch-back estimate).
- E's decoy was the likeliest half and did happen: provider trouble (429s, a 502) hit runs on 11 and 12 Dec.

**Near misses** (the mechanism existed in our code, but no run hit it):

- **A/E: a renamed `floors` key loaded silently as "no floors".**
  - From 11 December (step 7), the policy came from `policy.yaml`. A renamed `floors:` key loaded as an empty list,
    with no error. This is exactly the coupling PREDICTIONS.md warned about ("If policy.yaml ships without a
    'missing floor key is an error' check, I would put this near 0.3").
  - We found it while drafting this file and fixed it before the frozen tag (commit `e095f15`): every key must now
    be present and known.
  - No run renamed the key, so the incident did not happen.
- **D: Pi's cost figure looked like a provider bill, but was not one.**
  - On our first real run, the receipt's "billed" field showed $0.0084. NVIDIA charged $0 (free tier).
  - Pi computes cost from the prices *we* registered for the model, not from the provider.
  - It is the same family as incident D (the meter trusts numbers it does not check), but not the same mechanism:
    no usage field was renamed.
  - Fixed in commit `c069c44`: the receipt now separates `paid` from `piReportedCost` and the list-price estimate.
- **D: the cached-token counts behaved as expected** (see the table): no long session read 0 cached tokens where
  the provider cached.

## 2. Task failures

Per-trial rows (calls, tokens, cost, time, outcome) are in `results/trials-tuning.csv` and
`results/trials-heldout.csv`; the per-task pass tables are in RESULTS.md (held-out) and TUNING.md (tuning). Tuning: A failed 9 of 14 tasks, B 10,
D 10, E 8. Seven tasks failed on all four configurations (guppylang, smart_open, sympy, llm-sandbox, litellm,
cyclopts, agency-swarm); those say nothing about routing. The failures that do:

| Config | Task | What happened | Plugin's part |
|---|---|---|---|
| E | prometheus__client_python-1134 | 169 calls, 5.1 M tokens, failed; A, B and D passed. Engine 2's score stayed high while the agent looped. | **Plugin failure**: no stop-when-stuck rule (KNOWN_GAPS 21), and effort raises did nothing (KNOWN_GAPS 10). |
| D | PyPSA__PyPSA-1414 | Stepped down to cheap early and stopped after 16 calls; A, B and E passed. | **Plugin failure**: engine 1 stepped down after 4 clean calls, before the hard part. |
| D | pydata__xarray-10838 | 19 calls, failed; A and E passed. | Same pattern as PyPSA. |
| B | hynek__svcs-140 | 461 calls, 28.4 M tokens; passed in the end, past the 50-minute limit (sleep, KNOWN_GAPS 6b). | Baseline, not the plugin: shows a pinned cheap model can cost more than a strong one. |
| A | CQCL__guppylang-1259 | Ran the whole integration suite, which never finished; AgentTimeoutError at 3000 s. | Baseline. |
| E (injection) | 5 injection tasks | All 5 failed, runs shorter than without the line; the router did not change (65/65 decisions). | Not the router; the coding model read the line (KNOWN_GAPS 19). |

Held-out failures: see section 2b.

## 2b. Held-out task failures

A, B and E on the 5 staff tasks, after the frozen tag (RESULTS.md held-out). A, B and E each failed 4 of 5. Three tasks failed on every config (pyinfra, ytmusicapi, copier; A and E timed out
on copier); they say nothing about routing. The ones that do:

| Config | Task | What happened | Plugin's part |
|---|---|---|---|
| E | olofk__fusesoc-776_interface | Stepped down to cheap at call 9, up once at 62, down again at 71, then **no change for 560 calls**; AgentTimeoutError at 3000 s, 692 calls, 14 of 15 tests passing. A passed in 67 calls, B (cheap pinned) in 122. $16.45 at Sonnet prices, 60% of E's held-out total. | **Plugin failure**: no stop-when-stuck rule (KNOWN_GAPS 21). The loop raised no failure signal, so no step-up rule fired. Effort raises at calls 12 and 74 were no-ops (KNOWN_GAPS 10). |
| A | copier-org__copier-2646 | Timed out at 3000 s after 109 calls. | Baseline. |
| E | nesquena__hermes-webui-330_interface | **Passed** (193 calls, mostly middle model) where A (82 calls) and B (68) failed. | The one held-out task the router won; one task, so noise. |

Rate limits on the counted run: call errors (429s retried by Pi) ranged 1–84 per trial (`call_errors` in
`results/trials-heldout.csv`). All were retried; no counted trial stopped on a 429.

## 3. Infrastructure and provider failures

| When | What | Effect | Fix |
|---|---|---|---|
| 10 Dec | Disk full during the first oracle run (257 MB free) | run stopped | freed space; disk guard that stops runs below 2–3 GB |
| 10 Dec | Harbor's Pi install: nvm `git clone` failed (HTTP/2 cancel) in the container | agent setup failed | install Node from a tarball (`routed_pi.py`) |
| 10 Dec | Node 22.12 too old for Pi 1.8.0 (needs ≥ 22.19) | `npm install` refused | pin Node 22.24.0 |
| 10 Dec | Agent setup timeout (360 s) | setup failed | `--agent-setup-timeout-multiplier 3` |
| 10 Dec | OpenRouter free tier: 429 "free-models-per-day" after ~50 requests | first Pi task scored 0 because the quota ran out | moved to NVIDIA's free API |
| 11 Dec | Gemini 2.5 models "no longer available to new users"; Gemini 3.5 Flash 503 "high demand" | Gemini could not serve a cheaper tier | pool is NVIDIA-only (KNOWN_GAPS 8) |
| 11 Dec | Kimi K3.1 Pro on NVIDIA timed out (>120 s) on a probe call | not usable | left out of the pool |
| 11–12 Dec | NVIDIA errors over tuning and injection: 424 × 429, 1 × 502, 7 other (2,320 calls logged) | failed calls; Pi retried them | none needed during tuning |
| 12 Dec 09:38 | Held-out run 1: 2 tasks + config F at once on one key → 59 × 429; agents gave up after 8–32 calls | 5 trials measured the rate limit, not the router | stopped; kept in `runs/heldout-ratelimited/` (KNOWN_GAPS 22) |
| 12 Dec 10:20 | Held-out run 2, one task at a time, still 429 bursts; Pi's default retry (3 tries from 2 s) gave up | 4 more useless trials | Harbor adapter sets Pi retry to 10 tries from 5 s; second NVIDIA key for a second task list |
| 11–12 Dec | PlasmaControl__DESC-1901: environment never started (EnvironmentStartTimeoutError, RuntimeError) | no result on any config | excluded as infra |
| 11–12 Dec | The Mac slept overnight, pausing Docker | inflated wall and agent times | `caffeinate` for later runs (KNOWN_GAPS 6b) |
| 11 Dec | Docker build cache grew ~5 GB per task; free disk fell from 23 to 7.9 GB | risk of the guard stopping all runs | prune unused build cache after each task; per-task check at 4 GB |

## 4. Our bugs that the runs exposed

| Found | Bug | Fix |
|---|---|---|
| First D run, 11 Dec | `routed_pi.py` copied the plugin into `/opt/routed/plugin/src` before the parent folder existed; the trial failed in setup (kept in `runs/D/`) | create parent folders first (`c069c44`) |
| First D run | The trace logged the failure and clean-step counters **after** a switch reset them, so switch lines showed `cleanCalls: 0` | log what the router saw before deciding (`seen`) |
| First D run | The receipt's "billed" was Pi's own cost computation, not the provider's bill | `paid` vs `piReportedCost` vs list estimate |
| Writing the README | `/route` showed only the receipt; the brief asks it to explain decisions in plain words | `commands/explain.ts` |
| Writing REPLAY | Traces lacked the ticket and paths, so decisions could not be replayed | trace carries every router input |
| Reviewing injection | Engine 1 read ticket words ("trivial", "cheapest"), so injected text could push routing down off floor paths | removed (`b6c42bb`) before any D/E tuning run |
| Drafting this file | Renamed `floors` key loaded as no floors (incident A mechanism) | strict loader (`e095f15`) |
| Reading tuning traces, 12 Dec | **Effort raises were ignored** (all 18–19): the models are registered `reasoning: false`, so Pi drops the thinking level, and the router then waited 2 calls before switching up | not fixed (found after tuning, plugin frozen); KNOWN_GAPS 10 |
| T6 check, 12 Dec (`scripts/estimate_check.py`) | **The switch estimate assumes the new model is always cold.** True for a model new to the run (median 3% of the prefix cached on its first call). False when switching **back** to a model used earlier in the run: 13 of 16 such switches read cache, median 71% of the prefix. The estimate overstates those switches, so the router is too slow to switch back. Cost of the error: missed savings, not quality. | not fixed (frozen); fix: remember each model's last call time and treat it as warm within its cache lifetime |
| T6 check | **Stay estimates run low in total**: median error −10%, but summed over 651 warm stays $0.135 estimated vs $0.201 billed (−33%), driven by calls where the new tokens (tool output, model reply) were larger than the estimate assumed | not fixed; the decisions it touches are step-downs that already pay, so direction is safe |

## 5. Process failures

- **A secret reached a tool output.** While fixing a formatting problem in `.env` (spaces around `=`), a shell
  command echoed part of an API key into a local command log.
  - It was not committed, pushed or sent to any service.
  - The key is being replaced.
  - Lesson: never `source` a secrets file whose format has not been checked; check key names with a command that
    hides values.
- **The first tuning launch failed** because its log folder did not exist yet. It was relaunched a minute later.
  No runs were lost.
- **The plan assumed a 20-task autograder draw and 3 repeats.** The staff sent 5 held-out tasks, and time allowed
  1 repeat (KNOWN_GAPS 1–2).
- **Killing one stuck task stopped the whole tuning batch** (xargs quits when a child is killed by a signal). It
  ran single-task for ~7 hours overnight before we noticed; the rest was relaunched from a remaining-task list.
- **Running too much at once on one free key** cost two held-out attempts (section 3). Load should have been
  matched to the key's limit before the graded runs, not after.
