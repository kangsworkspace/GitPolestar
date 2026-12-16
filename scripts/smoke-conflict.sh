#!/bin/zsh
# M4a visual check of the built app (npm run build first) on a throwaway conflicting repository.
#   scripts/smoke-conflict.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight}
mkdir -p "$OUT"
R=$(zsh "$HERE/conflict-repo.sh")
TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_M4A=1 \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 240); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
rm -rf "$(dirname "$R")"
cat "$OUT/console.txt"
