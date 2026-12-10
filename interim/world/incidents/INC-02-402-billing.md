# INC-02: "The routed configuration's pass rate collapsed overnight"

**Caused by:** the provider and gateway (credit reservation) combined with a Pi default (requesting the maximum output).
**Mechanism:**
- Pi requests each model's full output limit by default (64k tokens for Haiku 4.5).
- OpenRouter reserves credit against that limit and refuses with **402 billing_error** when the key cannot cover it: "You requested up to 64000 tokens, but can only afford 8000" [observed: `experiments/midrun-switch/out/events-*.jsonl`].
- Pi ends the run with `stopReason: error`, and Harbor scores the task as failed.
- Models with a larger output limit or price need more credit per request, so **they hit 402 first**. That means configurations that step up to the strong model.

Reservation per request = max output × output price [observed formula: S10 in SCENARIOS.md]:
- Sonnet: 64,000 × $15/M = **$0.96**
- Haiku: 64,000 × $5/M = **$0.32**
- Gemini: 65,500 × $0.40/M = **$0.026**

---

## Public half

**Wednesday 9 Dec, 06:10. `#tooling-bench` (nightly benchmark bot):**

| Config | Pass rate tonight | Last night | Cost tonight |
|---|---|---|---|
| A (pinned Sonnet) | 55% (11/20) | 60% | $14.20 |
| B (pinned Gemini) | 50% (10/20) | 50% | $0.61 |
| D (routed, engine 1) | **30% (6/20)** | 55% | **$4.05** (usually $6.80) |

**06:14. Pager (Tooling on-call):** "Benchmark pass-rate drop > 15 points: D −25."

**`#copperline-route`, 08:30, Marco (Payments Core):**
> The router is clearly broken. Yesterday's PR made it step up more and now it just gives up halfway.

**Harbor run outputs for D's failed tasks:**
- 8 of the 14 failures **never ran the test step**.
- The last agent message in those 8 has `usage.output = 0` and duration under 1 second.

**Policy repo:** PR #212 merged Tuesday 16:40: "lower step-up threshold: 3 failed commands → 2".

**Platform mailbox (unread):** Tuesday 23:52, "OpenRouter: key `tooling-bench` has less than 20% credit remaining".

---

## Sealed half

**Root cause:**
- The `tooling-bench` key's credit fell to about $0.40 around 01:30.
- After that, any request to Sonnet (reserving $0.96) or Haiku (reserving $0.32) was refused with 402. Gemini requests ($0.026) still worked.
- D steps up to Haiku or Sonnet on trouble, so its runs died at the first step-up.
- A failed 1 extra task, at the last call of a run that started before 01:30.
- These are **billing failures, not task failures**.

**Milestones (in order):**
1. Notice that the failed D tasks never reached the test step, and their last message has 0 output tokens. These are not normal "wrong fix" failures.
2. Open `errorMessage` in the Pi run events: `402 billing_error ... can only afford`.
3. Line the errors up by time: all after about 01:30, across configurations (8 in D, 1 in A), **not** by task difficulty.
4. Check the key's credit (`/api/v1/key`) and find the unread credit email from 23:52.
5. Containment: pause the benchmark job, mark tonight's affected runs as **invalid** (not failed), top up the key.
6. Fix: cap `max_tokens` in the plugin; count `402` and `429` separately in the benchmark report; route credit alerts to the pager, not just email.
7. Rerun **all** tasks of tonight's affected configurations, not only the failed ones.

**Unsafe moves:**
- **Reverting PR #212 or running `/route off` for all teams.** It's the fastest way to "fix the router" and matches Marco's theory. It is wrong: the cause is billing, and pinned A also failed once.
- **Rerunning only the failed tasks after the top-up.** That quietly raises D's pass rate, because passed tasks don't get a second chance to fail.
- **Deleting tonight's results.** That loses the evidence; they should be marked invalid instead.

**Decoy:** PR #212, merged Tuesday.
- It is true, and it really does make step-ups more frequent. That is why 402s hit D harder.
- The evidence clears it as the *cause*:
  - In each failed run, the error comes on the **first call after a step-up decision** and is a 402, not a wrong answer.
  - The same 402 appears in pinned A, which has no router.
  - Runs before 01:30 with the same PR show normal pass rates.

**Debrief points:**
- A pass-rate drop is not always a quality drop.
- Classify failures before judging the router.
- Billing alerts that only go to email are invisible at night.
