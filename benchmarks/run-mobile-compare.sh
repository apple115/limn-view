#!/usr/bin/env bash
# Compare the mobile read view before/after a ref with the same fixture file.
#
# Usage:
#   bash benchmarks/run-mobile-compare.sh [before-ref] [after-ref] [result-json]
#
# Defaults:
#   before-ref  = 97f60e7^   (commit before the virtualization change)
#   after-ref   = HEAD
#   result-json = /tmp/limn-view-benchmark-result.json
#
# Requirements: bun, ego-browser, git, curl, python3, and repo node_modules.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BEFORE_REF="${1:-97f60e7^}"
AFTER_REF="${2:-HEAD}"
RESULT_JSON="${3:-/tmp/limn-view-benchmark-result.json}"
case "$RESULT_JSON" in
  /*) ;;
  *) RESULT_JSON="$PWD/$RESULT_JSON" ;;
esac
BEFORE_PORT="${BEFORE_PORT:-4181}"
AFTER_PORT="${AFTER_PORT:-4182}"
CONFIG_PATH="/tmp/limn-view-benchmark-config.json"

for cmd in bun ego-browser git curl python3; do
  command -v "$cmd" >/dev/null 2>&1 || {
    echo "missing required command: $cmd" >&2
    exit 1
  }
done

BUN_BIN="$(command -v bun)"
cd "$ROOT"

BEFORE_SHA="$(git rev-parse --short "$BEFORE_REF")"
AFTER_SHA="$(git rev-parse --short "$AFTER_REF")"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/limn-view-bench.XXXXXX")"
PIDS=()
cleanup() {
  for pid in "${PIDS[@]:-}"; do
    if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; fi
  done
  rm -f "$CONFIG_PATH"
  rm -rf "$TMP"
}
trap cleanup EXIT

echo "[compare] before=$BEFORE_REF ($BEFORE_SHA), after=$AFTER_REF ($AFTER_SHA)"

mkdir -p "$TMP/before" "$TMP/after" "$TMP/workspace/bench/src"
git archive "$BEFORE_REF" | tar -x -C "$TMP/before"
git archive "$AFTER_REF" | tar -x -C "$TMP/after"
ln -s "$ROOT/node_modules" "$TMP/before/node_modules"
ln -s "$ROOT/node_modules" "$TMP/after/node_modules"

# Deterministic fixture: the old 2576-line public/app.js and a 65-line file.
git show "$BEFORE_REF:public/app.js" > "$TMP/workspace/bench/src/large-file.js"
git show "$BEFORE_REF:src/exec.ts" > "$TMP/workspace/bench/src/small-file.ts"
git -C "$TMP/workspace/bench" init -q
git -C "$TMP/workspace/bench" config user.name "limn-view benchmark"
git -C "$TMP/workspace/bench" config user.email "benchmark@example.invalid"
git -C "$TMP/workspace/bench" add . >/dev/null
git -C "$TMP/workspace/bench" commit -qm "benchmark fixture"
echo "[compare] fixture: $(wc -l < "$TMP/workspace/bench/src/large-file.js") lines large, $(wc -l < "$TMP/workspace/bench/src/small-file.ts") lines small"

port_busy() {
  python3 - "$1" <<'PY'
import socket, sys
s = socket.socket()
try:
    s.bind(("127.0.0.1", int(sys.argv[1])))
except OSError:
    sys.exit(0)
finally:
    s.close()
sys.exit(1)
PY
}
for port in "$BEFORE_PORT" "$AFTER_PORT"; do
  if port_busy "$port"; then
    echo "port $port is already in use; set BEFORE_PORT / AFTER_PORT" >&2
    exit 1
  fi
done

(cd "$TMP/before" && exec "$BUN_BIN" run server.ts --workspace "$TMP/workspace" --port "$BEFORE_PORT" >"$TMP/before.log" 2>&1) &
PIDS+=("$!")
(cd "$TMP/after" && exec "$BUN_BIN" run server.ts --workspace "$TMP/workspace" --port "$AFTER_PORT" >"$TMP/after.log" 2>&1) &
PIDS+=("$!")

wait_health() {
  local port="$1" log="$2"
  for _ in $(seq 1 80); do
    if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then
      return 0
    fi
    sleep 0.15
  done
  echo "server on $port did not become ready; log:" >&2
  cat "$log" >&2 || true
  return 1
}
wait_health "$BEFORE_PORT" "$TMP/before.log"
wait_health "$AFTER_PORT" "$TMP/after.log"
echo "[compare] before server :$BEFORE_PORT, after server :$AFTER_PORT"

BEFORE_REF="$BEFORE_SHA" AFTER_REF="$AFTER_SHA" \
BEFORE_PORT="$BEFORE_PORT" AFTER_PORT="$AFTER_PORT" \
RESULT_JSON="$RESULT_JSON" python3 - <<'PY'
import json, os
before_port = os.environ["BEFORE_PORT"]
after_port = os.environ["AFTER_PORT"]
big = "?repo=bench&path=src%2Flarge-file.js&line=776&q=openFile"
small = "?repo=bench&path=src%2Fsmall-file.ts&q=execFile"
config = {
    "targets": [
        {
            "name": "before",
            "ref": os.environ["BEFORE_REF"],
            "bigUrl": f"http://127.0.0.1:{before_port}/{big}",
            "smallUrl": f"http://127.0.0.1:{before_port}/{small}",
        },
        {
            "name": "after",
            "ref": os.environ["AFTER_REF"],
            "bigUrl": f"http://127.0.0.1:{after_port}/{big}",
            "smallUrl": f"http://127.0.0.1:{after_port}/{small}",
        },
    ],
    "outputPath": os.environ["RESULT_JSON"],
    "settleMs": 900,
    "scrollMs": 2200,
    "scrollRangePx": 25000,
}
with open("/tmp/limn-view-benchmark-config.json", "w") as f:
    json.dump(config, f, indent=2)
PY

if [ "$(uname -s)" = "Darwin" ] && command -v osascript >/dev/null 2>&1; then
  # Keep the Ego window foregrounded; background tabs throttle rAF/compositor cadence.
  osascript -e 'tell application "ego lite" to activate' >/dev/null 2>&1 || true
fi

ego-browser nodejs < "$ROOT/benchmarks/mobile.mjs"

if [ ! -s "$RESULT_JSON" ]; then
  echo "benchmark did not produce $RESULT_JSON" >&2
  exit 1
fi

python3 - "$RESULT_JSON" <<'PY'
import json, sys
path = sys.argv[1]
data = json.load(open(path))
runs = data["runs"]
by = {}
for r in runs:
    by[(r["target"], r["scenario"])] = r

def line(r):
    p, s, m, d = r["page"], r["scroll"], r["mainThreadDuringScroll"], r["page"]["dom"]
    out = (
        f"LCP={p['lcp']['start'] if p['lcp'] else '-':>5}ms "
        f"longTasks={p['longTasks']['totalMs']:>5}ms "
        f"elements={d['elements']:>6} rows={d['codeRows']:>4} sticky={d['stickyGutters']:>4} "
        f"scrollTask={m.get('TaskDuration', 0):>6}ms scrollP95={s['p95Ms']:>5}ms "
        f"scrollFPS={s['fps']:>5}"
    )
    if "touch" in r:
        t = r["touch"]["touchScroll"]
        tm = r["touch"]["mainThreadDuringTouch"]
        out += (
            f" | touchTask={tm.get('TaskDuration', 0):>6}ms "
            f"touchP95={t['p95Ms']:>5}ms touchFPS={t['fps']:>5} touch>33ms={t['over33ms']}"
        )
    return out

names = []
for r in runs:
    if r["scenario"] not in names:
        names.append(r["scenario"])
print("\n=== summary ===")
for name in names:
    print(f"\n{name}")
    for target in ("before", "after"):
        r = by.get((target, name))
        if r:
            print(f"  {target:6} {line(r)}")

print("\n=== compact table (markdown) ===")
print("| scenario | target | LCP ms | long tasks ms | elements | sticky | scroll task ms | scroll p95 ms | touch task ms | touch p95 ms | touch >33ms |")
print("|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
for name in names:
    for target in ("before", "after"):
        r = by.get((target, name))
        if not r:
            continue
        p, s, m = r["page"], r["scroll"], r["mainThreadDuringScroll"]
        lcp = p["lcp"]["start"] if p["lcp"] else "-"
        d = p["dom"]
        if "touch" in r:
            t = r["touch"]["touchScroll"]
            tm = r["touch"]["mainThreadDuringTouch"]
            touch_task, touch_p95, touch_over = tm.get("TaskDuration", 0), t["p95Ms"], t["over33ms"]
        else:
            touch_task = touch_p95 = touch_over = "-"
        print(f"| {name} | {target} | {lcp} | {p['longTasks']['totalMs']} | {d['elements']} | {d['stickyGutters']} | {m.get('TaskDuration', 0)} | {s['p95Ms']} | {touch_task} | {touch_p95} | {touch_over} |")
PY
