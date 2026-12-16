#!/bin/zsh
# 우클릭 visual check of the built app (npm run build first), in Korean and English — src/main/smokeMenus.ts.
# ⛔ Fake gh only. The repository lives under mktemp -d; the profile is a throwaway (smoke.ts).
#   scripts/smoke-menus.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight,v3-03-marshmallow}
for L in ko en; do
  mkdir -p "$OUT/$L"
  R=$(zsh "$HERE/smoke-repo.sh")
  G=$(mktemp -d)
  cp "$HERE/fake-gh/sample-prs.json" "$G/prs.json"
  FAKE_GH_DIR=$G TAIL_GH=$HERE/fake-gh/gh PATH="$HERE/fake-gh:$PATH" TAIL_LANG=$L \
  TAIL_SMOKE_OUT=$OUT/$L TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_MENUS=1 \
    "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/$L/log.txt" 2>&1 &
  P=$!; for i in $(seq 180); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
  rm -rf "$(dirname "$R")" "$G"
  cat "$OUT/$L/console.txt"
done
