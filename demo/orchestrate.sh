#!/usr/bin/env bash
# True agent demo: a terminal process orchestrates purely by writing
# signal files — no button clicks, no VS Code APIs.
#
#   t+0.0s  open Report 1 (own keyed panel, countdown 9s)
#   t+1.7s  open Report 2 (own keyed panel, countdown 6s)
#   t+3.4s  open Report 3 (own keyed panel, countdown 3s)
#   t+6.4s  repush Report 2 to the front (panelKey-addressed signal)
#   t+9.4s  repush Report 1 to the front
#
# Writes are spaced beyond the extension's 1.5s poll interval so no
# signal is coalesced away. The reports are the extension's virtual
# demo pages (demo/report*.html), so this works in any workspace that
# has the extension installed — no files need to exist here.
#
# Usage: demo/orchestrate.sh [workspace-dir]   (default: current dir)
set -euo pipefail

WS="${1:-$PWD}"
mkdir -p "$WS/.vscode"
SIGNAL="$WS/.vscode/preview-push.json"

write_signal() {
  local path="$1" title="$2" key="$3" mode="$4"
  local ts
  ts=$(date +%s%3N)
  printf '{"path":"%s","title":"%s","panelKey":"%s","openMode":"%s","ts":%s}\n' \
    "$path" "$title" "$key" "$mode" "$ts" > "$SIGNAL.tmp"
  mv "$SIGNAL.tmp" "$SIGNAL"
  echo "[demo $(date +%H:%M:%S)] signal -> $path (key=$key mode=$mode ts=$ts)"
}

echo "[demo] agent-orchestrated sequence starting in $WS (watch the editor)"
write_signal "demo/report1.html" "Report 1" "demo1" "new";   sleep 1.7
write_signal "demo/report2.html" "Report 2" "demo2" "new";   sleep 1.7
write_signal "demo/report3.html" "Report 3" "demo3" "new"
echo "[demo] all three open; repushing Report 2 in 3s…";       sleep 3
write_signal "demo/report2.html" "Report 2" "demo2" "replace"
echo "[demo] repushing Report 1 in 3s…";                      sleep 3
write_signal "demo/report1.html" "Report 1" "demo1" "replace"
echo "[demo] sequence complete — orchestrated entirely by signal writes"
