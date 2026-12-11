// Step 7: policy.yaml and models.yaml. Rules change by editing a file, not code; bad files fail loudly.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseYaml } from "../src/config/yaml.ts";
import { loadPolicy, POLICY } from "../src/policy/policy.ts";
import { loadPool, BY_TIER } from "../src/pricing/prices.ts";

const tmp = (name: string, text: string) => {
  const f = join(mkdtempSync(join(tmpdir(), "cfg-")), name);
  writeFileSync(f, text);
  return f;
};
const BASE = readFileSync(new URL("../policy.yaml", import.meta.url), "utf8");

describe("YAML reader", () => {
  it("reads maps, lists of maps, inline lists, numbers, booleans, comments", () => {
    const y: any = parseYaml(`
# comment
a: 1.5          # trailing comment
b: hello
c: [x, "y z", 3]
d:
  - id: m1
    on: true
  - plain
e:
  f: null
`);
    assert.deepEqual(y, { a: 1.5, b: "hello", c: ["x", "y z", 3], d: [{ id: "m1", on: true }, "plain"], e: { f: null } });
  });
  it("rejects tabs, duplicate keys and bad indentation instead of guessing", () => {
    assert.throws(() => parseYaml("a:\n\tb: 1"), /tabs/);
    assert.throws(() => parseYaml("a: 1\na: 2"), /duplicate/);
    assert.throws(() => parseYaml("a: 1\n   b: 2"), /indent/);
  });
});

describe("policy.yaml", () => {
  it("the shipped policy loads with the agreed values", () => {
    assert.equal(POLICY.minCallsBetweenSwitches, 4);
    assert.deepEqual(POLICY.floors.map((f) => f.path), ["payments/", "auth/"]);
    assert.equal(POLICY.failsafeModel, BY_TIER.strong);
    assert.equal(POLICY.budgetPerTask, 2);
  });
  it("a new floor is one line in the file, no code change", () => {
    const p = loadPolicy(tmp("p.yaml", BASE.replace("floors:\n", "floors:\n  - path: billing/\n    min: strong\n")));
    assert.deepEqual(p.floors[0], { path: "billing/", min: "strong" });
  });
  it("bad values stop the plugin with a clear message", () => {
    assert.throws(() => loadPolicy(tmp("p.yaml", BASE.replace("min: middle", "min: medium"))), /floors\[0\]\.min must be one of/);
    assert.throws(() => loadPolicy(tmp("p.yaml", BASE.replace("failsafe_model: tier:strong", "failsafe_model: gpt-9"))), /not a model in models.yaml/);
    assert.throws(() => loadPolicy(tmp("p.yaml", BASE.replace("budget_per_task_usd: 2.0", "budget_per_task_usd: lots"))), /budget_per_task_usd/);
  });
  it("interim incident A: a renamed floors key stops the plugin instead of loading no floors", () => {
    assert.throws(() => loadPolicy(tmp("p.yaml", BASE.replace("floors:\n", "minimum_tiers:\n"))), /missing key "floors"|unknown key "minimum_tiers"/);
    assert.throws(() => loadPolicy(tmp("p.yaml", BASE.replace("    min: middle", "    min_tier: middle"))), /unknown key "min_tier"/);
    assert.throws(() => loadPolicy(tmp("p.yaml", BASE.replace("budget_per_task_usd", "budget_usd"))), /budget_per_task_usd|unknown key "guard.budget_usd"/);
  });
  it("allowed_models can be a list", () => {
    const p = loadPolicy(tmp("p.yaml", BASE.replace("allowed_models: all", `allowed_models: [${BY_TIER.strong}, ${BY_TIER.middle}]`)));
    assert.deepEqual(p.allowedModels, [BY_TIER.strong, BY_TIER.middle]);
  });
});

describe("models.yaml", () => {
  const POOL_TEXT = readFileSync(new URL("../models.yaml", import.meta.url), "utf8");
  it("every tier points at a model of that tier", () => {
    assert.throws(() => loadPool(tmp("m.yaml", POOL_TEXT.replace("strong: anthropic/claude-sonnet-4.6", "strong: anthropic/claude-haiku-4.5"))), /points at a middle model/);
  });
  it("a provider block is read (for NVIDIA and other OpenAI-compatible providers)", () => {
    const p = loadPool(tmp("m.yaml", POOL_TEXT.replace("providers: []", "providers:\n  - name: nvidia\n    base_url: https://integrate.api.nvidia.com/v1\n    api_key_env: NVIDIA_API_KEY\n    api: openai-completions")));
    assert.equal(p.providers[0].name, "nvidia");
  });
  it("missing prices fail loudly (no made-up numbers)", () => {
    assert.throws(() => loadPool(tmp("m.yaml", POOL_TEXT.replace("    output: 15.0\n", ""))), /"output" must be a number/);
  });
  it("the pool file never imports the policy (keeps T5 true through prices.ts)", () => {
    const src = readFileSync(new URL("../src/pricing/prices.ts", import.meta.url), "utf8");
    assert.ok(!/policy/.test(src.split("\n").filter((l) => l.startsWith("import")).join("\n")));
  });
});
