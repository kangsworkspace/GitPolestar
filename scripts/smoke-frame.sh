#!/bin/zsh
# 창 틀 visual check of the built app (npm run build first): 탭 막대 · 새 탭 화면 · 열기 실패 띠 (결정 2026-12-15) ·
# 상태 막대 · 단축키 · 첫 저장소 · 확대 · 많은 탭 — 1440 · 1100 · 900, 밤 · 낮.
# ⛔ Fake gh only. Every repository and folder lives under mktemp -d; the profile is a throwaway (smoke.ts).
#   scripts/smoke-frame.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight,v3-03-marshmallow}
mkdir -p "$OUT"
R=$(zsh "$HERE/smoke-repo.sh")
T=$(mktemp -d)
EXTRA=""
for n in coupon-lab mail-kit design-tokens admin-console billing-api notify-worker; do
  git init -q -b main "$T/$n"; echo "$n" > "$T/$n/README.md"
  git -C "$T/$n" add . ; git -C "$T/$n" -c user.name=mina -c user.email=mina@shop-web.test commit -q -m "chore: start $n"
  EXTRA="$EXTRA:$T/$n"
done
mkdir -p "$T/GitPolestar"; echo '{}' > "$T/GitPolestar/package.json"
G=$(mktemp -d)
cp "$HERE/fake-gh/sample-prs.json" "$G/prs.json"
FAKE_GH_DIR=$G TAIL_GH=$HERE/fake-gh/gh PATH="$HERE/fake-gh:$PATH" \
TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_REPO=$R TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_FRAME=1 \
TAIL_SMOKE_EXTRA=${EXTRA#:} TAIL_SMOKE_PLAIN=$T/GitPolestar TAIL_SMOKE_SELECT="feat: block using a coupon twice" \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 300); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
test -d "$T/GitPolestar/.git" && echo "!! plain folder got a .git" || echo "plain folder untouched"
rm -rf "$(dirname "$R")" "$T" "$G"
cat "$OUT/console.txt"
