#!/usr/bin/env bash
# Run one configuration on a list of tasks through Harbor.
#   scripts/run.sh <CONFIG> <TASK_LIST> [ATTEMPTS]
#   scripts/run.sh A tasks/tuning.txt 3
# CONFIG is a file configs/<CONFIG>.env. TASK_LIST has one SWE-rebench task name per line (# for comments).
# Results land in runs/<CONFIG>/<job>/ : Harbor's result.json per trial, Pi's output, and our traces
# (agent/routed/decisions.jsonl and receipt.json).
set -euo pipefail
cd "$(dirname "$0")/.."
CONFIG="${1:?config letter, e.g. A}"; LIST="${2:?task list file}"; ATTEMPTS="${3:-1}"
HARBOR="${HARBOR:-/Users/jima/Documents/revelo/harbor_venv/bin/harbor}"
DATASET="${DATASET:-swe-rebench/swe-rebench-leaderboard}"
MIN_FREE_GB="${MIN_FREE_GB:-4}"   # Docker reuses freed space inside its disk file, so the Mac figure overstates the risk

[ -f .env ] || { echo "missing .env with the provider keys" >&2; exit 1; }
set -a; . ./.env; . "configs/$CONFIG.env"; set +a
# KEY_SLOT=2 uses NVIDIA_API_KEY_2 from .env (a second free key, to run two task lists side by side under rate limits).
if [ "${KEY_SLOT:-1}" = 2 ]; then NVIDIA_API_KEY="${NVIDIA_API_KEY_2:?KEY_SLOT=2 needs NVIDIA_API_KEY_2 in .env}"; export NVIDIA_API_KEY; fi
export NVIDIA_NIM_API_KEY="${NVIDIA_API_KEY:-}"   # LiteLLM's name for the same key (config F)

AGENT_ARGS=(--agent-import-path routed_pi:RoutedPi)
[ -n "${AGENT:-}" ] && AGENT_ARGS=(--agent "$AGENT")
export PYTHONPATH="$PWD/scripts/harbor${PYTHONPATH:+:$PYTHONPATH}"

free_gb() { df -g . | awk 'NR==2 {print $4}'; }
OUT="${JOBS_ROOT:-runs}/$CONFIG"
mkdir -p "$OUT"
grep -vE '^\s*(#|$)' "$LIST" | while read -r TASK; do
  if [ "$(free_gb)" -lt "$MIN_FREE_GB" ]; then
    echo "STOP: less than ${MIN_FREE_GB} GB free on disk" >&2; exit 2
  fi
  JOB="${CONFIG}__${TASK}__$(date -u +%Y%m%dT%H%M%SZ)"
  echo "== $JOB (attempts: $ATTEMPTS, model: $MODEL)"
  "$HARBOR" run -d "$DATASET" -i "swe-rebench/$TASK" "${AGENT_ARGS[@]}" -m "$MODEL" \
    --n-attempts "$ATTEMPTS" --n-concurrent 1 --jobs-dir "$OUT" --job-name "$JOB" \
    --agent-setup-timeout-multiplier 3 --delete --yes </dev/null || echo "harbor exited with $? for $TASK" >&2
  # One task image is ~4-5 GB: remove it before the next task (KEEP_IMAGE=1 keeps it for the next config).
  [ -n "${KEEP_IMAGE:-}" ] && continue
  docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' | grep -i "$(echo "$TASK" | tr 'A-Z' 'a-z' | cut -c1-30)" \
    | awk '{print $2}' | xargs -r docker rmi -f >/dev/null 2>&1 || true
  docker image prune -f >/dev/null 2>&1 || true
done
