# SOURCES.md

For each mechanism used in the world or an incident: where it is documented, or where we saw it in
our own runs, by alias, with the full reference at the end.

| Mechanism | Alias | Where |
|---|---|---|
| A new model cannot read the old model's cache; a cache read/write is priced differently | Prompt caching prices A | Anthropic, *Prompt caching*, developer documentation: cache read and write prices and lifetimes |
| Prompt cache pricing on a second provider | Prompt caching prices B | OpenAI, *Prompt caching*, API documentation |
| A mid-run model change takes effect at the next LLM call | Observed | `experiments/midrun-switch/FINDING.md`, F1: probe extension logs of the `model` field on every outgoing request before and after `pi.setModel()`, Pi 1.8.0 |
| The cache follows the model and the exact text, not the session | Observed | `experiments/midrun-switch/FINDING.md`, F2: a switch to Gemini read 781 cached tokens in a session that had never called Gemini before |
| A model's cache-write price can be listed below its input price in a router's own catalog | Observed | `experiments/midrun-switch/FINDING.md`, F3: Gemini 2.5 Flash Lite listed at `cacheWrite $0.083/M` against `input $0.10/M`, giving a switch estimate ~17% low |
| A request asking for a large default `max_tokens` can be refused for insufficient credit (`402`), distinct from a task failure | Observed | `experiments/midrun-switch/FINDING.md`, F4: OpenRouter `402 billing_error`, "You requested up to 64000 tokens, but can only afford 8000" |
| Changing reasoning effort mid-run can keep the cache warm, unlike a model switch | Observed (local model only) | `experiments/midrun-switch/FINDING.md`, F5: identical `cacheRead` (1,223 vs 1,220 tokens) between an effort-change run and a no-change control |
| Compaction resets the cache for the history but not the system prompt and tools | Observed | `experiments/midrun-switch/FINDING.md`, F6: 1,177 tokens stayed cached after a forced compaction |
| Long thinking output can itself trigger compaction | Observed | `experiments/midrun-switch/FINDING.md`, F7: 2,605 tokens of thinking pushed a 4,000-token context over the compaction threshold |
| A gateway's free-tier request limit is small and shared across a whole team's key | Gateway free-tier limits | OpenRouter, *API limits*: free-tier request limits (50/day, or 1,000/day after a $10 credit purchase) |
| Providers price a cache read at a small fraction of input price, and a cache write at a premium | Prompt caching prices A | Anthropic developer documentation (cache read ≈0.05× input; write ≈1.25× input, per the Week 1 brief's worked example) |
| Pi's extension hooks for model selection and request rewriting | Pi extensions | Pi, *Extension API*: `pi.setModel`, `model_select`, `before_provider_request` |
| A policy's floor field going out of sync with the code that reads it is a named, simulated fault (`policy_field_renamed`) on the Sim Hours `model-router` component | Sim Hours catalog | `simhours-world-author` / `simhours-scenario-author` `catalog.json`, `component_interface` for `software/model-router@1.0.0` |
| **Incident D.** The same provider reports cached tokens under different field names depending on the API shape: `usage.prompt_tokens_details.cached_tokens` (Chat Completions) vs `usage.input_tokens_details.cached_tokens` (Responses). A meter that reads one name finds nothing when traffic moves to the other shape | Usage accounting; Prompt caching prices B | OpenRouter *Usage accounting* shows both example usage objects side by side, with field names `prompt_tokens`/`prompt_tokens_details` and `input_tokens`/`input_tokens_details`. OpenAI *Prompt caching*: "Track `usage.input_tokens_details.cached_tokens`, `usage.input_tokens_details.cache_write_tokens`" |
| **Incident D.** Providers disagree on whether the input count includes cached tokens. Anthropic's `input_tokens` excludes them: "`total_input_tokens = cache_read_input_tokens + cache_creation_input_tokens + input_tokens`". A meter that assumes the other convention double-counts or prices cached reads at the full input price | Prompt caching prices A | Anthropic *Prompt caching*: "`input_tokens`: Number of input tokens that were not read from or used to create a cache" |
| **Incident D.** Providers add new usage fields when they add a feature, without a new API version. Anthropic added a `cache_creation` object (`ephemeral_5m_input_tokens`, `ephemeral_1h_input_tokens`) with the 1-hour cache. OpenRouter returns `cache_write_tokens` "only for models with explicit caching" | Prompt caching prices A; Usage accounting | Anthropic *Prompt caching*, 1-hour cache section. OpenRouter *Usage accounting* |
| **Incident D.** The real bill is the provider's own number, not ours: OpenRouter's `cost` is "the total amount charged to your account". So the meter can be checked against it, which is milestone m-1 | Usage accounting | OpenRouter *Usage accounting*, `cost` and `cost_details` |
| **Incident D.** Our own meter prices usage itself from three normalised numbers (`input`, `cacheRead`, `cacheWrite`) and never reads the provider's `cost`. We have already seen our receipt drift from the bill (F2: ~3,000 tokens pre-warmed by another session; F3: catalog cache-write price below input price, ~17% low) | Observed | `router/src/estimator.ts` (`billedInput`), `experiments/midrun-switch/FINDING.md` F2 and F3 |
| **Incidents A and E.** The routing log has one row per LLM call with the model of the outgoing request, taken from Pi's `before_provider_request` hook | Pi extensions; Observed | Pi *Extension API*. `experiments/midrun-switch/FINDING.md` F1: we logged the `model` field of every outgoing request this way |
| **Incidents A and E.** The two models and their price gap: `anthropic/claude-sonnet-4.5` at $3.00/M input vs `google/gemini-2.5-flash-lite` at $0.10/M input (30x) | OpenRouter models; Observed | OpenRouter model pages. F3 shows the same $0.10/M input price for Flash Lite in Pi's catalog |
| **Incidents A and E.** Floors are applied after the engine's advice, so they can only raise a tier. A missing floor key falls back to a code default, not to the policy file | Observed (our code) | `router/src/router-optimized.ts` (step 1, "floors from file paths, applied after the engine"), `router/src/policy.ts` (`POLICY.floors`, "Mirrors policy.yaml"), tests S7 in `router/test/router.test.ts` |
| **Incident E.** The plugin labels a provider failure but never changes model because of it, so a provider alert cannot by itself push tasks to a cheaper model | Observed (our code); Model fallbacks | `router/src/billing.ts` `classifyFailure()` (billing / rate_limit / task). OpenRouter only uses another model when the request lists fallback models (*Model fallbacks* docs) |
| **Incident E.** The provider incident timeline uses the usual status-page stages (Investigating, Identified, Resolved) for one model, latency only | Provider status pages | Atlassian Statuspage format, as on status.anthropic.com |
| A provider renaming a usage/cost field without a version bump is a named, simulated fault (`usage_fields_renamed`) on the Sim Hours `llm-provider` component | Sim Hours catalog | `simhours-scenario-author` `catalog.json`, `component_interface` for `software/llm-provider@1.0.0` |
| A provider cutting a key's effective rate limit is a named, simulated fault (`rate_limit_cut`) | Sim Hours catalog | `simhours-scenario-author` `catalog.json`, `component_interface` for `software/llm-provider@1.0.0` |

## Full references

- **Prompt caching prices A:** Anthropic, *Prompt caching*, Claude developer documentation. Cache
  read and write prices and lifetimes. Opened 5 December 2026.
  Usage-field quotes for incident D read 9 December 2026 at
  https://platform.claude.com/docs/en/build-with-claude/prompt-caching.
- **Prompt caching prices B:** OpenAI, *Prompt caching*, API documentation. Opened 5 December 2026.
  Usage-field quote for incident D read 9 December 2026 at
  https://developers.openai.com/api/docs/guides/prompt-caching.
- **Usage accounting:** OpenRouter, *Usage accounting*, documentation. Example usage objects for the
  Chat Completions and Responses shapes, `cached_tokens`, `cache_write_tokens`, `cost`. Read
  9 December 2026 at https://openrouter.ai/docs/guides/administration/usage-accounting.
- **Gateway free-tier limits:** OpenRouter, *API limits*. Free-tier request limits. Opened
  5 December 2026.
- **Pi extensions:** Pi, *Extension API*. `pi.setModel`, `model_select`, `before_provider_request`.
  Opened 5 December 2026.
- **OpenRouter models:** OpenRouter model pages, https://openrouter.ai/models, for
  `anthropic/claude-sonnet-4.5` and `google/gemini-2.5-flash-lite` input prices. Added 10 December 2026; page not re-opened yet, check before the interview.
- **Model fallbacks:** OpenRouter, *Model fallbacks* documentation (the `models` list on a request).
  Added 10 December 2026; page not re-opened yet, check before the interview.
- **Provider status pages:** Anthropic status page, https://status.anthropic.com (Atlassian
  Statuspage). Added 10 December 2026; page not re-opened yet, check before the interview.
- **Observed:** our own test logs, `experiments/midrun-switch/FINDING.md` and
  `experiments/midrun-switch/out/`, run against Pi 1.8.0 in Docker (`node:22-slim`) via OpenRouter,
  7 December 2026.
- **Sim Hours catalog:** the `simhours-world-author` and `simhours-scenario-author` skills'
  `reference/catalog.json`, and the `swan` MCP server's `component_interface` tool, read
  9 December 2026 while authoring `interim/world/`.
