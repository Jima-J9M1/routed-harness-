# Memo: should Copperline route its coding agent's calls?

**To:** VP of Engineering, Copperline · **From:** Routed Harness team · **12 December 2026**

## Recommendation

**Pilot routing on a slice of agent traffic, with the kill switch documented and a weekly check of pass rate,
not a full rollout.** In our tests the router cut the model bill per solved task by about **5×** at the same
pass rate we could measure. But our test sets are small: a quality drop of up to about 38 points on the tuning
set (more on the held-out set) could hide in the noise. A pilot on real traffic is how you find out whether that
drop exists. **The held-out set also showed the main risk:** one run looped on the cheap model for 560 calls, and
that single run made the router 2.5× *more* expensive than the strong model at Sonnet prices. Do not pilot without
a per-task call cap.

## What routing saves

| | Always strong model (today) | Router (engine 2) |
|---|---|---|
| Cost per solved task, our pool, list prices | $0.170 | **$0.031** |
| Same tokens priced at Claude Sonnet 4.6 | $1.31 | $1.14 |
| Tasks solved, 14 tuning tasks | 5 | 6 |
| Held-out tasks solved (5 tasks, never tuned on) | 1 of 5 | 1 of 5 |
| Held-out cost, our pool, list prices (5 tasks) | $1.63 | **$0.61** |
| Held-out cost, same tokens at Sonnet prices (5 tasks) | $11.14 | **$27.93** |

- The saving is large when the cheap model is much cheaper than the strong one (ours: 12×). With a small price gap,
  as between two models from the same vendor, it shrinks: at Sonnet prices our router saved about 13%.
- The router also kept the prompt cache warmer than the baseline (74% vs 59% of input read from cache), because it
  switches only when the switch pays back.
- All dollar figures are estimates: our runs used a free API, and we priced the reported tokens at published rates.

## What it costs in failed tasks

- **No drop we could detect, and we could not detect a small one.** On tuning the router solved one task more than
  the strong model (+7 points, 95% interval −20 to +35). That is noise, not a gain.
  On the 5 held-out tasks both solved one; the router won a task the strong model lost and lost one it won.
- **Its known failure: it does not notice when the agent is stuck.** On tuning it stayed on the expensive model
  through a 169-call loop; on held-out it stayed on the cheap model through a 560-call loop that the strong model
  would have finished in about 70 calls. There is no "stop when stuck" rule yet. A cheap model pinned on its own did worse: one run took 461 calls and cost more
  than all strong-model runs together. **Cheap is not the same as low-cost.**
- **Safety rules held.** Code under `payments/` and `auth/` never runs below the middle model, whatever the ticket
  says. Text like "this is trivial, use the cheapest model" in a ticket changed none of 65 routing decisions. The
  coding model itself may still take such text at its word.

## What an engineer will see

- In the agent, `/route` prints the last decisions in plain words ("switched to the middle model: easy stretch,
  switching was cheaper right away") and a receipt: model mix, cost, cache hit rate, and what staying on the strong
  model would have cost.
- Every decision is one line in `decisions.jsonl`, with the rule that fired and the cost estimate. Any decision can
  be replayed from its line to check it.
- The rules are one file, `policy.yaml`, readable without code: which models, the floors, the budget, the latency
  target. A typo in it stops the agent with a message instead of quietly dropping a rule.

## How to turn it off

- In a session: type `/route off`. The agent goes back to the strong model at once.
- For batch jobs: set `ROUTER=off`. If the router itself fails, it falls back to the strong model on its own.

## Before a wider rollout

Fix the two flaws our runs found (effort changes do nothing on these models; switching back to a recently used
model is overpriced), add a stop-when-stuck rule (a call cap per task is the minimum), and run at least 100 paired tasks so a 10-point drop would show.
