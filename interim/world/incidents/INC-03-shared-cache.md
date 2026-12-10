# INC-03: "Switches cost less than estimated, but only in office hours"

**Caused by:** provider caching behaviour combined with an assumption in our plugin.
**Mechanism:**
- Prompt caches are keyed by model and exact prefix, and are shared across requests within one organization or workspace [doc: Anthropic prompt caching, "Different organizations never share caches"; within an org, matching prefixes are reused].
- Pi's system prompt and tool list are the same for every Copperline session.
- When many engineers are active, the model we switch to already holds that shared prefix, written by *other* sessions.
- The estimator assumes "new model = cold cache", so it **overestimates** switch costs and refuses switches that would pay.
- Seen in our runs: Gemini's first call in a new session read 781 cached tokens written by an earlier run [observed: `experiments/midrun-switch/FINDING.md`], and every local run's first call read about 1,200 cached tokens from the previous run [observed: `experiments/free-local/FINDING.md`].

---

## Public half

**Friday 11 Dec, weekly FinOps review: "router savings vs replay prediction":**

| Hours (Toronto) | Predicted savings | Measured savings |
|---|---|---|
| 09:00–17:00 | 38% | **31%** |
| 17:00–09:00 | 35% | 36% |

**Grafana "router-estimates", switch decisions by hour (7 days):**
- 09:00–17:00: switches **billed 20–35% less than estimated**.
- Night: within ±3%.

**`#copperline-route`, Thursday, Dana (Identity):**
> /route said it stayed on Haiku because "switching costs $0.00094 vs staying $0.00090". My teammate next to me, same repo, got switched to Gemini 30 seconds later. Is it random?

**Trace excerpt (first call after a switch, 11:20):**
```json
{"turn":7,"from":"claude-haiku-4.5","to":"gemini-2.5-flash-lite","prefix_tok":9200,"est_switch":0.00092,
 "reported":{"input":5900,"cacheRead":3300,"cacheWrite":0},"billed_input":0.000623}
```

**Also true this week:** Pi was upgraded from 1.7.4 to 1.8.0 on Monday, which changed the system prompt wording.

---

## Sealed half

**Root cause:**
- The cache is shared across sessions on one account.
- At busy hours, the target model's cache already holds Pi's common system prompt and tool prefix (about 3,300 tokens), written by colleagues.
- The estimator has no term for "the new model may already be warm", so switch estimates are too high.
- The error is largest on small prefixes. On a 5,000-token prefix with 3,000 warm, the estimate is about 2x the bill (see S9 in SCENARIOS.md).
- Because the estimate is too high, the router declines some switches that would have paid, so savings at busy hours fall below prediction.

**Milestones (in order):**
1. Split the estimate error by hour: it follows the time of day, not the day of the week or the Pi version.
2. Look only at the first call after each switch: at busy hours `cacheRead` > 0, about 3,000 to 3,500 tokens, roughly the size of the system prompt plus tools.
3. Correlate with the number of concurrent sessions per hour: the more sessions, the bigger the error.
4. Confirm with a controlled test: a unique token (nonce) at the start of the prompt gives `cacheRead = 0`, while the shared prefix gives a warm start.
5. Fix: add a "shared-prefix" term to the switch estimate (expected warm tokens on the target model, by hour or from recent traces). Replay the week's traces to check the savings prediction.

**Unsafe moves:**
- **Treating every switch as warm.** It's tempting because it removes the error at busy hours. But it underprices switches on long, unique conversations, which are exactly the expensive ones, and at night.
- **Rewriting the request prefix in `before_provider_request` to make more of it shared.** It breaks context integrity and causes cache misses for everyone's current model.
- **Pinning the Pi version back to 1.7.4.** That chases the decoy and loses the upgrade's fixes.

**Decoy:** the Pi 1.8.0 upgrade on Monday changed the system prompt.
- It is true.
- The evidence clears it:
  - The error pattern (busy hours only) appears on days **before and after** the upgrade.
  - At night on 1.8.0 the error is ±3%.
  - A changed prompt would shift the error at all hours, not just busy ones.

**Debrief points:**
- A cache belongs to the model, the text and the account, not to the session.
- An estimator that is safe (too high) can still cost money by blocking good switches.
