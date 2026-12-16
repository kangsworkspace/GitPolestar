#!/bin/zsh
# Visual check of the built app (npm run build first). Writes only into a mktemp repository.
#   scripts/smoke.sh <outdir> [themes] [states=1] [m3=1]
# e.g. scripts/smoke.sh /tmp/shots v3-01-midnight,v3-02-paper 1
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight}; STATES=${3:-}; M3=${4:-}
mkdir -p "$OUT"
R=$(zsh "$HERE/smoke-repo.sh")
TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_SELECT="feat: block using a coupon twice" TAIL_SMOKE_STATES=$STATES TAIL_SMOKE_M3=$M3 \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 240); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
rm -rf "$(dirname "$R")"
cat "$OUT/metrics.json"; echo; cat "$OUT/console.txt"
