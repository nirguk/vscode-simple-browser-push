#!/usr/bin/env bash
# True agent demo: a terminal process orchestrates purely by writing
# signal files — no button clicks, no VS Code APIs.
#
# The agent owns the clock: deadlines are computed from script start and
# carried in every signal as endsAt, so poll latency cannot drift the
# choreography. Repushes reuse the same endsAt per panel.
#
#   t+0.0s  open Report 1 (keyed panel; deadline start+15s)
#   t+1.7s  open Report 2 (keyed panel; deadline start+12s)
#   t+3.4s  open Report 3 (keyed panel; deadline start+6s)
#   t+6.4s  repush Report 2 to the front (~5s left on its clock)
#   t+9.4s  repush Report 1 to the front (~5s left on its clock)
#
# Writes are spaced beyond the extension's 1.5s poll interval so no
# signal is coalesced away. Reports are the extension's virtual demo
# pages (demo/report*.html) — they work in any workspace with the
# extension installed; no files need to exist here.
#
# Usage: demo/orchestrate.sh [workspace-dir]   (default: current dir)
set -euo pipefail

WS="${1:-$PWD}"
mkdir -p "$WS/.vscode"
SIGNAL="$WS/.vscode/preview-push.json"
START_MS=$(date +%s%3N)
END1=$((START_MS + 15000))
END2=$((START_MS + 12000))
END3=$((START_MS + 6000))

write_signal() { # path title key mode endsAt
  local ts
  ts=$(date +%s%3N)
  printf '{"path":"%s","title":"%s","panelKey":"%s","openMode":"%s","endsAt":%s,"ts":%s}\n' \
    "$1" "$2" "$3" "$4" "$5" "$ts" > "$SIGNAL.tmp"
  mv "$SIGNAL.tmp" "$SIGNAL"
  echo "[demo $(date +%H:%M:%S)] signal -> $1 (key=$3 mode=$4 endsAt=$5 ts=$ts)"
}

echo "[demo] agent-orchestrated sequence starting in $WS (watch the editor)"
write_signal "demo/report1.html" "Report 1" "demo1" "new" "$END1";     sleep 1.7
write_signal "demo/report2.html" "Report 2" "demo2" "new" "$END2";     sleep 1.7
write_signal "demo/report3.html" "Report 3" "demo3" "new" "$END3"
echo "[demo] all three open; repushing Report 2 in 3s…";                sleep 3
write_signal "demo/report2.html" "Report 2" "demo2" "replace" "$END2"
echo "[demo] repushing Report 1 in 3s…";                               sleep 3
write_signal "demo/report1.html" "Report 1" "demo1" "replace" "$END1"
echo "[demo] sequence complete — orchestrated entirely by signal writes"
