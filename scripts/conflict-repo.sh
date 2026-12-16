#!/bin/zsh
# Throwaway "shop-web" repository whose branches conflict (M4a). Everything lives under mktemp -d.
#   scripts/conflict-repo.sh            → prints the path; open it in GitPolestar and use the branch menu
#   scripts/conflict-repo.sh terminal   → also starts the merge from the terminal (GitPolestar must notice)
#
# main and feature/refund both changed:
#   src/api/refund.ts      3 conflicts (text)
#   src/api/order.ts       1 conflict  (text)
#   docs/refund.md         main edited it, feature/refund deleted it
#   public/refund-badge.png  both replaced the picture (binary)
# feature/refund has 3 commits, so 「main 위로 rebase」 stops at 1/3, 2/3 …
set -e
ROOT=$(mktemp -d)
D=$ROOT/shop-web; mkdir -p $D/src/api $D/docs $D/public
cd $D; git init -q -b main
git config user.name mina; git config user.email mina@example.com
at(){ export GIT_AUTHOR_DATE="$1" GIT_COMMITTER_DATE="$1"; }
png(){ printf '\x89PNG\r\n\x1a\n\0\0\0\rIHDR%s' "$1" > public/refund-badge.png; }

cat > src/api/refund.ts <<'EOF'
import { api } from './client'
import type { Order } from './order'

export interface RefundRequest {
  orderId: string
  reason: string
}

const LIMIT_DAYS = 7

/** How many days are left to ask for a refund. */
export function daysLeft(order: Order) {
  const left = LIMIT_DAYS - daysSince(order.paidAt)
  return Math.max(0, Math.ceil(left))
}

export function canRefund(order: Order) {
  return daysLeft(order) > 0 && order.total > 0
}

export async function requestRefund(order: Order, reason: string) {
  if (!canRefund(order)) throw new Error('refund window closed')
  return api.post('/refunds', { orderId: order.id, reason })
}

export async function cancelRefund(id: string) {
  return api.delete(`/refunds/${id}`)
}

export async function listRefunds(page = 1) {
  return api.get('/refunds', { page })
}

export function refundLabel(state: string) {
  return state === 'done' ? 'Refunded' : 'Pending'
}

function daysSince(iso: string) {
  return (Date.now() - Date.parse(iso)) / 86400000
}
EOF
cat > src/api/order.ts <<'EOF'
export interface Order {
  id: string
  paidAt: string
  total: number
}

export const currency = 'KRW'
EOF
printf '# Refunds\n\nRefunds can be requested within 7 days of the order.\n' > docs/refund.md
png base
echo '# shop-web' > README.md
at 2026-12-01T10:00:00; git add -A; git commit -qm "chore: start the project"

git switch -qc feature/refund
# 1/3: limit + reason type
sed -i '' 's/  reason: string$/  reason: RefundReason/' src/api/refund.ts
sed -i '' 's/^const LIMIT_DAYS = 7$/const LIMIT_DAYS = 14\nexport type RefundReason = "broken" | "late" | "other"/' src/api/refund.ts
at 2026-12-03T10:00:00; git commit -qam "feat: refund reasons"
# 2/3: label + order field
sed -i '' "s/  return state === 'done' ? 'Refunded' : 'Pending'/  if (state === 'done') return 'Refund done'\n  return state === 'rejected' ? 'Refund rejected' : 'In review'/" src/api/refund.ts
sed -i '' 's/^  total: number$/  total: number\n  refundable: boolean/' src/api/order.ts
at 2026-12-04T10:00:00; git commit -qam "feat: refund status text"
# 3/3: post body, docs moved into the app, new badge
sed -i '' "s|  return api.post('/refunds', { orderId: order.id, reason })|  return api.post('/v2/refunds', { orderId: order.id, reason, at: new Date().toISOString() })|" src/api/refund.ts
git rm -q docs/refund.md
png feature
at 2026-12-05T10:00:00; git commit -qam "feat: refund API v2"

git switch -q main
sed -i '' 's/^const LIMIT_DAYS = 7$/const LIMIT_DAYS = 10/' src/api/refund.ts
sed -i '' "s/  return state === 'done' ? 'Refunded' : 'Pending'/  return state === 'done' ? 'Refund complete' : 'Refund pending'/" src/api/refund.ts
sed -i '' "s|  return api.post('/refunds', { orderId: order.id, reason })|  return api.post('/refunds', { orderId: order.id, reason, channel: 'web' })|" src/api/refund.ts
sed -i '' 's/^  total: number$/  total: number\n  currency: string/' src/api/order.ts
printf '# Refunds\n\nRefunds can be requested within 10 days of the order.\nPartial refunds: contact support.\n' > docs/refund.md
png main
at 2026-12-06T10:00:00; git commit -qam "fix: 10-day refunds · wording"
unset GIT_AUTHOR_DATE GIT_COMMITTER_DATE

if [[ "$1" == terminal ]]; then
  git merge --no-edit feature/refund >/dev/null 2>&1 || true
fi
echo $D
