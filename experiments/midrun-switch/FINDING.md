# Finding: a mid-run model change takes effect at the next LLM call (Pi 1.8.0)

**Date:** 2026-12-07
**Setup:** Pi 1.8.0 in Docker (node:22-slim), via OpenRouter, with thinking off and output capped at 1,024 tokens (probe only).
**Method:** the `probe.ts` extension calls `pi.setModel()` after the first request, which went to `anthropic/claude-haiku-4.5`. The new model is `google/gemini-2.5-flash-lite`. The probe logs the `model` field of every outgoing `before_provider_request` payload and the model and usage of every assistant message. `verdict.mjs` checks whether the first request after the switch already names the new model.

| Trigger | Switch after request # | Next request's model | Next request's cache read | Result |
|---|---|---|---|---|
| `turn_end` (between turns) | 1 | gemini-2.5-flash-lite | 0 of 1,250 | PASS |
| `tool_call` (during tool execution) | 1 | gemini-2.5-flash-lite | 781 of 1,250 | PASS |

**Result:** the switch takes effect at the very next LLM call, within the same agent run, from both hook points. Reasoning settings are translated for the new provider (`{type: disabled}` became `{effort: none}`).

**Side observation (to verify):** the first Gemini request in the `tool_call` run read 781 cached tokens, even though Gemini had never been called in that session. The `turn_end` run had sent the same prefix to the same model 3 seconds earlier, which most likely warmed the provider's cache. A switch is not always a cold start: the cache follows the model and the prefix, not the session. A switch-cost model that assumes "new model = cold" will overestimate the cost in that case.

**Reproduce:** put the key in `.env` as `OPENROUTER_API_KEY`, then
`FROM=openrouter/anthropic/claude-haiku-4.5 TO=openrouter/google/gemini-2.5-flash-lite ./run.sh turn_end` (and the same with `tool_call`).
Logs are in `out/`.

---

# Switch-cost test: partial result (2026-12-07). The key ran out of credit.

**Setup:** `probe-cost.ts` and `run-cost.sh`. The prompt was meant to be about 6,000 tokens but came to 16,682, because I sized the filler text wrongly. Each run's first call cost $0.0209 to write the cache, and the key's credit was used up after the two runs.

**What we did get (call 1 on Claude Haiku 4.5, both runs):**
- Pi asked OpenRouter to cache the prompt, and Anthropic cached it: 16,682 tokens were written at $1.25/M ($0.0209). That is 1.25 × the input price, as the price sheet says.
- Prefix estimate (previous prompt + reply + characters/4 for tool results): 16,798, against the 16,685 tokens Claude reported for call 1, a difference of under 1%. The real check is call 2's reported total, which never ran.
- Decision estimate before call 2 (warm cache): stay $0.00181, switch to Gemini Flash Lite $0.00140, a ratio of 0.77.

**Problems found in the estimator:**
1. Pi's price list gives Gemini 2.5 Flash Lite `cacheWrite = 0.083/M`, which is *below* its input price of $0.10/M. Gemini's implicit cache bills the first send at the input price, so the switch estimate should use $0.10/M, which gives $0.00168. Fix: switch price = max(input, cacheWrite), or a per-provider rule.
2. The switch estimate ignores the difference in token counts between models. Gemini counted the same text as about 0.68 × Claude's tokens in the first test.

**Early lesson:** a switch is not always more expensive than staying. Here the cheap model's *full* input price ($0.10/M) equals Claude's *cache-read* price ($0.10/M), so switching costs about the same as staying, even on a warm cache. The brief's "a switch costs 5× more" holds only when the cheap model costs more per token than the frontier model's cache read. The general rule: switching pays on the very next call when the new model's input price is below the old model's cache-read price.

**Still to run:** call 2 in each arm, the stay arm and the switch arm, to compare each estimate with what OpenRouter billed.
