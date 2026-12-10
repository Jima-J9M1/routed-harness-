# Local (free) tests: thinking-effort change and compaction (Pi 1.8.0)

**Date:** 2026-12-08
**Setup:** Pi 1.8.0 in Docker, with Ollama running `qwen3:4b` on the host. No API key. The probe is `probe-free.ts` and the runner is `run-free.sh`.
**Measured:**
- whether Pi kept the previous request as an exact prefix of the next one (`fullPrefixKept`, compared message by message, plus the tool list);
- the cached token count Ollama reported (`cacheRead`).

The local KV cache is **not** a provider's billed prompt cache. These runs show what Pi sends; what a provider charges for it still has to be checked on that provider.

## Test 1: changing thinking effort mid-run (`pi.setThinkingLevel("high")` after call 1)

| Run | Call 2 reasoning_effort | Prefix kept? | Call 2 cacheRead | Call 2 new tokens |
|---|---|---|---|---|
| control (no change) | low | yes | 1,220 | 870 |
| effort (low → high) | **high** | **yes** | **1,223** | 2,153 |

- Pi sends effort as one top-level parameter (`reasoning_effort`). The tools, system prompt and messages are unchanged.
- The cache reused after the change (1,223) matches the control (1,220). **On this setup, changing effort did not break the cache.**
- "New tokens" are higher in the effort run because call 1 thought for longer (96 s), not because of the change.
- **To check on real providers:** Anthropic's caching docs say a change to thinking parameters invalidates cached *messages*, while the system prompt and tools stay cached (Prompt caching prices A; verify the exact wording). OpenAI caches by prefix, so a parameter-only change should keep it. Test both once there is credit.

## Test 2: compaction mid-run (threshold forced low in `agent/settings.json`)

| Call | Compaction before it? | Messages kept from previous | cacheRead | Uncached |
|---|---|---|---|---|
| 1 | — | — | 1,178 | 1,122 |
| 2 | **yes** | **1 of 2 (system only)** | **1,177** | 1,439 |
| 3 | no | 4 of 4 | 2,615 | 327 |

- After compaction, Pi replaces the conversation with a summary. Only the **system prompt and tools** stay identical.
- **Compaction is a reset of the conversation part of the cache, but not of the whole cache.** The system prompt and tools (about 1,180 tokens here) still hit. Everything after them is paid again.
- The call after that (3) is warm again, with the full prefix kept.
- **What this means for the router:** right after a compaction, only the system and tool part is still warm on the *current* model. A switch then loses only that part, so it is one of the cheapest moments to switch.

## Side observation: the shared cache seen again (Finding 2 in `midrun-switch/FINDING.md`)
In every run, call 1 already read about 1,177 to 1,220 cached tokens, because the same system prompt and tools had been sent by an earlier run. This is the second time we have seen the cache shared across sessions with the same model and prefix. Here the "account" is the local Ollama server.

## Problem found while testing
With a 4,000-token context and thinking on, the model's first reply (2,605 tokens of thinking) triggered compaction on its own. **Long thinking output can trigger compaction**, so turning effort up can indirectly cause a cache reset. The first effort run is kept as `out/free-effort-with-compaction.jsonl`.

## Correction (2026-12-08, from the Anthropic docs)
Anthropic's prompt-caching docs (platform.claude.com/docs/en/build-with-claude/prompt-caching, "What invalidates the cache" table) say a change to thinking parameters "always invalidates message blocks". Tool and system caches are also invalidated on models that render the configuration ahead of them.
So **Test 1's result (effort change keeps the cache) holds for this local Ollama setup only. It does not hold for Claude models.** On Claude, raising effort costs a re-write of the conversation. The router's estimator now models this (`effortChangeResetsMessages`).
