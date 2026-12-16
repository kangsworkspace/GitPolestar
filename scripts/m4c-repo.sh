#!/bin/zsh
# Throwaway "shop-web" for the M4c visual check (충돌 미리 알림). Everything under mktemp -d; the origin
# is a local bare repository — nothing leaves this Mac.
#   main: changes the same lines of src/api/order.ts and pay.ts as feature/refund (→ 부딪힐 것 같아요 · 파일 2개)
#   feature/coupon: also touches src/api/pay.ts like feature/refund (sidebar mark)
#   feature/receipt: no overlap. HEAD = feature/refund. origin/HEAD → origin/main.
set -e
ROOT=$(mktemp -d)
D=$ROOT/shop-web; O=$ROOT/origin.git; mkdir -p $D/src/api
git init -q --bare -b main $O
cd $D; git init -q -b main
git config user.name mina; git config user.email mina@example.com
n=0
c(){ n=$((n+1)); export GIT_AUTHOR_DATE="2026-12-1${1}T1${n}:00:00" GIT_COMMITTER_DATE="2026-12-1${1}T1${n}:00:00"; git add -A; git commit -q -m "$2"; }
printf '# shop-web\n' > README.md; c 0 "chore: start"
printf 'export function order(id: string) {\n  const total = 0\n  return { id, total }\n}\n' > src/api/order.ts
printf 'export const pay = (n: number) => n\nexport const fee = 0\n' > src/api/pay.ts; c 0 "feat: order · payment API"
git remote add origin $O; git push -q -u origin main
git remote set-head origin main
git switch -q -c feature/refund
printf 'export function order(id: string) {\n  const total = refundable(id)\n  return { id, total }\n}\nconst refundable = (id: string) => id.length\n' > src/api/order.ts; c 1 "feat: refundable amount"
printf 'export const pay = (n: number, refund = 0) => n - refund\nexport const fee = 0\n' > src/api/pay.ts; c 1 "feat: subtract refunds from payments"
git push -q -u origin feature/refund
git switch -q main
git switch -q -c feature/coupon
printf 'export const pay = (n: number, coupon = 0) => n - coupon\nexport const fee = 0\n' > src/api/pay.ts; c 2 "feat: coupon discount"
git push -q -u origin feature/coupon
git switch -q main
git switch -q -c feature/receipt
printf 'export const receipt = 1\n' > src/api/receipt.ts; c 2 "feat: receipts"
git push -q -u origin feature/receipt
git switch -q main
printf 'export function order(id: string) {\n  const total = sum(id)\n  return { id, total }\n}\nconst sum = (id: string) => id.length * 100\n' > src/api/order.ts
printf 'export const pay = (n: number) => Math.round(n)\nexport const fee = 300\n' > src/api/pay.ts; c 3 "fix: recompute totals · fees"
git push -q origin main
git switch -q feature/refund
echo $D
