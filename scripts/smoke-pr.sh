#!/bin/zsh
# PR visual check of the built app (npm run build first): 목록 · 거르기 · 끌어 놓기 · 만들기 · 보기 · 병합.
# ⛔ Fake gh only. The repository, its origin and the answers live under mktemp -d (scripts/pr-repo.mjs).
#   [TAIL_LANG=en] scripts/smoke-pr.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight,v3-03-marshmallow}
mkdir -p "$OUT"
T=$(mktemp -d)
R=$(node "$HERE/pr-repo.mjs" "$T")
FAKE_GH_DIR=$T/gh TAIL_GH=$HERE/fake-gh/gh PATH="$HERE/fake-gh:$PATH" \
TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_PR=1 \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 240); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
cp "$T/gh/calls.log" "$OUT/fake-gh-calls.txt" 2>/dev/null || true
rm -rf "$T"
cat "$OUT/console.txt"
