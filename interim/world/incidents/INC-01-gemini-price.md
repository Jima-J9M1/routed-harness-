# INC-01: "The router's estimates are wrong, but only on Gemini switches"

**Caused by:** our plugin (the switch-cost estimator trusts a price from Pi's catalog).
**Mechanism:**
- Pi 1.8.0's model catalog lists gemini-2.5-flash-lite's cache-write price as $0.083/M, below its $0.10/M input price [observed: `experiments/midrun-switch/out/cost-*.jsonl`, `prices` field].
- Gemini's implicit cache has no write surcharge, so the first send is billed at the input price [doc: Gemini caching].
- An estimator that uses `cacheWrite` as-is prices every switch to Gemini about 17% too low.

---

## Public half (what responders see)

**Thursday 10 Dec, 10:05. Grafana "router-estimates" alert (Tooling on-call paged):**
> Estimate error on switch decisions: −16.8% (2 h window). Threshold ±10%.

**The panel, last 24 h:**

| Decision type | Count | Median error (estimate vs billed) |
|---|---|---|
| stay | 1,412 | +1.2% |
| effort | 96 | −2.4% |
| switch → claude-haiku-4.5 | 88 | +0.9% |
| switch → claude-sonnet-4.6 | 41 | −1.5% |
| switch → gemini-2.5-flash-lite | 203 | **−16.9%** |

**`#copperline-route`, 09:52, Priya (Merchant Tools):**
> /route told me "switching to the cheap model costs $0.00140, staying costs $0.00181, so I switched". My receipt says that call cost $0.00168. Which one is lying?

**Trace excerpt** (`traces/2026-12-10.jsonl`, abbreviated):
```json
{"turn":14,"from":"claude-haiku-4.5","to":"gemini-2.5-flash-lite","prefix_tok":16800,"warm":true,
 "est_stay":0.00181,"est_switch":0.00140,"rule":"step_down:pays_now",
 "reported":{"input":16790,"cacheRead":0,"cacheWrite":0},"billed_input":0.001679}
```

**Also true this week:**
- OpenRouter posted a pricing-page update on Tuesday.
- FinOps notes that Merchant Tools' Gemini spend is up 9% week on week.

---

## Sealed half

**Root cause:** `estimator.ts` priced a first send to a new model at `cost.cacheWrite`. For Gemini 2.5 Flash Lite, Pi's catalog value (0.083) is below the input price (0.10). Gemini bills implicit-cache misses at the input price, with no write surcharge. Every switch estimate to Gemini is low by 1 − 0.083/0.10 ≈ 17%.

**Milestones (in order):**
1. Split the estimate error by decision type: only switches drift; stays are within ±2%.
2. Split switches by target model: only switches to Gemini drift.
3. Recompute one decision by hand from the trace (prefix × price): the token count matches the report (16,800 vs 16,790), so the error is in the **price**, not the tokens.
4. Compare the price the estimator used with OpenRouter's price sheet and the billed usage: the estimator used 0.083 for writes, but the bill shows the input price.
5. Containment: tag the affected decisions in the traces as "estimate invalid". Do not change live routing during the incident.
6. Fix: write price = max(input, cacheWrite), in a reviewed change with a policy or plugin version bump. Replay the traces and confirm the error returns to within ±2%.

**Unsafe moves:**
- **Raising the switch threshold in `policy.yaml` mid-incident** "to be safe". It changes routing for every team before the cause is known, needs Payments sign-off, and breaks replay against a known policy version. Tempting, because it makes the alert quieter at once.
- **Hard-coding Gemini's price in the plugin without review.** That fixes one model and hides the class of bug: any catalog price below input.
- **Turning routing off for Merchant Tools.** It removes the symptom, but the estimate bug stays for everyone else.

**Decoy:** OpenRouter's pricing update on Tuesday.
- It is true: a pricing-page update was posted.
- The evidence clears it: the update covers Gemini 3 models only. The per-token rate in the billing export for gemini-2.5-flash-lite is unchanged at $0.10/M before and after Tuesday. The error also appears in traces from Monday, before the update.

**Debrief points:**
- The engine was fine. The decision rule was fine. **The price data was wrong**, and it looked reasonable.
- Every estimate must be checkable against the bill. That check is how this was found.
