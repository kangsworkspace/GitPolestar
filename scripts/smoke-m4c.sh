#!/bin/zsh
# M4c visual check of the built app (npm run build first): 충돌 미리 알림 band · 파일 보기 · marks on
# labels and the sidebar · 미리 풀기 → confirm → 충돌 (crash) · 설정 › 움직임 · motion cues · 움직임 줄이기.
#   scripts/smoke-m4c.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight}
mkdir -p "$OUT"
R=$(zsh "$HERE/m4c-repo.sh")
TAIL_GH=none TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_M4C=1 \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 240); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
rm -rf "$(dirname "$R")"
cat "$OUT/console.txt"
