#!/bin/zsh
# Throwaway sample repository "shop-web" (+ bare origin, + a second clone that pushed ahead) for scripts/smoke.sh.
# Everything lives under mktemp -d. The merge commit is made with commit-tree (no merge into a real branch anywhere).
set -e
ROOT=$(mktemp -d)
D=$ROOT/shop-web; B=$ROOT/origin.git; mkdir -p $D
git init -q --bare $B
cd $D; git init -q -b main
git config user.name mina; git config user.email mina@example.com
c(){ echo "$1" >> "$2"; git add -A; GIT_AUTHOR_DATE="$3" GIT_COMMITTER_DATE="$3" git commit -qm "$1"; }
c "chore: start the project" README.md "2026-12-01T10:00:00"
c "feat: cart screen" cart.ts "2026-12-02T10:00:00"
git tag v1.3.0
git switch -qc feature/coupon
c "feat: coupon field" coupon.ts "2026-12-03T10:00:00"
c "feat: block using a coupon twice" coupon.ts "2026-12-04T10:00:00"
git switch -q main
c "fix: cart back button" cart.ts "2026-12-05T10:00:00"
git switch -qc feature/refund
c "feat: refund request API draft" refund.ts "2026-12-06T10:00:00"
git switch -q main
# merge commit via plumbing: tree = coupon files on top of trunk
git checkout -q feature/coupon -- coupon.ts
git add -A
T=$(git write-tree)
M=$(GIT_AUTHOR_DATE=2026-12-07T10:00:00 GIT_COMMITTER_DATE=2026-12-07T10:00:00 git commit-tree $T -p HEAD -p feature/coupon -m "Merge branch 'feature/coupon'")
git reset -q --hard $M
git tag -a v1.4.0 -m "1.4.0"
git remote add origin $B
git push -q -u origin --all 2>/dev/null
git push -q origin --tags 2>/dev/null
git branch -q --set-upstream-to=origin/main
c "docs: tidy README" README.md "2026-12-08T10:00:00"
# M3: a real-looking source file, changed in one commit and again in the work tree (two hunks)
mkdir -p src/api
cat > src/api/coupon.ts <<'TS'
import { findCoupon } from './store'
import { CouponError } from './errors'

export interface Order {
  id: string
  total: number
  discount: number
  coupons: { id: string; amount: number }[]
}

export async function applyCoupon(order: Order, code: string): Promise<Order> {
  const coupon = await findCoupon(code)
  if (!coupon) throw new CouponError('No such coupon')
  order.discount = coupon.amount
  return order
}

export function sumDiscount(order: Order): number {
  return order.coupons.reduce((n, c) => n + c.amount, 0)
}

export function canUse(order: Order): boolean {
  return order.total > 0
}

export function label(order: Order): string {
  return `${order.id} · ${order.discount} off`
}
TS
git add -A; GIT_AUTHOR_DATE=2026-12-08T11:00:00 GIT_COMMITTER_DATE=2026-12-08T11:00:00 git commit -qm "feat: coupon API"
sed -i '' 's/  order.discount = coupon.amount/  const already = order.coupons.some((c) => c.id === coupon.id)\
  if (already) throw new CouponError('"'"'Coupon already used'"'"')\
  order.coupons.push(coupon)\
  order.discount = sumDiscount(order)/' src/api/coupon.ts
git add -A; GIT_AUTHOR_DATE=2026-12-08T12:00:00 GIT_COMMITTER_DATE=2026-12-08T12:00:00 git commit -qm "fix: recompute coupon totals"
git switch -qc fix/cart-back
c "fix: block quantity 0" cart.ts "2026-12-09T09:00:00"
git switch -q main
echo "refund test" > exp.txt; git stash push -q -u -m "try refund amounts"
echo "wip" >> cart.ts; echo new > new.ts
sed -i '' 's/  if (!coupon) throw new CouponError(.No such coupon.)/  if (!coupon) throw new CouponError(`No such coupon: ${code}`)/' src/api/coupon.ts
sed -i '' 's/  return order.total > 0/  if (order.total <= 0) return false\
  return order.coupons.length < 3/' src/api/coupon.ts
# someone else pushes to origin → our push is rejected, fetch brings it in
O=$ROOT/other; git clone -q $B $O
git -C $O config user.name jun; git -C $O config user.email jun@example.com
echo hot >> $O/cart.ts; git -C $O commit -qam "fix: pay button pressed twice"; git -C $O push -q 2>/dev/null
echo $D
