#!/bin/zsh
# M4b visual check of the built app (npm run build first): 다시 정리 · rebase badge · 설정 › 저장소 ·
# PR (fake gh only — ⛔ never the real one).
#   scripts/smoke-m4b.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight}
mkdir -p "$OUT"
R=$(zsh "$HERE/m4b-repo.sh")
G=$(mktemp -d)
cp "$HERE/fake-gh/sample-prs.json" "$G/prs.json"
FAKE_GH_DIR=$G TAIL_GH=$HERE/fake-gh/gh PATH="$HERE/fake-gh:$PATH" \
TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_M4B=1 \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 240); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
cp "$G/calls.log" "$OUT/fake-gh-calls.txt" 2>/dev/null || true
rm -rf "$(dirname "$R")" "$G"
cat "$OUT/console.txt"
