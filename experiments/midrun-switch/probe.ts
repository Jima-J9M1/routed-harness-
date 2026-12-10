// Mid-run model-change probe for Pi 1.8.0.
// Question: does pi.setModel() called during an agent run take effect at the NEXT LLM call?
// Env: PROBE_TO="provider/model-id"  PROBE_TRIGGER="turn_end"|"tool_call"  PROBE_LOG=/out/probe.jsonl
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";

export default function (pi: ExtensionAPI) {
  const log = process.env.PROBE_LOG ?? "/out/probe.jsonl";
  const [toProv, ...rest] = (process.env.PROBE_TO ?? "").split("/");
  const toId = rest.join("/");
  const trigger = process.env.PROBE_TRIGGER ?? "turn_end";
  let turn = -1, req = 0, switched = false;
  const w = (o: object) => appendFileSync(log, JSON.stringify({ ts: Date.now(), turn, ...o }) + "\n");

  async function doSwitch(ctx: any, where: string) {
    if (switched) return;
    switched = true;
    const m = ctx.modelRegistry.find(toProv, toId);
    const ok = m ? await pi.setModel(m) : false;
    w({ ev: "switch_called", where, to: `${toProv}/${toId}`, found: !!m, ok, reqsBefore: req });
  }

  pi.on("session_start", async (_e, ctx: any) => w({ ev: "session_start", model: `${ctx.model?.provider}/${ctx.model?.id}`, trigger }));
  pi.on("turn_start", async (e: any) => { turn = e.turnIndex; w({ ev: "turn_start" }); });
  pi.on("model_select", async (e: any) => w({ ev: "model_select", from: e.previousModel?.id, to: e.model?.id, source: e.source }));
  pi.on("before_provider_request", (e: any, ctx: any) => {
    req++;
    w({ ev: "request", n: req, payloadModel: e.payload?.model, ctxModel: ctx.model?.id, reasoning: e.payload?.reasoning ?? e.payload?.thinking ?? null });
    // Probe-only: cap output tokens so a low-credit key is not refused (max_tokens is not part of the cached prefix).
    const cap = Number(process.env.PROBE_MAX_TOKENS ?? 1024);
    const p = { ...e.payload };
    for (const k of ["max_tokens", "max_completion_tokens", "max_output_tokens"]) if (k in p) p[k] = Math.min(p[k], cap);
    return p;
  });
  pi.on("message_end", async (e: any) => {
    const m = e.message;
    if (m?.role === "assistant") w({ ev: "assistant", provider: m.provider, model: m.model, usage: m.usage, stop: m.stopReason });
  });
  pi.on("tool_call", async (_e, ctx) => { if (trigger === "tool_call") await doSwitch(ctx, "tool_call"); });
  pi.on("turn_end", async (e: any, ctx) => { if (trigger === "turn_end" && e.toolResults?.length) await doSwitch(ctx, "turn_end"); });
}
