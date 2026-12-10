// Free (local) probe: what does Pi change in the outgoing request when
//  - mode=effort : the thinking level changes mid-run (pi.setThinkingLevel)
//  - mode=compact: Pi compacts mid-run (threshold set low in settings.json)
// A provider prompt cache only hits on an identical PREFIX (tools + system + messages in order),
// so we compare each request with the previous one, field by field.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";

const h = (x: unknown) => createHash("sha1").update(JSON.stringify(x ?? null)).digest("hex").slice(0, 8);

export default function (pi: ExtensionAPI) {
  const log = process.env.PROBE_LOG ?? "/out/free.jsonl";
  const mode = process.env.PROBE_MODE ?? "effort";
  let turn = -1, n = 0, prev: any = null, changed = false;
  const w = (o: object) => appendFileSync(log, JSON.stringify({ ts: Date.now(), turn, mode, ...o }) + "\n");

  pi.on("turn_start", async (e: any) => { turn = e.turnIndex; });
  for (const ev of ["session_before_compact", "session_compact"]) pi.on(ev as any, async () => w({ ev }));

  pi.on("before_provider_request", (e: any) => {
    const p = e.payload ?? {};
    const msgs: any[] = p.messages ?? [];
    const { messages, tools, ...params } = p;
    const cur = { tools: h(tools), msgHashes: msgs.map(h), params };
    let samePrefixMsgs = null, prevMsgs = null;
    if (prev) {
      prevMsgs = prev.msgHashes.length;
      let k = 0;
      while (k < prevMsgs && k < cur.msgHashes.length && prev.msgHashes[k] === cur.msgHashes[k]) k++;
      samePrefixMsgs = k;
    }
    n++;
    w({ ev: "request", n, msgs: msgs.length, roles: msgs.map((m) => m.role).join(","),
        toolsSame: prev ? prev.tools === cur.tools : null,
        systemSame: prev ? prev.msgHashes[0] === cur.msgHashes[0] : null,
        samePrefixMsgs, prevMsgs,
        // whole previous request is a prefix of this one => a prefix cache can hit all of it
        fullPrefixKept: prev ? samePrefixMsgs === prevMsgs && prev.tools === cur.tools : null,
        effortParams: Object.fromEntries(Object.entries(params).filter(([k]) => /reason|think|effort/i.test(k))),
        chars: JSON.stringify(p).length });
    prev = cur;
  });

  pi.on("message_end", async (e: any) => {
    const m = e.message;
    if (m?.role === "assistant") w({ ev: "assistant", usage: { in: m.usage?.input, cacheRead: m.usage?.cacheRead, out: m.usage?.output },
      ms: m.durationMs, stop: m.stopReason, err: m.errorMessage?.slice(0, 160) });
  });

  pi.on("turn_end", async (e: any) => {
    if (mode === "effort" && !changed && e.toolResults?.length) {
      changed = true;
      w({ ev: "set_thinking", from: pi.getThinkingLevel(), to: "high" });
      pi.setThinkingLevel("high");
    }
  });
}
