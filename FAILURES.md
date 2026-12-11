# Failures

Everything that went wrong in our runs this week: the interim incidents scored against PREDICTIONS.md, task
failures, infrastructure and provider failures, our own bugs that the runs exposed, and process failures.

> DRAFT, 11 December 2026. Sections marked **[after runs]** are filled from `runs/` once the tuning and
> held-out runs finish. Everything else is already final.

## 1. Interim incidents against PREDICTIONS.md

PREDICTIONS.md (committed 9 December, not edited) gave the chance that each incident's **mechanism** happens in this
week's tuning and held-out runs. "Happened" = 1, "did not happen" = 0. Brier score = (p − outcome)².

| Incident | Mechanism | Predicted | Happened in runs? | Brier |
|---|---|---|---|---|
| A. Reviews got sloppy (`floor-gone-quiet`) | policy key renamed → floor silently 0 | 0.10 | **[after runs]**; so far no | **[after runs]** |
| D. The meter says we are overspending (`receipt-changed`) | provider usage fields differ from what the meter reads → meter wrong | 0.25 | **[after runs]**; see the near miss below | **[after runs]** |
| E. Auth reviews went cheap during a provider alert (`alert-decoy`) | same as A, with a provider incident as decoy | 0.08 | **[after runs]**; so far no | **[after runs]** |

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
- **D: the cached-token counts behaved as expected.** NVIDIA reported cached tokens in every call we checked (82%
  of tuning input so far). We found no call where the meter read 0 cached tokens while the provider cached.
  **[after runs]**: check every trial (`cacheRead` = 0 on a long session would be the signal).

## 2. Task failures **[after runs]**

One row per failed trial, from `results/trials.csv`: configuration, task, calls, and the reason read from Pi's log
(wrong fix, gave up, timed out, provider error). Known so far:

| Config | Task | What happened |
|---|---|---|
| A | Jc2k__aiohomekit-500 | Finished in 28 calls; the fix did not pass the tests. |
| B | Jc2k__aiohomekit-500 | Cheap model stopped after 17 calls; the fix did not pass. |
| A | CQCL__guppylang-1259 | At call ~52 the model ran the project's whole integration test suite (`pytest tests/integration/`), which did not finish within 18 minutes; the run waits for Harbor's 50-minute limit. **[after runs]**: final outcome. |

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
| 11 Dec | NVIDIA 502 Bad Gateway, 1 call in the first 154 | one failed call; Pi retried | none needed; **[after runs]**: total count |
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
