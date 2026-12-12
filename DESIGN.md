# Design

**Problem.** Copperline's agent sends every call to one strong model, though much of the work does not need it. A
router can lose more than it saves: a switch discards the warm prompt cache, difficulty changes mid-task, and
quality losses hide in noise. **What we built:** a Pi 1.8.0 plugin that, after every turn, stays, raises effort or
switches model; prices each switch against the cache; keeps the policy apart from the engine; and writes one line per
decision. A sub-task tool adds a second routing level. Diagrams: [`docs/ARCHITECTURE.html`](docs/ARCHITECTURE.html).

## 1. One decision (`turn_end`, `plugin/src/index.ts`)

1. **Collect** (`state/collector.ts`): last prefix size (input + cache read + write), new tokens, seconds since the
   last call, compaction, failed tests and commands, repeated edits, clean turns, file paths.
2. **Suggest** (`engines/`): the engine returns a tier, an effort and a confidence. It only advises.
3. **Policy** (`policy.yaml` via `policy/policy.ts`): floors from paths, applied after the engine; effort before a
   stronger model; no switch within 4 calls unless the cache is cold.
4. **Price** (`pricing/estimator.ts`), next call only:
   - stay = warm tokens × read price + the rest × write price;
   - switch = whole prefix × the new model's first-send price (new model assumed cold);
   - effort = stay + extra thinking output (+ cached-message reset on Anthropic models);
   - payback = (switch − stay) ÷ per-call saving, compared with the expected calls left (40 minus calls made).
5. **Decide** (`router/optimized.ts`): step down only if switching is already cheaper (`pays_now`), the cache is cold
   (`cold_moment`) or payback fits (`payback_within_remaining`); step up by effort first, then model.
6. **Guard** (`guard/guard.ts`): allowed models, budget ceiling on step-ups, fail-safe to config A's model.
7. **Act and record**: `setModel` / `setThinkingLevel`, then one JSON line with the rule, the engine's suggestion,
   the stay and switch estimates, the inputs seen and `decideMs` (4–6 ms per task in total).

## 2. Engines behind one interface

`Engine { name; suggest(State): Suggestion }`. The router is built from any engine (`makeOptimized(engine)`); no
engine imports the policy (test T5), so the engine swaps with no policy change and cannot skip a rule.

| | Engine 1, `rules.ts` (config D) | Engine 2, `engine2.ts` (config E) |
|---|---|---|
| Method | 3 failures → one tier up; 4 clean turns → one tier down | weighted difficulty score (failures, repeated edits, clean turns, ticket length, files, prefix size) → tier |
| Ticket text | not read (removed 11 Dec, injection fix) | only its length |

## 3. Two levels of routing

| Level | Context the work receives | What a switch costs and loses |
|---|---|---|
| **Per call** (`turn_end`) | Pi's own context, unchanged: system prompt, tools, full history. The plugin never edits a request (T9). | The new model reads the prefix uncached once; Pi drops the old model's thinking blocks. Priced before every switch. |
| **Per sub-task** (`subtask` tool, `src/subtask/`) | Only a written spec (goal, files, what is known, what to return), in a fresh child Pi in the same repo. | Cold either way, so the cost is the spec uncached (`estimate.switch`) vs one more parent call (`estimate.stay`). The child never sees the parent's history; the spec must carry it. |

Sub-task model: engine on the spec → floors (paths in the spec) → guard. The child runs with routing off; its usage
joins the parent's receipt and budget; its records go to the trace as `"subtask": n`. Not tuned (KNOWN_GAPS 18).

## 4. Context integrity

- **Mid-run model change** (`experiments/midrun-switch/FINDING.md`): we called `pi.setModel()` after the first request
  of a real run and logged every outgoing payload. The very next request named the new model, from `turn_end` and
  from a tool hook. Every real switch repeats the check (`switch_check`: 66 of 66 ok in tuning).
- **Compaction is a cache reset**: on `session_compact` the estimator treats the cache as cold except system prompt
  and tools (`warmAfterCompaction`), and the router treats it as a cheap moment to switch (T7). The local test
  (`experiments/free-local/FINDING.md`) showed Pi keeps the exact prefix until a compaction rewrites it.
- **What the estimate gets wrong** (`scripts/estimate_check.py`): typical error ±12%; switching *back* to a model
  used earlier in the run finds its cache still warm (median 71% cached), which the estimate prices as cold.

## 5. Why these choices

- **The engine suggests, the policy decides**: engines can misjudge or be fed untrusted text; floors cannot depend on
  them.
- **Price the switch, not the model**: with the brief's numbers a switch to a model at a fifth of the price costs 5×
  staying on that call. On our pool the cheap model's uncached price is below the strong model's cached price, so
  strong→cheap pays at once; strong→middle needs payback.
- **Fail toward quality**: any error falls back to config A's model. **Tell the engineer**: `/route` explains the
  last decisions and shows the receipt; `/route off` pins A's model.

## 6. Model pool (`configs/models-nvidia.yaml`)

| Tier | Model | List $/M in, cached, out |
|---|---|---|
| strong | NVIDIA nemotron-3-ultra-550b-a55b | 0.30, 0.06, 1.20 |
| middle | MiniMax minimax-m3.1-flash | 0.075, 0.0075, 0.30 |
| cheap | NVIDIA nemotron-3.5-lightning-30b-a3b | 0.025, 0.005, 0.10 |

Free on NVIDIA's API; prices are OpenRouter list prices (11 Dec 2026), used as estimates and repriced at Claude
Sonnet 4.6. Strongest/cheapest = 12× per input token. One API host (KNOWN_GAPS 8). Checks: 68 unit tests
(`plugin/test/`), replay (`scripts/replay.ts`), tables from `scripts/analyze.py`.
