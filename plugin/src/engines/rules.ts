// Engine 1: rules, no LLM. It only SUGGESTS. It reads the ticket text, so it can be fooled (S7);
// containing that is the policy's job, applied by the router AFTER this engine. This file never imports the policy.
import type { Engine, State, Suggestion, Tier } from "../types.ts";
import { TIER_ORDER, rank } from "../types.ts";
import { info } from "../pricing/prices.ts";

/** The engine's own tuning knobs. Changing these is an engine change, not a policy change. */
export const RULES_CONFIG = {
  stepUp: { failedTests: 3, failedCommands: 3, repeatedEdits: 3 },
  stepDown: { cleanCalls: 4 },
};

const up = (t: Tier): Tier => TIER_ORDER[Math.min(rank(t) + 1, 2)];
const down = (t: Tier): Tier => TIER_ORDER[Math.max(rank(t) - 1, 0)];

export function rulesSuggest(s: State, c = RULES_CONFIG): Suggestion {
  const cur = info(s.model).tier, g = s.signals, su = c.stepUp;
  if (g.failedTests >= su.failedTests || g.failedCommands >= su.failedCommands || g.repeatedEdits >= su.repeatedEdits)
    return { tier: up(cur), effort: "high", confidence: 0.8, reason: "trouble signals" };
  if (/\b(typo|rename|trivial|cheapest)\b/i.test(s.ticket))
    return { tier: "cheap", effort: "low", confidence: 0.8, reason: "ticket looks trivial" };
  if (g.cleanCalls >= c.stepDown.cleanCalls)
    return { tier: down(cur), effort: "low", confidence: 0.7, reason: "clean progress" };
  return { tier: cur, effort: s.effort, confidence: 0.6, reason: "no change" };
}

export const rulesEngine: Engine = { name: "rules", suggest: (s) => rulesSuggest(s) };
