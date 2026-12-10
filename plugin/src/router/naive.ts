// NAIVE router: do whatever the engine says. No floors, no prices, no guard, never changes effort.
// It is the baseline design we improve on; the tests show where it breaks.
import type { Router, State, Decision } from "../types.ts";
import { rulesEngine } from "../engines/rules.ts";
import { BY_TIER } from "../pricing/prices.ts";

export const naive: Router = {
  name: "naive",
  decide(s: State): Decision {
    const engine = rulesEngine(s);
    const target = BY_TIER[engine.tier];
    if (target !== s.model) return { action: "switch", model: target, effort: s.effort, rule: "engine_says", engine };
    return { action: "stay", model: s.model, effort: s.effort, rule: "engine_says", engine };
  },
};
