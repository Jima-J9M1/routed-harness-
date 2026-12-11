#!/usr/bin/env bash
# Run several configurations on every task of a list, task by task, so each task image is downloaded once.
#   scripts/run_matrix.sh <TASK_LIST> "<CONFIGS>" [ATTEMPTS] [PARALLEL]
#   scripts/run_matrix.sh tasks/tuning.txt "A B D E" 1 2
# PARALLEL tasks run at the same time (each one runs its configs in order). Logs: runs/logs/.
set -euo pipefail
cd "$(dirname "$0")/.."
LIST="${1:?task list}"; CONFIGS="${2:?configs, e.g. \"A B D E\"}"; ATTEMPTS="${3:-1}"; PARALLEL="${4:-2}"
mkdir -p runs/logs tmp
one_task() {
  local task="$1" f="tmp/task-$1.txt"
  echo "$task" > "$f"
  for c in $CONFIGS; do
    KEEP_IMAGE=1 scripts/run.sh "$c" "$f" "$ATTEMPTS" >> "runs/logs/$task.log" 2>&1 || echo "run.sh $c failed for $task" >> "runs/logs/$task.log"
  done
  docker images --format '{{.Repository}} {{.ID}}' | grep -i "$(echo "$task" | tr 'A-Z' 'a-z' | cut -c1-30)" \
    | awk '{print $2}' | xargs -r docker rmi -f >/dev/null 2>&1 || true
  docker image prune -f >/dev/null 2>&1 || true
  docker builder prune -f >/dev/null 2>&1 || true   # unused build cache grows ~5 GB per task
  rm -f "$f"
  echo "$(date -u +%H:%M:%S) done $task"
}
export -f one_task; export CONFIGS ATTEMPTS
grep -vE '^\s*(#|$)' "$LIST" | xargs -P "$PARALLEL" -I{} bash -c 'one_task "$@"' _ {}
