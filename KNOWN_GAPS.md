# Known gaps

These are what we know is missing, weaker than the brief asks, or assumed. Each one says what it affects.

## Evaluation

1. **Held-out set is 5 tasks, not 20.**
   - The course staff sent five tasks for everyone on 11 December (HELDOUT.md), in place of the 20-task draw.
   - With 5 paired tasks, only a very large pass-rate drop is detectable. RESULTS.md states the number. We make no
     "no loss" claim below it.
2. **Fewer repeats than the brief asks.**
   - The brief asks for A and the best configuration 3 times per tuning task, and the rest once.
   - With one evening left, we ran A, B, D and E once per tuning task. RESULTS.md lists the actual count per
     configuration.
   - Single runs make per-task results noisy: an agent can pass on one try and fail on the next.
3. **Configuration C (pi-jev-router) was not run.** It is optional, and we could not reach Jev.
4. **Configuration F** uses terminus-2 through LiteLLM's NVIDIA route (`nvidia_nim/...`). It is on fewer tasks
   than D, or not run, as RESULTS.md states.
5. **The tuning set has small tasks.** They were chosen by fixed rules (`scripts/select_tuning.py`): 10–60 changed
   lines in 1–2 files, so free models finish in time. Results may not hold for larger changes.
6. **Infra failures** (container setup errors, provider timeouts) are counted apart from task failures, and are
   left out of paired comparisons. The first D run failed in setup (a missing folder, fixed in `routed_pi.py`). It
   is kept in `runs/D/`.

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
10. **Effort may be a no-op on these models.**
    - The plugin registers the NVIDIA models with `reasoning: false`, so Pi may ignore a raised thinking level.
    - If it does, the "effort first" step only waits 2 calls before switching up.
    - The traces show `effort` actions. Whether they changed anything is checked in RESULTS.md.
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

## Process

16. **Trace format changed during the tuning runs.**
    - The `decideMs` (decision time), `ticket` and `seen.paths` fields were added on 11 December between about
      19:24 and 19:30 UTC.
    - Routing logic and policy did not change. Traces from before that cannot be replayed (REPLAY.md).
17. **Free-tier limits.**
    - NVIDIA allows about 40 requests a minute per key, with no published daily cap.
    - Running 2 tasks at a time stays under that. A rate-limit error is recorded as a call error, not as a task
      failure.
