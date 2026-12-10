#!/usr/bin/env bash
# Usage: ./run-free.sh effort|compact     (needs: ollama serving qwen3:4b on the host; no API key)
set -euo pipefail
cd "$(dirname "$0")"; M=${1:-effort}; mkdir -p out; rm -f out/free-$M.jsonl
SETTINGS=settings-nocompact.json; [ "$M" = compact ] && SETTINGS=settings.json
FILL=""; [ "$M" = compact ] && FILL="Notes: $(node -e 'let s="";for(let i=0;i<120;i++)s+=`n${i} ledger retry ${i*7%97}; `;process.stdout.write(s)')"
PROMPT="$FILL
Run the bash command 'echo a' and wait. Then run 'echo b' and wait. Then run 'echo c'. One tool call per message. Then reply DONE."
docker run --rm -e PROBE_MODE="$M" -e PROBE_LOG=/out/free-$M.jsonl -v "$PWD/out:/out" \
  -v "$PWD/agent/models.json:/root/.pi/agent/models.json:ro" -v "$PWD/agent/$SETTINGS:/root/.pi/agent/settings.json:ro" \
  -v "$PWD/probe-free.ts:/probe/probe-free.ts:ro" pi-probe:1.8.0 \
  pi --no-session -e /probe/probe-free.ts --model ollama/qwen3:4b --thinking low --mode json "$PROMPT" > out/events-free-$M.jsonl || true
node -e 'for (const l of require("fs").readFileSync(process.argv[1],"utf8").trim().split("\n")) { const x=JSON.parse(l); delete x.ts; delete x.mode; console.log(" ", JSON.stringify(x)); }' out/free-$M.jsonl
