// Switch-cost probe: at each turn_end, estimate the input-side cost of the NEXT call if we stay vs switch,
// then log the actual usage of that call so the estimate can be checked.
// Env: PROBE_MODE=stay|switch  PROBE_TO=provider/id  PROBE_SWITCH_TURN=1  PROBE_TTL_S=300  PROBE_LOG
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";

const PER_M = 1e6;
const writePrice = (c: any) => (c?.cacheWrite > 0 ? c.cacheWrite : c?.input ?? 0);

export default function (pi: ExtensionAPI) {
  const log = process.env.PROBE_LOG ?? "/out/cost.jsonl";
  const mode = process.env.PROBE_MODE ?? "stay";
  const [toProv, ...rest] = (process.env.PROBE_TO ?? "").split("/");
  const toId = rest.join("/");
  const switchTurn = Number(process.env.PROBE_SWITCH_TURN ?? 1);
  const ttlMs = Number(process.env.PROBE_TTL_S ?? 300) * 1000;
  let turn = -1, lastCallEnd = 0, last: any = null, pendingEstimate: any = null;
  const w = (o: object) => appendFileSync(log, JSON.stringify({ ts: Date.now(), turn, mode, ...o }) + "\n");

  pi.on("turn_start", async (e: any) => { turn = e.turnIndex; });

  pi.on("before_provider_request", (e: any) => {
    const p = { ...e.payload };
    for (const k of ["max_tokens", "max_completion_tokens", "max_output_tokens"]) if (k in p) p[k] = Math.min(p[k], 1024);
    return p;
  });

  pi.on("message_end", async (e: any, ctx: any) => {
    const m = e.message;
    if (m?.role !== "assistant") return;
    const u = m.usage;
    const actualInputCost = u.cost.input + u.cost.cacheRead + u.cost.cacheWrite;
    w({ ev: "call", model: m.model, input: u.input, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite, output: u.output,
        actualInputCost, estimate: pendingEstimate, error: m.errorMessage?.slice(0, 120) });
    pendingEstimate = null;
    last = { model: ctx.model, usage: u, ts: Date.now() };
    lastCallEnd = Date.now();
  });

  pi.on("turn_end", async (e: any, ctx: any) => {
    if (!last || !e.toolResults?.length) return;
    const cur = ctx.model, to = ctx.modelRegistry.find(toProv, toId);
    const u = last.usage;
    // Prefix the next call will resend = everything the provider saw last time + its reply + new tool results.
    const prevPrompt = u.input + u.cacheRead + u.cacheWrite;
    const toolChars = JSON.stringify(e.toolResults).length;
    const newTok = u.output + Math.ceil(toolChars / 4);
    const prefix = prevPrompt + newTok;
    const gapMs = Date.now() - lastCallEnd;
    const warm = gapMs < ttlMs;
    // Stay: cached part read at cacheRead price, new part written at cacheWrite; if cold, everything is written.
    const stay = warm
      ? (prevPrompt * cur.cost.cacheRead + newTok * writePrice(cur.cost)) / PER_M
      : (prefix * writePrice(cur.cost)) / PER_M;
    // Switch: the other model's cache is assumed cold, so the whole prefix is written (or billed as plain input).
    const sw = to ? (prefix * writePrice(to.cost)) / PER_M : null;
    pendingEstimate = { from: cur.id, to: to?.id, prefixTok: prefix, newTok, gapMs, warm, stay, switch: sw,
      ratio: sw && stay ? +(sw / stay).toFixed(2) : null,
      prices: { cur: cur.cost, to: to?.cost } };
    const doSwitch = mode === "switch" && e.turnIndex === switchTurn && to;
    w({ ev: "decision", ...pendingEstimate, action: doSwitch ? "switch" : "stay" });
    if (doSwitch) await pi.setModel(to);
  });
}
