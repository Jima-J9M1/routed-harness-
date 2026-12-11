# Routed Harness

A plugin for the [Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) coding agent that picks the
model and the effort for every LLM call. It uses a cheaper model when the work goes well and a stronger one when it
gets stuck. It prices every switch against the warm prompt cache before making it. It keeps the routing policy
apart from the component that suggests a model, and it explains each decision to the engineer.
Built for TRP2 Week 1 (Copperline's agent bill doubled).

| | Version |
|---|---|
| Pi | `@earendil-works/pi-coding-agent` **1.8.0** (needs Node >= 22.19) |
| Harbor | **0.6.1**, dataset `swe-rebench/swe-rebench-leaderboard` 1.0.1 |
| Agent adapter | `scripts/harbor/routed_pi.py` (`routed_pi:RoutedPi`, subclass of Harbor's `Pi` agent) |
| Frozen tag | see RESULTS.md (pushed on Friday) |

## Install (one command)

```bash
scripts/install.sh        # npm install -g Pi 1.8.0, then `pi install ./plugin`
```

After this, every `pi` run loads the plugin. Settings come from the environment (`ROUTER`, `ROUTER_ENGINE`,
`ROUTER_MODELS`, `ROUTER_POLICY`; see the header of `plugin/src/index.ts`). Provider keys go in `.env`, which git ignores.

## Run any configuration (one command)

```bash
scripts/run.sh <A|B|D|E|F> <task list> [attempts]
scripts/run.sh D tasks/tuning.txt 1
scripts/run_matrix.sh tasks/tuning.txt "A B D E" 1 2   # several configs, one image download per task, 2 tasks at a time
python3 scripts/analyze.py --tasks tasks/tuning.txt    # runs/ -> the RESULTS tables
```

The configurations are in `configs/` (see `configs/README.md`):
- A: strongest model pinned
- B: cheapest pinned
- D: our plugin with engine 1 (rules)
- E: our plugin with engine 2 (difficulty score)
- F: A's model in terminus-2

## Use it in Pi

- `/route` shows the receipt: the model mix, the cost, the cache hit rate, and the estimated cost of staying on config A's model.
- `/route off` pins config A's model and stops routing. `/route on` resumes.
- In non-interactive runs, `ROUTER=off` does the same as `/route off`.
- Every decision is one JSON line in `decisions.jsonl` (in Harbor runs: `agent/routed/` inside each trial), and the receipt is saved as `receipt.json`.

## Layout

| Path | What |
|---|---|
| `plugin/policy.yaml` | the routing policy: floors, switching rules, budget, allowed models, fail-safe (see POLICY.md) |
| `plugin/models.yaml`, `configs/models-nvidia.yaml` | model pools: tiers, providers, list prices |
| `plugin/src/engines/` | engine 1 (`rules.ts`) and engine 2 (`engine2.ts`): they suggest, never decide |
| `plugin/src/router/` | `optimized.ts` applies policy, then prices stay vs switch vs effort; `naive.ts` is the strawman |
| `plugin/src/pricing/` | price sheets, the switch-cost estimator, billing vs task failure |
| `plugin/src/guard/`, `commands/`, `trace/`, `state/` | guardrails, receipt and `/route`, trace writer, Pi events -> router state |
| `plugin/src/index.ts` | the Pi entry: events in, `setModel` / `setThinkingLevel` out |
| `plugin/test/` | 59 tests: `cd plugin && npm test` |
| `scripts/` | install, run, matrix, analysis, tuning-set selection, Harbor adapter |
| `tasks/` | tuning (20), held-out (5), injection (5) task lists |
| `runs/` | Harbor outputs, one folder per config and job, with our traces inside each trial |
| `docs/ARCHITECTURE.html` | diagrams of every flow |
| `interim/`, `PREDICTIONS.md` | the interim submission (Sim Hours scenarios), as committed |

## Reports

DESIGN.md, POLICY.md, REPLAY.md, RESULTS.md, FAILURES.md, CLAIMS.md, KNOWN_GAPS.md, MEMO.md, HELDOUT.md, PREDICTIONS.md.

## Credits

- Harbor's built-in Pi agent (`harbor.agents.installed.pi.Pi`, Harbor 0.6.1) is the base class of our adapter. **Ours:**
  the Node install, the plugin upload, the environment passing, and the injection option.
- Pi 1.8.0 extension API (`ExtensionAPI`) is used as published.
- **Everything under `plugin/`, `scripts/` and `configs/` is our own code.**
- Task data: SWE-rebench leaderboard (Nebius AI R&D) via Harbor.
