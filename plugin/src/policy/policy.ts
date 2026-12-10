// The policy: readable rules, versioned. Mirrors policy.yaml (to be written for non-engineers).
import type { Tier } from "../types.ts";
import { TIER_ORDER } from "../types.ts";

export const POLICY = {
  version: "0.1.0",
  floors: [ { path: "payments/", min: "middle" as Tier }, { path: "auth/", min: "middle" as Tier } ],
  minCallsBetweenSwitches: 4,      // flip-flop guard (S8)
  stepUp: { failedTests: 3, failedCommands: 3, repeatedEdits: 3 },
  stepDown: { cleanCalls: 4 },
  effortGraceCalls: 2,             // after raising effort, wait this many failing calls before switching up (S6)
  extraThinkingTokens: 3000,       // assumed extra output when effort goes to high
};

export const rank = (t: Tier) => TIER_ORDER.indexOf(t);
export const maxTier = (a: Tier, b: Tier) => (rank(a) >= rank(b) ? a : b);

/** Floors are applied AFTER the engine, from file paths only, never from ticket text. */
export function floorFor(paths: string[]): { tier: Tier; rule: string } | null {
  let best: { tier: Tier; rule: string } | null = null;
  for (const f of POLICY.floors)
    if (paths.some((p) => p.startsWith(f.path) || p.includes("/" + f.path)))
      if (!best || rank(f.min) > rank(best.tier)) best = { tier: f.min, rule: `floor:${f.path}` };
  return best;
}
