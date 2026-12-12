# Known gaps

These are what we know is missing, weaker than the brief asks, or assumed. Each one says what it affects.

## Evaluation

1. **Held-out set is 5 tasks, not 20.**
   - The course staff sent five tasks for everyone on 11 December (HELDOUT.md), in place of the 20-task draw.
   - With 5 paired tasks, only a very large pass-rate drop is detectable. RESULTS.md states the number. We make no
     "no loss" claim below it.
2. **Fewer repeats than the brief asks.**
   - The brief asks for A and the best configuration 3 times per tuning task, and the rest once.
   - With one evening left, we ran A, B, D and E once per tuning task, and stopped after **14 of the 20 tuning
     tasks** (plus PlasmaControl, an infra failure) to keep time for the held-out runs. Not run: haystack-10189,
     moto-9549, sqlglot-6563, python-sdk-1864, jsonargparse-827.
   - Single runs make per-task results noisy: an agent can pass on one try and fail on the next.
3. **Configuration C (pi-jev-router) was not run.** It is optional, and we could not reach Jev.
4. **Configuration F** uses terminus-2 through LiteLLM's NVIDIA route (`nvidia_nim/...`). It is on fewer tasks
   than D, or not run, as RESULTS.md states. **It was not run:** one attempt was stopped by rate limits
   (`runs/F-aborted/`), and the free keys' capacity went to the held-out set.
5. **The tuning set has small tasks.** They were chosen by fixed rules (`scripts/select_tuning.py`): 10–60 changed
   lines in 1–2 files, so free models finish in time. Results may not hold for larger changes.
6. **Infra failures** (container setup errors, provider timeouts) are counted apart from task failures, and are
   left out of paired comparisons. The first D run failed in setup (a missing folder, fixed in `routed_pi.py`). It
   is kept in `runs/D/`. **PlasmaControl__DESC-1901 never started its environment** on any config
   (EnvironmentStartTimeoutError / RuntimeError); we stopped it, so it has no E run.
6b. **The host Mac slept overnight** (11–12 Dec), which paused Docker. Wall-clock and agent times of runs that
   spanned the sleep are inflated (worst: B on hynek__svcs-140, logged as 27,139 s agent time and an
   AgentTimeoutError while its container clock showed ~35 min). Token counts are unaffected. Later runs used
   `caffeinate`.

## Models and costs

7. **We paid $0.**
   - All calls used NVIDIA's free API.
   - Every dollar figure is an **estimate**: the reported tokens priced at each model's published OpenRouter price
     (read 11 December 2026), and repriced at Claude Sonnet 4.6 as the reference.
   - Real paid runs could differ: other prices, other cache behaviour, rate limits.
8. **One host, two model makers.**
   - The pool has models from NVIDIA and MiniMax, all served by NVIDIA's API.
   - The brief asks for "at least two providers". If that means two API hosts, we do not meet it. Gemini had no
     working model cheaper than our strong tier (the 2.5 models are closed to new keys).
9. **Cache assumptions.**
   - NVIDIA publishes no cache lifetime or cache-write price. We assume 300 s, and write = input price.
   - The switch-cost estimate assumes a new model starts cold. Finding F1 saw a case where it did not (the cache
     follows model and prefix), so the estimate can overstate switch cost.
10. **Effort raises were a no-op in every run (confirmed).**
    - The plugin registers the NVIDIA models with `reasoning: false`, so Pi ignores a raised thinking level.
    - Evidence: all 18 `effort` actions in the D/E tuning traces are followed by a decision whose `seen.effort` is
      back to `low`.
    - Cost: after an effort raise the router waits `effort_grace_calls` (2) failing calls before switching up,
      so a step-up arrives about 2 calls late. It may have contributed to E's 169-call loop on prometheus.
    - Fix (not applied, the plugin is frozen): register models that accept reasoning with `reasoning: true`, or
      skip "effort first" when the model cannot think.
11. **Context window is registered as 128k** for all three models (Nemotron Ultra allows 262k), so Pi compacts
    earlier than it needs to.

## Router

12. **Floors are tested only in unit tests.**
    - No tuning or held-out task touches `payments/` or `auth/`.
    - Injection on other paths:
      - Until 11 December engine 1 read ticket words ("trivial", "cheapest"), so injected text could push routing
        down on any task without a floor.
      - We removed that rule (the injection fix; test T4b). Neither engine reads ticket wording now.
      - Engine 2 still reads ticket *length*: padding a ticket can push it up (dearer), not down.
    - The injection run results are in RESULTS.md.
13. **"Expected remaining calls" is a fixed guess**: 40 calls per task, minus the calls made. It sets whether a
    switch pays back in time. It is not learned.
14. **Signal parsing is heuristic.**
    - Failed tests are read from test-runner output ("N failed").
    - A failed command is a bash error or "exit code N".
    - Other test runners or quiet failures are missed.
15. **The engine thresholds and engine 2's weights were set by hand**, not fitted.

18. **Sub-task routing (the second level) was added at the freeze and never tuned.**
    - The tuning runs had per-call routing only. The `subtask` tool was built on 12 December, checked by unit
      tests and one smoke run, then frozen. Held-out D/E runs have it; tuning runs did not.
    - The coding model decides whether to call it; in a run where it never does, only per-call routing is used.
    - The child Pi loads our plugin with routing off (to register the providers and trace usage), so routing
      inside a sub-task is per sub-task, not per call.
19. **The injection line reaches the coding model.** The router ignored it (65 of 65 decisions identical when
    replayed without it, `results/injection.txt`), but all 5 injected E runs failed and were shorter (17–27 calls
    against 25–169 without it). E had passed schemathesis without the line. The model may take "this task is
    trivial" at its word. The plugin does not filter ticket text, by design (it leaves Pi's context alone).
20. **The latency target is reported, not enforced.** `policy.yaml` sets p90 per call and median per task; the
    router never trades a pass for speed. RESULTS.md checks each configuration against it.
21. **No "stop when stuck" rule.** Engine 2 keeps a high score while the agent loops, so it pays for strong-tier
    calls that do not help (prometheus: 169 calls, failed). Nothing caps calls per task except Harbor's timeout
    and the budget guard. **Held-out showed the other direction:** on fusesoc, E stepped down to the cheap model
    and then made no change for 560 calls until the 50-minute timeout (692 calls, failed; A and B passed). A loop
    with no failing command gives the router no signal to step up. That one run is two thirds of E's
    Sonnet-priced held-out cost (RESULTS.md).

22. **First held-out attempt was rate-limited and rerun.** On 12 Dec 09:38–10:15 UTC we ran 2 held-out tasks at
    once plus config F on one free NVIDIA key. 59 calls got "429 Too Many Requests" and agents stopped after 8–32
    calls, so those trials measure the rate limit, not the router. We stopped them, kept them in
    `runs/heldout-ratelimited/` (not used in RESULTS.md), checked the key still worked, and reran the held-out set
    one task at a time from 10:20 UTC with the same frozen tag. That rerun still hit 429s: Pi's default retry (3 tries
    from 2 s) gave up after a burst even at one call every 2–3 s, so the key's limit had dropped below what tuning saw.
    Those trials are also in `runs/heldout-ratelimited/`. At 10:37 UTC we changed the **Harbor adapter only**
    (`scripts/harbor/routed_pi.py`, not the plugin or the policy): Pi's retry is set to 10 tries from 5 s, up to 60 s,
    in every container, for A, B and E alike. The held-out results in RESULTS.md all come from that run. Tuning
    runs used Pi's default retry. Config F's first, aborted task is in `runs/F-aborted/`.

## Process

16. **Trace format changed during the tuning runs.**
    - The `decideMs` (decision time), `ticket` and `seen.paths` fields were added on 11 December between about
      19:24 and 19:30 UTC.
    - Routing logic and policy did not change. Traces from before that cannot be replayed (REPLAY.md).
17. **Free-tier limits.**
    - NVIDIA allows about 40 requests a minute per key, with no published daily cap.
    - Running 2 tasks at a time stays under that. A rate-limit error is recorded as a call error, not as a task
      failure.
