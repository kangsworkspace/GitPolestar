#!/bin/zsh
# M5 visual check of the built app (npm run build first), on the M4c repo: 좁은 툴바 + 「…」 · ⌘K ·
# 끌어 놓기 (흔들림 · 메뉴) · 파일 보기 → 범위 diff · 3분할 편집기 버튼 · push 거절 → 강제 push · 설정 › 일반.
#   scripts/smoke-m5.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight}
mkdir -p "$OUT"
R=$(zsh "$HERE/m4c-repo.sh")
TAIL_GH=none TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_M5=1 \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 240); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
rm -rf "$(dirname "$R")"
cat "$OUT/console.txt"
