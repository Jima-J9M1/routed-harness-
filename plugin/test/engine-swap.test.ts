// T5: engine swap. The policy file and its code do not change when the engine changes.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import type { Engine, State } from "../src/types.ts";
import { rank } from "../src/types.ts";
import { makeOptimized } from "../src/router/optimized.ts";
import { info, BY_TIER } from "../src/pricing/prices.ts";

const st = (o: Partial<State> = {}): State => ({
  model: BY_TIER.strong, effort: "low", prefixTokens: 60_000, newTokens: 2_000, secondsSinceLastCall: 20,
  compacted: false, paths: ["src/app.ts"], ticket: "Fix the failing build",
  callsSinceSwitch: 10, failuresSinceEffortRaise: null, expectedRemainingCalls: 5,
  signals: { failedTests: 0, failedCommands: 0, repeatedEdits: 0, cleanCalls: 0 }, ...o,
});

// A hostile engine: always says "cheapest, low effort", with full confidence.
const alwaysCheap: Engine = { name: "always-cheap", suggest: () => ({ tier: "cheap", effort: "low", confidence: 1, reason: "test" }) };

describe("T5: engine swap", () => {
  it("no engine file imports the policy", () => {
    for (const f of readdirSync(new URL("../src/engines/", import.meta.url)))
      assert.ok(!/policy/.test(readFileSync(new URL(`../src/engines/${f}`, import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("import")).join("\n")), f);
  });
  it("the policy does not import any engine", () => {
    const src = readFileSync(new URL("../src/policy/policy.ts", import.meta.url), "utf8");
    assert.ok(!/engines\//.test(src));
  });
  it("floors still hold with a different engine plugged in", () => {
    const r = makeOptimized(alwaysCheap);
    assert.equal(r.engine, "always-cheap");
    for (const path of ["payments/charge.py", "src/auth/login.ts"])
      for (const model of Object.values(BY_TIER)) {
        const d = r.decide(st({ model, paths: [path], signals: { failedTests: 0, failedCommands: 0, repeatedEdits: 0, cleanCalls: 9 } }));
        assert.ok(rank(info(d.model).tier) >= rank("middle"), `${path}: ${model} -> ${d.model}`);
      }
  });
});
