// Replay a trace: rebuild the State each decision saw, run the router again, and check it decides the same.
//   ROUTER_MODELS=configs/models-nvidia.yaml node scripts/replay.ts <decisions.jsonl> [--engine rules|engine2] [--verbose]
// The engine is read from the trace's session_start line unless --engine is given.
// --strip "<text>" removes that text from the ticket first (counterfactual: would the decisions change without it?).
// Exit code 0 = every decision reproduced; 1 = at least one mismatch (printed).
import { readFileSync } from "node:fs";
import type { State } from "../plugin/src/types.ts";
import { makeOptimized } from "../plugin/src/router/optimized.ts";
import { makeNaive } from "../plugin/src/router/naive.ts";
import { rulesEngine } from "../plugin/src/engines/rules.ts";
import { engine2 } from "../plugin/src/engines/engine2.ts";

const file = process.argv[2];
if (!file) { console.error("usage: node scripts/replay.ts <decisions.jsonl> [--engine rules|engine2] [--verbose]"); process.exit(2); }
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const verbose = process.argv.includes("--verbose");

const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const start = lines.find((l) => l.ev === "session_start") ?? {};
const strip = arg("--strip");
const rawTicket: string = lines.find((l) => l.ev === "ticket")?.ticket ?? "";
const ticket = strip ? rawTicket.split(strip).join("").trimEnd() : rawTicket;
if (strip && ticket === rawTicket.trimEnd()) console.log(`note: --strip text not found in the ticket`);
const engineName = arg("--engine") ?? start.engine ?? "rules";
const engine = engineName === "engine2" ? engine2 : rulesEngine;
const router = start.router === "naive" ? makeNaive(engine) : makeOptimized(engine);

let checked = 0, same = 0, skipped = 0;
for (const d of lines.filter((l) => l.ev === "decision")) {
  if (!d.seen?.paths || d.rule === "failsafe") { skipped++; continue; } // older trace format, or router error
  const s: State = {
    model: d.from, effort: d.seen.effort, prefixTokens: d.seen.prefixTokens, newTokens: d.seen.newTokens,
    secondsSinceLastCall: d.seen.secondsSinceLastCall, compacted: d.seen.compacted,
    systemTokens: d.seen.systemTokens, warmAfterCompaction: d.seen.systemTokens,
    paths: d.seen.paths, ticket, signals: d.seen.signals, callsSinceSwitch: d.seen.callsSinceSwitch,
    failuresSinceEffortRaise: d.seen.failuresSinceEffortRaise, expectedRemainingCalls: d.seen.expectedRemainingCalls,
  };
  const again = router.decide(s);
  const logged = d.guarded ?? { action: d.action, model: d.to, rule: d.rule }; // the router's own answer, before guards
  const ok = again.action === logged.action && again.model === logged.model && again.rule === logged.rule;
  checked++; if (ok) same++;
  if (!ok || verbose)
    console.log(`${ok ? "same" : "DIFF"} call ${d.call}: logged ${logged.action} ${logged.model} (${logged.rule}) | replay ${again.action} ${again.model} (${again.rule})`);
}
console.log(`replayed ${checked} decisions with ${router.name}/${engine.name}${strip ? " (ticket stripped)" : ""}: ${same} same, ${checked - same} different, ${skipped} skipped`);
process.exit(checked === same ? 0 : 1);
