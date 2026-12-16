#!/bin/zsh
# 계정 visual check of the built app (npm run build first): first-run 시작 화면 → gh 설치 → GitHub 로그인
# (code) → 프로필 → 첫 저장소 → 복제 → 설정 › 계정 → commit panel name · email → PR 「GitHub 로그인」 →
# push auth band (HTTPS · SSH) → ⌘K.
# ⛔ Fake gh · fake brew only. git config --global goes to a temp file. Clone source = a local bare
# repository; the push refusal = a local hook. Nothing leaves the machine.
#   scripts/smoke-account.sh <outdir> [themes]
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$1; THEMES=${2:-v3-01-midnight,v3-03-marshmallow}
mkdir -p "$OUT"
T=$(mktemp -d)
export GIT_CONFIG_NOSYSTEM=1
ID=(-c user.name=mina -c user.email=mina@shop-web.test)
# The 「GitHub」 repository: shop-web with a few commits, as a bare repo gh repo list points at.
git init -q -b main "$T/src"
for i in 1 2 3; do echo "export const pay = $i" > "$T/src/pay.ts"; git -C "$T/src" add pay.ts; git -C "$T/src" $ID commit -q -m "feat: payment $i"; done
git -C "$T/src" switch -q -c feature/refund; echo "refund" > "$T/src/refund.ts"; git -C "$T/src" add refund.ts; git -C "$T/src" $ID commit -q -m "feat: refund"; git -C "$T/src" switch -q main
git clone -q --bare "$T/src" "$T/gh/shop-web.git"
# Push refused like GitHub refusing credentials (pre-receive hook).
git init -q --bare "$T/deny.git"
printf '#!/bin/sh\necho "remote: Invalid username or token. Password authentication is not supported for Git operations." >&2\necho "fatal: Authentication failed for '"'"'https://github.com/mina/shop-web.git/'"'"'" >&2\nexit 1\n' > "$T/deny.git/hooks/pre-receive"
chmod +x "$T/deny.git/hooks/pre-receive"
mkdir -p "$T/fake-gh" "$T/bin" "$T/clones"
cat > "$T/fake-gh/repos.json" <<JSON
[{"nameWithOwner":"mina/shop-web","description":"Shop web","isPrivate":true,"url":"file://$T/gh/shop-web","updatedAt":"2026-12-13T09:00:00Z"},
 {"nameWithOwner":"mina/dotfiles","description":"","isPrivate":false,"url":"file://$T/gh/dotfiles","updatedAt":"2026-11-02T09:00:00Z"},
 {"nameWithOwner":"mina/coupon-lab","description":"Coupon experiments","isPrivate":false,"url":"file://$T/gh/coupon-lab","updatedAt":"2026-10-20T09:00:00Z"}]
JSON
touch "$T/gitconfig"
FAKE_GH_DIR=$T/fake-gh TAIL_GH=$T/bin/gh TAIL_BREW=$HERE/fake-brew/brew FAKE_BREW_GH=$T/bin/gh \
GIT_CONFIG_GLOBAL=$T/gitconfig TAIL_PICK_DIR=$T/clones TAIL_SMOKE_DENY=$T/deny.git \
TAIL_SMOKE_OUT=$OUT TAIL_SMOKE_THEMES=$THEMES TAIL_SMOKE_WELCOME=1 TAIL_SMOKE_ACCOUNT=1 \
  "$HERE/../release/mac-arm64/GitPolestar.app/Contents/MacOS/GitPolestar" > "$OUT/log.txt" 2>&1 &
P=$!; for i in $(seq 300); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true
cp "$T/fake-gh/calls.log" "$OUT/fake-gh-calls.txt" 2>/dev/null || true
cp "$T/gitconfig" "$OUT/gitconfig-after.txt" 2>/dev/null || true
rm -rf "$T"
cat "$OUT/console.txt"; cat "$OUT/account-notes.txt"
