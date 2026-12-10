// Usage: node verdict.mjs probe.jsonl  -> did the first request after switch_called use the new model?
import { readFileSync } from "node:fs";
const rows = readFileSync(process.argv[2], "utf8").trim().split("\n").map(JSON.parse);
const sw = rows.findIndex(r => r.ev === "switch_called");
if (sw < 0) { console.log("NO SWITCH CALLED"); process.exit(2); }
const to = rows[sw].to.split("/").slice(1).join("/");
const nextReq = rows.slice(sw).find(r => r.ev === "request");
const nextAsst = rows.slice(sw).find(r => r.ev === "assistant");
const pass = nextReq && String(nextReq.payloadModel).includes(to);
console.log(JSON.stringify({ trigger: rows[0].trigger, switch: rows[sw], nextRequest: nextReq, nextAssistant: nextAsst && { model: nextAsst.model, usage: nextAsst.usage }, PASS: !!pass }, null, 1));
process.exit(pass ? 0 : 1);
