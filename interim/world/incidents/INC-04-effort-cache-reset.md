# INC-04: "Cost spikes right after the router 'thinks harder'"

**Caused by:** our plugin (the step-up rule and estimator assumed a raised effort keeps the cache), against documented Anthropic behaviour.
**Mechanism:**
- The step-up rule raises reasoning effort before switching model, because a local test showed the cache surviving an effort change [observed: `experiments/free-local/FINDING.md`, Test 1].
- Anthropic's docs say a change to thinking parameters "always invalidates message blocks" (only tools and system can stay cached, depending on the model) [doc: Anthropic prompt caching, "What invalidates the cache"].
- On Claude, each effort change re-writes the whole conversation at 1.25x the input price.
- A local test is not a billed provider.

---

## Public half

**Thursday 10 Dec, 15:30. Cost dashboard, Payments Core, hourly spend:** three spikes of 3x to 4x the normal hourly spend, at 11:10, 13:40 and 15:05.

**Grafana "router-estimates":** decisions of type `effort` have a median error of **−58%** (billed much more than estimated). `stay` and `switch` are within ±3%.

**`#copperline-route`, 15:20, Wei (Payments Core):**
> Every time /route says "raised effort because tests failed", my receipt jumps. The step-up is supposed to be the cheap option.

**Trace excerpt:**
```json
{"turn":11,"action":"effort","model":"claude-haiku-4.5","effort":"low->high","prefix_tok":41000,
 "est_effort":0.0191,"rule":"step_up:effort_first",
 "reported":{"input":3,"cacheRead":3100,"cacheWrite":39950,"output":3400},"billed":0.0672}
```

**Also true this week:**
- At 13:38 Pi compacted one of Wei's sessions.
- An Anthropic region showed "elevated latency" on the status page on Wednesday afternoon.

---

## Sealed half

**Root cause:**
- The estimator modelled "raise effort" as "stay + extra thinking output", which assumes the cache survives (based on the local Ollama test).
- On Claude, the thinking-parameter change invalidates the cached messages.
- The next call re-writes about 40,000 tokens at $1.25/M instead of reading them at $0.10/M: $0.050 instead of $0.004, plus the thinking output.
- Effort step-ups happen exactly when sessions are long and failing, so the spikes cluster on the hardest tasks.

**Milestones (in order):**
1. Split the estimate error by decision type: only `effort` decisions are off, and always in the same direction (billed > estimated).
2. Look at usage on the call right after an effort change: `cacheRead` ≈ 3,100 (the system prompt + tools) and `cacheWrite` ≈ the rest of the prefix. The cache was rebuilt, not reused.
3. Find the provider rule: Anthropic's caching docs, "thinking parameters … invalidates message blocks".
4. Find where the assumption came from: the estimator's effort cost and the FINDING it cites (a local model, not a billed provider).
5. Containment: on Claude models, make the step-up switch-or-stay only, with no effort detour, via a reviewed policy change with a version bump.
6. Fix: an effort cost that accounts for the provider (messages re-written on Anthropic), then replay. Effort-first is often **still cheaper** than switching up (S6: $0.052 vs $0.135), but the estimate must be honest.

**Unsafe moves:**
- **Disabling step-ups entirely.** The spikes stop, but failing tasks now stay on a model that is failing, and pass rates drop on the hardest payment tickets.
- **Switching straight to Sonnet on every failure.** That is more expensive than the effort change it replaces ($0.135 vs $0.052 in S6).
- **Blaming the compaction at 13:38 and raising the compaction threshold.** That changes Pi's context behaviour for everyone because of one coincidence.

**Decoy:** the compaction at 13:38.
- It is true, and a compaction does reset the history part of the cache.
- The evidence clears it:
  - Only 1 of the 3 spikes is near a compaction.
  - All 3 spikes follow an `effort` decision within one call.
  - Sessions that compacted without an effort change show no spike.

**Second decoy:** the Anthropic "elevated latency" on Wednesday. It affects time, not tokens billed, and it was on a different day.

**Debrief points:**
- A finding from a local model is a hypothesis for billed providers, not a fact.
- Check the provider's rules for every assumption the estimator makes.
- This incident actually happened in our own design work: the docs corrected it before the runs did.
