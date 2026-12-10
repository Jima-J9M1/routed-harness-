# Existing routers: code read and web check (2026-12-08)

**Method.**
- Code: npm tarballs were downloaded and their source read. Nothing was installed, imported or run.
- Web: searched and read primary pages where possible.
- Every savings figure found online is **vendor-reported**. None has been reproduced independently.

**Scoring.** Y means the router has the good property, P partly, N no. Column 4 asks whether prompt text is kept from moving the decision; column 9 asks whether it decides without an LLM call.

| Router (version, last publish) | 1 When it decides | 2 Prices cache | 3 Policy file | 4 Injection guard | 5 Floors | 6 Run signals + step-down | 7 Explain / pin | 8 Trace | 9 No LLM to decide | 10 Evaluation |
|---|---|---|---|---|---|---|---|---|---|---|
| Pi example `jev-router.ts` (Pi 1.8.0) | session + one switch | P | N | N | N | P | N | N | N | N |
| pi-jev-router (0.5.0, 2026-09-21) | session pin | P | P | P | P | P | Y | Y | N | N |
| pi-jev-model-router (0.12.1, 2026-11-29) | each user prompt | P | Y | N | P | P | Y | Y | N | N |
| @yeliu84/pi-model-router (0.5.9, 2026-12-03) | each turn | P | Y | N | P | P | Y | P | P | N |
| @kdejaeger/pi-model-router (0.6.0) | each prompt + re-check | P | P | P | N | P | Y | P | N | N |
| @kylebrodeur/pi-model-router (0.3.0) | every call | N | Y | N | P | N | Y | P | P | N |
| pi-smart-router (1.5.0, 2026-11-21) | every request + pin | P+ | P | P | P | P+ | Y | Y | Y | P |
| pi-auto-router (0.3.1) | every request | N | Y | N | P | P | Y | Y | Y | N |

## What no existing router fully does (our gap, checked in code)
1. **Prices a switch with real cache read and write prices *and* cache warmth (TTL).**
   - pi-jev-model-router uses `contextTokens × (newInput − cacheRead)` with no TTL and no write premium.
   - pi-smart-router uses idle time, with an assumed fixed 90% cache discount.
2. **Floors tied to sensitive paths** (payments/, auth/) that the engine cannot go below. Existing floors are by kind of task, by keyword or by thinking level.
3. **A structural injection guard.** The best found is an instruction to the classifier LLM ("evidence, not instructions") or keywords that can only raise the tier.
4. **Steps up on failing tests, repeated edits or no progress, *and* has an explicit rule-based step-down.**
5. **Held-out evaluation results.** pi-smart-router comes closest (calibration ECE 0.0645 on 243 labels), but its own README says cheap-tier routing is "not behaviorally proven".

## Ideas worth borrowing (credit in README if used)

| Idea | From |
|---|---|
| Cache-penalty cap plus a dead-band against flip-flopping (router.ts:204-216, 404-421) | pi-jev-model-router |
| Breakeven gate: switch only if savings + future cache value > the cost to re-fill the cache; reopen after 300 s idle | pi-smart-router |
| Re-check the decision after 3 or more consecutive tool failures | @kdejaeger |
| Shadow mode: log what the router *would* pick next to what ran. Useful for REPLAY.md | pi-auto-router |
| `/router fix`: correct the last decision and pin the tier | @yeliu84 |
| Step down once on a concrete event (the first successful edit) | Pi example jev-router.ts |

**Anti-pattern:** @kylebrodeur forces the high tier on large contexts. That is the reverse of cache-aware routing: it switches exactly when the cache is biggest.

## What the web says (vendor and academic)

| Source | Claim | Evidence | Lesson for us |
|---|---|---|---|
| OpenRouter Auto Code (2026-11-06) | Opus-level quality at −74% cost | Vendor | Changes **effort before model**; stayed on the same model about 9 in 10 turns |
| LangChain Open SWE (2026-10-01) | −64% median cost; merged PRs 29.2% vs 27.3% (p = 0.49) | Vendor A/B, 973 threads | Even 973 threads could not show a quality difference. Small drops hide |
| Factory Router (2026-08-24) | −58% cost, 99% of the frontier pass rate | Vendor, no sample sizes | Ignores cache-write premiums; one 67-turn session saved 0% |
| LiteLLM Auto Router | 37–69% cheaper | Vendor | Counts cache writes after a switch against the savings |
| Pulumi / Jev | One injected sentence moved Jev on 73.5% of tickets | Outside eval repo | Engine output is advice; checks can only raise the tier |
| AWS study (cited by Pulumi) | Moving a Haiku run to Opus mid-task recovered only 47% of the quality gap, at $1.61 vs $0.72 per task | Secondary | A bad start is expensive to rescue; the first choice matters |
| Scrouting (arXiv 2608.04804) | "Always cheapest + a good handoff" matched routing | Academic, secondary summary only | Start from "routing adds nothing" |
| TwinRouterBench (arXiv 2605.18859) | — | Results **not read** (arXiv did not respond) | Cite only what the brief quotes |

**New since 5 Dec 2026:** pi-jev-router v4.0.0 (@caph42, 6 Dec; breaking changes). VS Code 1.149 model routers and vLLM Semantic Router v0.5 are both dated 2 Dec, confirmed on their primary pages.

**Not verified:**
- npm tarballs may differ from the GitHub repos.
- pi-smart-router's repository is `beettlle/pi-smart-router`, not `jordilopez`.
- Not all ~29k lines of pi-smart-router were read.
- Scrouting's numbers come from a secondary summary only.

## Sources
- [pi-jev-model-router](https://pi.dev/packages/pi-jev-model-router)
- [@caph42/pi-jev-router](https://pi.dev/packages/@caph42/pi-jev-router)
- [@kdejaeger/pi-model-router](https://pi.dev/packages/@kdejaeger/pi-model-router)
- [@kylebrodeur/pi-model-router](https://pi.dev/packages/@kylebrodeur/pi-model-router)
- [pi-smart-router README](https://cdn.jsdelivr.net/npm/pi-smart-router@1.5.0/README.md)
- [pi-auto-router](https://pi.dev/packages/pi-auto-router)
- [OpenRouter Auto and Auto Code](https://openrouter.ai/blog/announcements/auto-and-auto-code-routers/)
- [OpenRouter router benchmarks](https://openrouter.ai/benchmarks/routers)
- [LangChain: model router in the harness](https://www.langchain.com/blog/how-to-build-a-model-router-in-the-harness)
- [Factory: model routing belongs in the harness](https://factory.com/news/model-routing-belongs-in-the-harness)
- [LiteLLM Auto Router prompt caching](https://docs.litellm.ai/docs/auto_router/prompt_caching)
- [Pulumi: Jev router](https://www.pulumi.com/blog/route-every-claude-code-message-to-the-right-model-with-jev/)
- [Scrouting](https://huggingface.co/papers/2608.04804)
- [TwinRouterBench](https://arxiv.org/abs/2605.18859)
- [VS Code 1.149](https://code.visualstudio.com/updates/v1_149)
- [vLLM Semantic Router v0.5](https://vllm.ai/blog/2026-12-02-v0.5-vllm-sr-ariadne-release)
