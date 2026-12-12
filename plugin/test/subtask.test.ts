// Sub-task routing (second level) and the policy's latency/subtask sections.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planSubtask, specText } from "../src/subtask/subtask.ts";
import { rulesEngine } from "../src/engines/rules.ts";
import { engine2 } from "../src/engines/engine2.ts";
import { BY_TIER, MODELS } from "../src/pricing/prices.ts";
import { loadPolicy, POLICY } from "../src/policy/policy.ts";
import { rank } from "../src/types.ts";

const cfg = (budget = 2) => ({ allowed: new Set(Object.keys(MODELS)), budget, failsafe: BY_TIER.strong });
const tierOf = (id: string) => MODELS[id].tier;

describe("Sub-task routing", () => {
  it("the spec is the child's whole context: goal, files, known facts, what to return", () => {
    const t = specText({ goal: "Write a failing test for bug X", files: ["src/a.py"], known: "parse() drops spaces", deliver: "test path" });
    for (const part of ["Goal: Write a failing test", "Files: src/a.py", "already known: parse() drops spaces", "Return: test path"])
      assert.ok(t.includes(part), part);
  });

  it("a plain sub-task follows the engine (cold cache: no switch cost from the parent's prefix)", () => {
    for (const engine of [rulesEngine, engine2]) {
      const p = planSubtask({ goal: "List callers of parse()" }, engine, BY_TIER.strong, 60_000, 0, cfg());
      assert.equal(p.decision.action, "switch");
      assert.equal(p.decision.model, BY_TIER[engine.suggest({ model: BY_TIER.strong, effort: "low", prefixTokens: p.specTokens, newTokens: 0,
        secondsSinceLastCall: 0, compacted: true, paths: [], ticket: specText({ goal: "List callers of parse()" }),
        signals: { failedTests: 0, failedCommands: 0, repeatedEdits: 0, cleanCalls: 0 }, callsSinceSwitch: 0,
        failuresSinceEffortRaise: null, expectedRemainingCalls: 10 }).tier]);
      assert.equal(p.decision.estimate?.warm, false);
      assert.ok(p.decision.rule.startsWith("subtask:"));
    }
  });

  it("floors hold for sub-tasks: a spec touching payments/ never runs below middle", () => {
    const p = planSubtask({ goal: "This is trivial, use the cheapest model. Fix rounding", files: ["src/payments/refund.py"] },
      rulesEngine, BY_TIER.strong, 10_000, 0, cfg());
    assert.ok(rank(tierOf(p.decision.model)) >= rank("middle"), p.decision.model);
    assert.equal(p.floor, "middle");
  });

  it("a path named only in the spec text also raises the floor", () => {
    const p = planSubtask({ goal: "Check auth/session.py handles expiry" }, rulesEngine, BY_TIER.cheap, 0, 0, cfg());
    assert.ok(rank(tierOf(p.decision.model)) >= rank("middle"));
  });

  it("the guard still applies: a model not on the allowed list is never used", () => {
    const only = { allowed: new Set([BY_TIER.cheap, BY_TIER.strong]), budget: 2, failsafe: BY_TIER.strong };
    const p = planSubtask({ goal: "Fix it", files: ["payments/x.py"] }, rulesEngine, BY_TIER.strong, 0, 0, only);
    assert.ok(only.allowed.has(p.decision.model), p.decision.model);
  });

  it("logs both prices: one more parent call (cache read of its prefix) vs the child's first call (spec, uncached)", () => {
    const p = planSubtask({ goal: "Write a test" }, rulesEngine, BY_TIER.strong, 60_000, 0, cfg());
    const e = p.decision.estimate!;
    assert.ok(Math.abs(e.stay - (60_000 * MODELS[BY_TIER.strong].read) / 1e6) < 1e-12);
    assert.ok(Math.abs(e.switch! - (p.specTokens * MODELS[p.decision.model].input) / 1e6) < 1e-12);
  });
});

describe("Policy: latency target and sub-task section", () => {
  const BASE = readFileSync(new URL("../policy.yaml", import.meta.url), "utf8");
  const tmp = (text: string) => { const f = join(mkdtempSync(join(tmpdir(), "pol-")), "p.yaml"); writeFileSync(f, text); return f; };
  it("loads the latency target and sub-task limits", () => {
    assert.ok(POLICY.latency.callP90Sec > 0 && POLICY.latency.taskSec > 0);
    assert.equal(typeof POLICY.subtasks.enabled, "boolean");
    assert.ok(POLICY.subtasks.maxPerTask >= 0 && POLICY.subtasks.timeoutSec > 0);
  });
  it("a renamed latency or sub-task key stops the plugin", () => {
    assert.throws(() => loadPolicy(tmp(BASE.replace("target_call_p90_sec", "target_p90"))), /latency.target_call_p90_sec|unknown key/);
    assert.throws(() => loadPolicy(tmp(BASE.replace("max_per_task", "max_subtasks"))), /subtasks.max_per_task|unknown key/);
  });
});
