// Pi plugin entry. Connects Pi's events to the router:
//   message_end  -> record usage           tool_execution_end -> record failures, paths, edits
//   turn_end     -> decide, then act        before_provider_request -> check the model really changed (T1), never edit (T9)
// Settings (environment):
//   ROUTER=optimized|naive|off   ROUTER_TRACE_DIR (default /logs/agent/routed)   ROUTER_PROVIDER (default openrouter)
//   ROUTER_FAILSAFE_MODEL (default: the strong model = config A)   ROUTER_EXPECTED_CALLS (default 40)   ROUTER_TASK_ID
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Decision, Router } from "./types.ts";
import { Collector, toEffort } from "./state/collector.ts";
import { TraceWriter } from "./trace/writer.ts";
import { optimized } from "./router/optimized.ts";
import { naive } from "./router/naive.ts";
import { BY_TIER, MODELS } from "./pricing/prices.ts";

const textOf = (r: any): string => {
  if (typeof r === "string") return r;
  const c = r?.content;
  if (Array.isArray(c)) return c.map((x: any) => x?.text ?? "").join("\n");
  return JSON.stringify(r ?? "");
};

export default function routedHarness(pi: ExtensionAPI) {
  const env = process.env;
  const mode = env.ROUTER ?? "optimized";
  const router: Router | null = mode === "naive" ? naive : mode === "off" ? null : optimized;
  const provider = env.ROUTER_PROVIDER ?? "openrouter";
  const failsafe = env.ROUTER_FAILSAFE_MODEL ?? BY_TIER.strong;
  const expectedCalls = Number(env.ROUTER_EXPECTED_CALLS ?? 40);
  const trace = new TraceWriter(env.ROUTER_TRACE_DIR ?? "/logs/agent/routed",
    { task: env.ROUTER_TASK_ID, router: router?.name ?? "off", engine: router?.engine });
  const c = new Collector();
  let expectModel: string | null = null; // set after a switch; checked at the next request
  let requests = 0;

  pi.on("session_start", async (_e, ctx) => {
    trace.write("session_start", { model: ctx.model?.id, thinking: ctx.thinkingLevel, pool: Object.keys(MODELS) });
  });

  pi.on("before_agent_start", async (e: any) => {
    if (e.messageType === "user" && !c.ticket) c.setTicket(e.prompt ?? "");
    c.systemTokens = Math.ceil(String(e.systemPrompt ?? "").length / 4);
  });

  pi.on("message_end", async (e: any) => {
    const m = e.message;
    if (m?.role !== "assistant" || !m.usage) return;
    const u = m.usage;
    c.onAssistant({ input: u.input ?? 0, output: u.output ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0 }, Date.now());
    trace.write("usage", { call: c.calls, model: m.model, input: u.input, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite,
      output: u.output, cost: u.cost?.total, error: m.errorMessage?.slice(0, 160) });
  });

  // tool_execution_end carries no args, so keep them from the matching start event.
  const pendingArgs = new Map<string, any>();
  pi.on("tool_execution_start", async (e) => { pendingArgs.set(e.toolCallId, e.args); });
  pi.on("tool_execution_end", async (e) => {
    c.onTool(e.toolName, pendingArgs.get(e.toolCallId), e.isError, textOf(e.result));
    pendingArgs.delete(e.toolCallId);
  });

  pi.on("session_compact", async (e) => { c.onCompact(); trace.write("compact", { reason: e.reason }); });

  pi.on("turn_end", async (e, ctx) => {
    c.onTurnEnd();
    if (!router || !e.toolResults?.length) return; // no tool results = the agent is finishing; nothing to route
    const cur = ctx.model?.id ?? "";
    const effort = toEffort(ctx.thinkingLevel ?? pi.getThinkingLevel());
    const toolChars = JSON.stringify(e.toolResults).length;
    let d: Decision | null = null, failed: string | null = null;
    try {
      if (!MODELS[cur]) throw new Error(`model ${cur} is not in the pool`);
      d = router.decide(c.toState(cur, effort, Date.now(), toolChars, expectedCalls));
    } catch (err) {
      failed = String((err as Error).message ?? err);
    }
    // Fail-safe: if the router cannot decide, go to config A's model (never the cheapest).
    if (!d) d = { action: cur === failsafe ? "stay" : "switch", model: failsafe, effort, rule: "failsafe",
      engine: { tier: "strong", effort, confidence: 0, reason: failed ?? "" } };

    let applied = d.action === "stay";
    if (d.action === "switch") {
      const m = ctx.modelRegistry.find(provider, d.model);
      applied = m ? await pi.setModel(m) : false;
      if (applied) { c.onSwitch(); expectModel = d.model; }
    } else if (d.action === "effort") {
      pi.setThinkingLevel(d.effort);
      applied = true; c.onEffortRaise();
    }
    trace.write("decision", { call: c.calls, turn: e.turnIndex, from: cur, to: d.model, action: d.action, effort: d.effort,
      rule: d.rule, engine: d.engine, estimate: d.estimate, signals: c.signals, cacheWarm: d.estimate?.warm,
      paths: [...c.paths].slice(0, 20), applied, error: failed });
    c.afterDecision();
  });

  // T1: the request after a switch must name the new model. T9: we return nothing, so the payload is never changed.
  pi.on("before_provider_request", (e: any) => {
    requests++;
    const sent = e.payload?.model;
    if (expectModel) {
      trace.write("switch_check", { request: requests, expected: expectModel, sent, ok: sent === expectModel });
      expectModel = null;
    }
  });
}
