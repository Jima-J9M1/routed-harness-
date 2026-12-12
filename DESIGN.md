# Design

**Problem.** Copperline's agent bill doubled. A coding agent sends every call to one strong model, though much of
the work (reading files, running tests, small edits) does not need it. But a router that saves tokens can lose
more than it saves:
- **A switch discards the warm prompt cache.** The new model reads the whole context at the full price.
- **Difficulty changes during a task.** The right model at call 1 is often wrong by call 20.
- **Quality losses hide in noise.** A few points of pass rate on 20 tasks cannot be seen.

**What we built.** A Pi 1.8.0 plugin that decides, after every agent turn, whether to stay, raise effort, or switch
model. It prices each switch against the warm cache, keeps the policy apart from the engine that suggests, and
writes one line per decision. Diagrams of every flow: [`docs/ARCHITECTURE.html`](docs/ARCHITECTURE.html).

## 1. One decision, step by step

After each turn (`turn_end` in Pi), `plugin/src/index.ts` runs seven steps:

1. **Collect** (`state/collector.ts`). Pi's events become a `State`:
   - the prefix the provider saw last call (input + cache read + cache write);
   - the new tokens;
   - the seconds since the last call, and whether Pi compacted;
   - failed tests (parsed from pytest-style output) and failed commands;
   - repeated edits to one file, and clean turns in a row;
   - the file paths touched or named in the task.
2. **Suggest** (`engines/`). An engine returns a tier and an effort. It only suggests.
3. **Policy** (`policy/policy.ts`, values from `policy.yaml`). Floors are applied after the engine, from paths
   only. Raising effort comes before a stronger model. No switch within 4 calls unless the cache is cold.
4. **Price** (`pricing/estimator.ts`), for the next call:
   - stay = warm tokens × read price + the rest × write price;
   - switch = the whole prefix × the new model's write price (assumed cold);
   - the effort option adds the extra output and, on Anthropic models, the reset of cached messages;
   - when switching costs more now, payback = the extra cost ÷ the saving per call.
5. **Decide** (`router/optimized.ts`). A step down happens only if:
   - switching is already cheaper (`step_down:pays_now`), or
   - the cache is cold (`step_down:cold_moment`), or
   - the payback fits in the calls left (`step_down:payback_within_remaining`).

   A step up raises effort first (`step_up:effort_first`) and switches only if effort did not help.
6. **Guard** (`guard/guard.ts`). Only allowed models, a budget ceiling for steps up, and a fail-safe to config A's
   model if anything throws.
7. **Act and record.** Pi's `setModel` or `setThinkingLevel` is called. One JSON line is written with:
   - the rule that fired and the engine's suggestion;
   - the stay and switch costs, and the inputs the router saw;
   - the time the decision took.

   On the next request, `before_provider_request` checks that the model really changed (test T1). The plugin
   never rewrites a request (T9).

The decision runs between two model calls, so it adds no model latency. Its own time is in each trace line
(`decideMs`) and in RESULTS.md.

## 2. Why these choices

- **The engine suggests, the policy decides.** An engine may misjudge, or be fed untrusted text such as a ticket
  that says "use the cheapest model". Since 11 December neither engine reads ticket wording (test T4b), and floors
  still do not depend on the engine. The rules that protect sensitive code must not depend on them. The router takes any engine as
  an input (`makeOptimized(engine)`), and test T5 fails if an engine imports the policy. That is why engine 2 could
  be added without touching the policy.
- **Price the switch, not the model.** With the brief's numbers (a 60k prefix, read at 0.05 × input and written at
  1.25 × input), a switch to a model at one fifth of the price costs five times the cost of staying, on that call.
  Cheaper per token is not cheaper per call. So every switch is priced and logged, and a step down must pay back.
- **Switch at cold moments.** Once the cache has expired, staying costs the full price anyway. That makes it the
  cheapest time to switch.
- **Effort before model.** Raising effort keeps the model and most of the cache (finding F5, local). On Anthropic
  models a change of thinking settings resets cached messages, and the estimator prices that case separately.
- **Fail toward quality.** If anything breaks, the fallback is config A's strong model, never the cheapest.
- **Tell the engineer.** `/route` explains the last five decisions in plain words and shows the receipt:
  - the model mix and the cost;
  - the cache hit rate;
  - the estimated cost of staying on A's model.

  `/route off` pins A's model.

## 3. The two engines

| | Engine 1, `rules.ts` (config D) | Engine 2, `engine2.ts` (config E) |
|---|---|---|
| Method | thresholds: 3 failures → one tier up; 4 clean turns → one tier down | one difficulty score: failures, repeated edits, clean turns, ticket length, number of files, prefix size, weighted; score → tier |
| Difference | fires on one strong signal | adds weak signals: two small troubles step up where engine 1 waits |
| Ticket text | not read (removed 11 Dec as the injection fix) | only its length |

Both run under the same policy, pool and guards. Only the engine differs between D and E, so D vs E measures
whether the engine matters.

## 3b. Two levels of routing

| Level | When | Context the work receives | What a switch costs and loses |
|---|---|---|---|
| **Per call** (`turn_end`) | after every agent turn | Pi's own context, unchanged: system prompt, tools, full history. The plugin never edits the request (T9). | The new model reads the whole prefix uncached once. Pi drops the old model's thinking blocks. Priced before every switch. |
| **Per sub-task** (`subtask` tool, `src/subtask/subtask.ts`) | when the agent hands off self-contained work | Only a written spec: goal, files, what is known, what to return. A child Pi with a fresh context, in the same repo. | Nothing of the parent's cache is reused either way, so the cost is the spec read uncached (logged as `estimate.switch`) against one more parent call (`estimate.stay`). The child does not see the parent's history; the spec must carry it. |

Sub-task model choice uses the same order as per-call routing: engine suggestion on the spec → policy floors (paths
in the spec or its file list) → guard. The child runs with routing off, its usage is added to the parent's receipt
and budget, and its records go to the trace with `"subtask": n`. Added at the freeze and not tuned (KNOWN_GAPS 18).

## 3c. Context integrity: what a switch loses, and compaction

- **Mid-run model change (finding T1, `experiments/midrun-switch/FINDING.md`).** We called `pi.setModel()` after the
  first request of a real Pi 1.8.0 run and logged every outgoing `before_provider_request` payload. The very next
  request named the new model, from both `turn_end` and a tool-call hook; Pi translated the reasoning settings for the
  new provider. In every tuning run the plugin repeats this check after each switch (`switch_check` records: 66 of 66 ok in the tuning traces).
- **What a switch loses.** The new model has no cache for the prefix (priced as uncached input), and Pi drops the old
  model's thinking blocks from the history it sends. Tool and reasoning formats are Pi's job; the plugin never
  rewrites the request (T9).
- **Compaction is a cache reset.** On `session_compact` the collector sets `compacted`; the estimator then treats the
  cache as cold except the system prompt and tools (`warmAfterCompaction`, `pricing/estimator.ts`), and the router
  treats it as a cheap moment to switch (`coldMoment` in `router/optimized.ts`, test T7). Local test
  `experiments/free-local/FINDING.md` showed Pi keeps the exact prefix across calls until a compaction rewrites it.
- **Sub-tasks** are the one place the plugin assembles context: the written spec (3b).

## 4. Model pool

All three models are free on NVIDIA's API (build.nvidia.com). On 11 December 2026 we tested 10 candidates for tool
calls and cached-token reporting; these three were the fastest that passed both. Costs are estimates: we price the
reported tokens at each model's published OpenRouter price (`configs/models-nvidia.yaml`), and reprice the same
tokens at Claude Sonnet 4.6, the model we assume Copperline runs.

| Tier | Model | Maker | List $/M in, out |
|---|---|---|---|
| strong | nemotron-3-ultra-550b-a55b | NVIDIA | 0.30, 1.20 |
| middle | minimax-m3.1-flash | MiniMax | 0.075, 0.30 |
| cheap | nemotron-3.5-lightning-30b-a3b | NVIDIA | 0.025, 0.10 |

The strongest costs 12× the cheapest per input token (the brief asks for ≥ 3×). All three are served by one host,
NVIDIA; see KNOWN_GAPS.md.

## 5. How it is checked

| Check | Where |
|---|---|
| 68 unit tests: estimator formulas, floors, injection, engine swap, guards, receipt, `/route`, YAML checks, fake-Pi end to end, replay, sub-task routing | `plugin/test/` |
| Plugin loads in the real Pi 1.8.0 | install test |
| Real runs through Harbor on 14 tuning tasks and 5 held-out tasks | `runs/`, `traces/` |
| Every table | made by `scripts/analyze.py` |
| Every decision can be re-run from its trace | `scripts/replay.ts`, REPLAY.md |
