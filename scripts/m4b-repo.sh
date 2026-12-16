#!/bin/zsh
# Throwaway "shop-web" for the M4b visual check (everything under mktemp -d; the origin is a local
# bare repository — nothing leaves this Mac).
#   main: 2 commits, pushed · feature/refund: 4 commits on top, pushed · feature/coupon · feature/receipt: 1 commit each, pushed
#   Moving 「refactor: split out the math」 before 「fix: reason is required」 in 다시 정리 stops on a conflict.
set -e
ROOT=$(mktemp -d)
D=$ROOT/shop-web; O=$ROOT/origin.git; mkdir -p $D/src/api
git init -q --bare -b main $O
cd $D; git init -q -b main
git config user.name mina; git config user.email mina@example.com
n=0
c(){ n=$((n+1)); export GIT_AUTHOR_DATE="2026-12-0${1}T1${n}:00:00" GIT_COMMITTER_DATE="2026-12-0${1}T1${n}:00:00"; git add -A; git commit -q -m "$2"; }
printf '# shop-web\n' > README.md; c 1 "chore: start"
printf 'export const order = 1\n' > src/api/order.ts; c 1 "feat: order API"
git remote add origin $O; git push -q -u origin main
git switch -q -c feature/coupon
printf 'export const coupon = 1\n' > src/api/coupon.ts; c 2 "feat: block duplicate coupons"
git push -q -u origin feature/coupon
git switch -q main; git switch -q -c feature/receipt
printf 'export const receipt = 1\n' > src/api/receipt.ts; c 2 "feat: resend receipts"
git push -q -u origin feature/receipt
git switch -q main; git switch -q -c feature/refund
printf 'export function refund(id: string) {\n  return id\n}\n' > src/api/refund.ts; c 3 "feat: refund API"
printf 'export function refund(id: string, reason: string) {\n  if (!reason) throw new Error("reason")\n  return id\n}\n' > src/api/refund.ts; c 4 "fix: reason is required"
printf 'export const reason = 1\n' > src/api/reason.ts; c 5 "feat: save the reason"
printf 'export function refund(id: string, reason: string) {\n  if (!reason) throw new Error("reason")\n  return calc(id)\n}\nconst calc = (id: string) => id\n' > src/api/refund.ts; c 6 "refactor: split out the math"
git push -q -u origin feature/refund
echo $D
