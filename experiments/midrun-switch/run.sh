#!/usr/bin/env bash
# Usage: FROM=provider/model TO=provider/model ./run.sh  (key read from .env) turn_end|tool_call
set -euo pipefail
cd "$(dirname "$0")"; T=${1:-turn_end}; mkdir -p out; rm -f out/probe-$T.jsonl
docker build -q -t pi-probe:1.8.0 . >/dev/null
docker run --rm --env-file .env -e PROBE_TO="$TO" -e PROBE_TRIGGER="$T" -e PROBE_LOG=/out/probe-$T.jsonl \
  -v "$PWD/out:/out" pi-probe:1.8.0 \
  pi --no-session -e /probe/probe.ts --model "$FROM" --thinking off --mode json \
  "Run the bash command 'echo one'. Then run 'echo two'. Then run 'echo three'. Then reply DONE." > out/events-$T.jsonl
node verdict.mjs out/probe-$T.jsonl
