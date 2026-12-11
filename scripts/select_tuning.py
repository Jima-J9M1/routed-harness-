"""Re-create tasks/tuning.txt: download SWE-rebench leaderboard metadata and pick 20 tasks by fixed rules.

    python3 scripts/select_tuning.py > /tmp/tuning.txt   # then diff against tasks/tuning.txt

Rules (decided before any tuning run, 2026-12-11): monthly windows 2025_09..2026_01, older than the held-out
window; no repository of a held-out task; patch of 10-60 lines in 1-2 files; 1-20 FAIL_TO_PASS tests;
shuffle with seed 20261211, then one task per repository until 20.
Source: Hugging Face datasets-server, dataset nebius/SWE-rebench-leaderboard (the same 860 tasks as Harbor's).
"""
import json
import random
import sys
import time
import urllib.parse
import urllib.request

BASE = "https://datasets-server.huggingface.co/rows"
WINDOWS = ["2025_09", "2025_10", "2025_11", "2025_12", "2026_01"]
HELD_REPOS = {"nesquena/hermes-webui", "pyinfra-dev/pyinfra", "copier-org/copier", "olofk/fusesoc", "sigma67/ytmusicapi"}
SEED, N = 20261211, 20


def rows(split):
    off = 0
    while True:
        q = urllib.parse.urlencode({"dataset": "nebius/SWE-rebench-leaderboard", "config": "default",
                                    "split": split, "offset": off, "length": 100})
        for attempt in range(4):
            try:
                page = json.load(urllib.request.urlopen(f"{BASE}?{q}", timeout=60))["rows"]
                break
            except Exception:
                time.sleep(3 * (attempt + 1))
        else:
            raise SystemExit(f"could not read split {split}")
        for r in page:
            yield split, r["row"]
        off += len(page)
        if len(page) < 100:
            return


def main():
    pool = []
    for split in WINDOWS:
        for sp, x in rows(split):
            f2p = x.get("FAIL_TO_PASS")
            f2p = json.loads(f2p) if isinstance(f2p, str) else (f2p or [])
            lines, files = x["patch"].count("\n"), x["patch"].count("diff --git")
            if x["repo"] in HELD_REPOS or not (10 <= lines <= 60) or files > 2 or not (1 <= len(f2p) <= 20):
                continue
            pool.append({"split": sp, "id": x["instance_id"], "repo": x["repo"], "interface": bool(x.get("interface"))})
    pool.sort(key=lambda r: (r["split"], r["id"]))
    random.Random(SEED).shuffle(pool)
    pick, seen = [], set()
    for r in pool:
        if r["repo"] not in seen:
            seen.add(r["repo"])
            pick.append(r)
        if len(pick) == N:
            break
    pick.sort(key=lambda r: (r["split"], r["id"]))
    print(f"# {len(pool)} eligible, {len(pick)} picked", file=sys.stderr)
    for r in pick:  # Harbor names tasks that carry an interface section with an "_interface" suffix
        print(r["id"] + ("_interface" if r["interface"] else ""))


if __name__ == "__main__":
    main()
