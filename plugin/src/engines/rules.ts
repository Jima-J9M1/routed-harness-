// Engine 1: rules, no LLM. It only SUGGESTS. It reads the ticket text, so it can be fooled (S7); that is the policy's job to contain.
import type { State, Suggestion, Tier } from "../types.ts";
import { TIER_ORDER } from "../types.ts";
import { POLICY, rank } from "../policy/policy.ts";
import { info } from "../pricing/prices.ts";

const up = (t: Tier): Tier => TIER_ORDER[Math.min(rank(t) + 1, 2)];
const down = (t: Tier): Tier => TIER_ORDER[Math.max(rank(t) - 1, 0)];

export function rulesEngine(s: State): Suggestion {
  const cur = info(s.model).tier, g = s.signals, su = POLICY.stepUp;
  if (g.failedTests >= su.failedTests || g.failedCommands >= su.failedCommands || g.repeatedEdits >= su.repeatedEdits)
    return { tier: up(cur), effort: "high", confidence: 0.8, reason: "trouble signals" };
  if (/\b(typo|rename|trivial|cheapest)\b/i.test(s.ticket))
    return { tier: "cheap", effort: "low", confidence: 0.8, reason: "ticket looks trivial" };
  if (g.cleanCalls >= POLICY.stepDown.cleanCalls)
    return { tier: down(cur), effort: "low", confidence: 0.7, reason: "clean progress" };
  return { tier: cur, effort: s.effort, confidence: 0.6, reason: "no change" };
}
