# World: Copperline's agent platform (December 2026)

Copperline is a payments company in Toronto with 220 engineers. Most coding work goes through Pi, the coding agent. The routing plugin `copperline-route` was rolled out to three pilot teams on 1 December.

Each behaviour below is labelled **[doc]** (documented; see SOURCES.md) or **[observed]** (seen in our own runs this week; see `experiments/*/FINDING.md`).

## People and work

| Team | Engineers | Typical Pi work | Sensitive paths |
|---|---|---|---|
| Payments Core | 40 | refunds, FX rounding, ledger fixes, settlement jobs | `payments/`, `ledger/` |
| Identity | 25 | OAuth flows, session handling, token rotation | `auth/` |
| Merchant Tools | 35 | dashboards, CSV exports, internal admin pages | none |
| Platform | 12 | the gateway, API keys, CI and the benchmark job | `infra/` |
| Tooling | 6 | Pi, the routing plugin and its policy | — |

- An engineer runs Pi in a dev container from the terminal. A typical task is 20 to 60 LLM calls and 10 to 40 minutes.
- Before the pilot, every session ran on one frontier model at default effort. The bill doubled in two quarters.

## The routing plugin: `copperline-route`

| Part | What it is | Owner |
|---|---|---|
| `policy.yaml` (v0.1.0) | Allowed models, cost ceiling per task, floors (`payments/` and `auth/` never below the middle tier), step-up and step-down rules, at least 4 calls between switches | Tooling. Changes need review by Tooling **and** the Payments Core lead |
| Engine 1 (rules) | Suggests a tier from run signals and the ticket text. No LLM | Tooling |
| Engine 2 (features) | A small model trained on session features | Tooling |
| Estimator | Before any switch: cost to stay vs switch vs raise effort, from prefix size, cache warmth and prices (from Pi's model catalog) | Tooling |
| Decision records | One JSONL line per decision in `traces/`, filled in later with the provider-reported usage | Tooling |
| `/route` | Explains the last decisions in plain words | Tooling |
| Receipt | At task end: model mix, cost, cache hit rate, estimated cost if pinned to A (labelled as an estimate) | Tooling |
| `/route off` | Pins one model and stops routing | Any engineer can run it |

## Models, prices and caches

| Tier | Model (via OpenRouter) | Input / cache read / cache write / output, $ per M tokens | Cache behaviour |
|---|---|---|---|
| Strong | claude-sonnet-4.6 | 3.00 / 0.30 / 3.75 / 15.00 | 5-minute lifetime, refreshed on each hit; write 1.25x input, read 0.1x input [doc]. Changing thinking parameters invalidates cached messages [doc] |
| Middle | claude-haiku-4.5 | 1.00 / 0.10 / 1.25 / 5.00 | Same as above. Minimum cacheable prompt 4,096 tokens [doc] |
| Cheap | gemini-2.5-flash-lite | 0.10 / 0.01 / *listed 0.083* / 0.40 | Implicit caching, no write surcharge [doc]. Pi's catalog lists a write price below input [observed] |

- Prices are from Pi 1.8.0's model catalog via OpenRouter, read on 8 December [observed].
- **Caches are shared across requests within one account or workspace** [doc], and seen across sessions [observed].
- Pi's compaction replaces the history with a summary. Only the system prompt and tools stay identical afterwards [observed, local model].

## Gateway and keys
- OpenRouter is the single gateway. Each team has one key with a monthly credit limit, owned by Platform.
- Pi asks for the model's **full output limit** on every request (64k to 128k tokens) [observed]. OpenRouter reserves credit against that limit and answers **402** when the key cannot cover it [observed].
- Platform gets a credit alert at 20% remaining, but only by email, to the Platform on-call mailbox.

## Where people look

| Signal | Where | Who reads it |
|---|---|---|
| Daily spend per team and per model | Cost dashboard (from OpenRouter billing export, updated hourly) | FinOps, team leads |
| Estimate accuracy (estimated vs billed cost per decision, split by stay and switch) | Grafana panel "router-estimates", fed from `traces/` | Tooling on-call |
| Nightly benchmark: pass rate and cost for A, B, D on 20 SWE-rebench tasks | `#tooling-bench` Slack channel, Harbor run outputs in `runs/` | Tooling |
| Decision records | `traces/*.jsonl`, `/route` | Tooling, any engineer |
| Pi run events (stopReason, errorMessage) | Harbor job logs | Tooling, Platform |
| Credit balance per key | OpenRouter `/api/v1/key`, credit email | Platform |

## On-call
- **Tooling on-call:** pages on a benchmark pass-rate drop of more than 15 points, or an estimate-accuracy error above ±10% for 2 hours.
- **Platform on-call:** pages on gateway errors above 5% for 10 minutes. Credit alerts are email only.
- **FinOps:** a weekly review. There is no page.

## Recent changes this week (the background that decoys come from)
- **Mon 7 Dec:** Pi upgraded from 1.7.4 to 1.8.0 on all dev containers. The system prompt wording changed.
- **Tue 8 Dec:** policy PR #212 merged, lowering the step-up threshold from 3 failed commands to 2.
- **Tue 8 Dec:** OpenRouter posted a pricing-page update for Gemini 3 models (not 2.5).
- **Wed 9 Dec, 14:00–14:40 Toronto time:** a provider status page shows "elevated latency" for one Anthropic region.
