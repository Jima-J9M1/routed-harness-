#!/usr/bin/env bash
# Usage: ./run-cost.sh stay|switch   (key read from .env)
set -euo pipefail
cd "$(dirname "$0")"; M=${1:-stay}; mkdir -p out; rm -f out/cost-$M.jsonl
FROM=${FROM:-openrouter/anthropic/claude-haiku-4.5}; TO=${TO:-openrouter/google/gemini-2.5-flash-lite}
DOC=$(node -e 'const w="payment ledger refund retry webhook settlement merchant currency auth token batch reconcile invoice dispute fraud limit".split(" ");let s="";for(let i=0;i<1500;i++)s+=`L${i}: ${w[i%17]} ${w[(i*7)%17]} ${w[(i*3)%17]} ${i*13%997}\n`;process.stdout.write(s)')
NONCE=$(date +%s%N)
PROMPT="Run nonce $NONCE. Reference notes (do not summarise):
$DOC
Task: run the bash command 'echo a' and wait for its result. Then run 'echo b' and wait. Then run 'echo c'. Use exactly one tool call per message. Then reply DONE."
docker build -q -t pi-probe:1.8.0 . >/dev/null
docker run --rm --env-file .env -e PROBE_MODE="$M" -e PROBE_TO="$TO" -e PROBE_LOG=/out/cost-$M.jsonl \
  -v "$PWD/out:/out" -v "$PWD/probe-cost.ts:/probe/probe-cost.ts:ro" pi-probe:1.8.0 \
  pi --no-session -e /probe/probe-cost.ts --model "$FROM" --thinking off --mode json "$PROMPT" > out/events-cost-$M.jsonl
node -e '
const r=require("fs").readFileSync(process.argv[1],"utf8").trim().split("\n").map(JSON.parse);
for(const x of r){ if(x.ev==="decision") console.log(`  DECIDE after turn ${x.turn}: prefix~${x.prefixTok} warm=${x.warm} stay=$${x.stay.toFixed(6)} switch=$${(x.switch??0).toFixed(6)} (x${x.ratio}) -> ${x.action}`);
  if(x.ev==="call") console.log(`  CALL ${x.model.split("/").pop()} in=${x.input} read=${x.cacheRead} write=${x.cacheWrite} out=${x.output} actual=$${x.actualInputCost.toFixed(6)}`+(x.estimate?` est=${x.mode==="switch"&&x.estimate.to&&x.model.includes(x.estimate.to.split("/").pop())?"switch":"stay"}`:"")+(x.error?" ERR "+x.error:""));}' out/cost-$M.jsonl
