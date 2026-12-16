#!/bin/sh
# Builds small throwaway repositories under `mktemp -d` and writes their graph-log output to
# test/fixtures/*.log. Dates, names and contents are fixed, so hashes are reproducible.
# Touches nothing outside the temp folder and test/fixtures.
# Usage: sh scripts/make-fixtures.sh
#        KEEP_DIR=$(mktemp -d) sh scripts/make-fixtures.sh   # also keep the repos (demo / manual check)
set -eu
OUT="$(cd "$(dirname "$0")/.." && pwd)/test/fixtures"
mkdir -p "$OUT"
if [ -n "${KEEP_DIR:-}" ]; then
  TMP=$KEEP_DIR
else
  TMP=$(mktemp -d)
  trap 'rm -rf "$TMP"' EXIT
fi
FMT='%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s%x1e'
T=1700000000

export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null LANG=C LC_ALL=C

who() {
  export GIT_AUTHOR_NAME="$1" GIT_AUTHOR_EMAIL="$1@shop-web.test" GIT_COMMITTER_NAME="$1" GIT_COMMITTER_EMAIL="$1@shop-web.test"
  T=$((T + 3600))
  export GIT_AUTHOR_DATE="@$T +0900" GIT_COMMITTER_DATE="@$T +0900"
}
c() { # c <author> <message> [file]
  who "$1"
  f=${3:-file.txt}
  echo "$2" >> "$f"
  git add -- "$f"
  git commit -q -m "$2"
}
m() { # m <author> <message> <merge args...>
  who "$1"
  msg=$2
  shift 2
  git merge -q --no-ff -m "$msg" "$@" > /dev/null
}
dump() { git log --exclude=refs/stash --all --topo-order --decorate=full --no-color --format="$FMT" > "$OUT/$1.log"; }
new() { cd "$TMP" && git init -q -b main "$1" && cd "$TMP/$1"; }

# 1. shop-web — a small shop history: feature branches, merges, tag, remote refs
new shop-web
c alex 'init' README.md
c alex 'release 1.4.0' CHANGELOG.md
git tag v1.4.0
git switch -q -c feature/search
c mina 'feat: 검색어 자동 완성' search.tsx
git switch -q main
c jun 'chore: 의존성 업데이트' package.json
m alex "Merge branch 'feature/search'" feature/search
c alex 'feat: 상품 목록 무한 스크롤' list.tsx
git switch -q -c fix/cart-back
c jun 'fix: 뒤로 가기 시 장바구니 비는 문제' cart.tsx
git switch -q main
c mina 'feat: 장바구니 수량 변경' cart2.tsx
m alex "Merge branch 'fix/cart-back'" fix/cart-back
c jun 'refactor: 결제 모듈 분리' pay.ts
c alex 'fix: 주문 금액 반올림' order.ts
git switch -q -c feature/coupon
c mina 'feat: 쿠폰 중복 적용 막기' coupon.ts
git switch -q main
c alex 'chore: 배포 설정 정리' deploy.yml
git update-ref refs/remotes/origin/main HEAD
m alex "Merge branch 'feature/coupon'" feature/coupon
git update-ref refs/remotes/origin/feature/coupon feature/coupon
git switch -q -c feature/refund
c mina 'feat: 환불 요청 API 초안' refund.ts
git switch -q main
dump shop-web

# 2. octopus — one merge with four parents
new octopus
c alex 'base'
for b in a b c; do
  git switch -q -c "topic/$b" main
  c mina "topic $b" "$b.txt"
done
git switch -q main
c alex 'main moves'
m alex 'Merge topics a, b, c' topic/a topic/b topic/c
dump octopus

# 3. orphans — unrelated roots: one merged in, one left alone
new orphans
c alex 'app root'
c alex 'app work'
git switch -q --orphan docs
git rm -rqf . > /dev/null 2>&1 || true
c mina 'docs root' docs.md
c mina 'docs work' docs.md
git switch -q --orphan gh-pages
git rm -rqf . > /dev/null 2>&1 || true
c jun 'pages root' index.html
git switch -q main
m alex 'Merge docs (unrelated)' --allow-unrelated-histories docs
c alex 'after merge'
dump orphans

# 4. fanout — the same parent used by many children, merged back in mixed order, one left open
new fanout
c alex 'base'
for b in a b c d; do
  git switch -q -c "f/$b" main
  c mina "work $b" "$b.txt"
done
git switch -q main
m alex 'Merge f/c' f/c
m alex 'Merge f/a' f/a
c alex 'main after'
m alex 'Merge f/d' f/d
dump fanout

echo "wrote $(ls "$OUT"/*.log | wc -l | tr -d ' ') fixtures to $OUT"
