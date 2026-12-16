#!/usr/bin/env node
// Throwaway "shop-web" with pull requests, for test/e2e-pr.test.ts and scripts/smoke-pr.sh.
//   node scripts/pr-repo.mjs <dir>   → <dir>/shop-web · <dir>/origin.git (a local bare one) · <dir>/gh (FAKE_GH_DIR)
// ⛔ Only the fake gh answers; nothing leaves this Mac. Signed in as mina.
//   #42 feature/refund  → main  mina · approved · checks passed: can be merged
//   #41 feature/coupon  → main  alex · draft · mina assigned · checks running
//   #40 feature/receipt → main  jun · mina asked for a review · a check failed
//   #39 (a fork's branch) → main dora · changes requested · conflicts
//   feature/search (checked out): no PR, not on the remote · docs/readme: one commit not pushed
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const root = process.argv[2]
const repo = join(root, 'shop-web')
const gh = join(root, 'gh')
mkdirSync(repo, { recursive: true })
mkdirSync(gh, { recursive: true })
const who = { mina: 'mina', alex: 'alex', jun: 'jun' }
let clock = Date.parse('2026-12-01T09:00:00Z')
const git = (args, author = 'mina') => {
  const at = new Date(clock).toISOString()
  const id = { GIT_AUTHOR_NAME: who[author], GIT_AUTHOR_EMAIL: `${author}@shop-web.test`, GIT_COMMITTER_NAME: who[author], GIT_COMMITTER_EMAIL: `${author}@shop-web.test` }
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: { ...process.env, ...id, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim()
}
const commit = (author, msg, files) => {
  clock += 5 * 3600_000
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), text)
    git(['add', '--', path])
  }
  git(['commit', '-q', '-m', msg], author)
}
const push = (b) => git(['push', '-q', '-u', 'origin', b])

git(['init', '-q', '-b', 'main'])
execFileSync('git', ['init', '-q', '--bare', '-b', 'main', join(root, 'origin.git')])
git(['remote', 'add', 'origin', join(root, 'origin.git')])
commit('mina', 'chore: start', { 'README.md': '# shop-web\n' })
commit('mina', 'chore: pull request template', { '.github/pull_request_template.md': '## What\n\n## How to check\n\n- [ ] Tests pass\n' })
commit('alex', 'feat: order API', { 'src/api/order.ts': 'export const order = (id: string) => id\n' })
push('main')
git(['switch', '-q', '-c', 'feature/coupon'])
commit('alex', 'feat: block duplicate coupons', { 'src/api/coupon.ts': 'export const coupon = 1\n' })
push('feature/coupon')
git(['switch', '-q', '-c', 'feature/receipt', 'main'])
commit('jun', 'feat: resend receipts', { 'src/api/receipt.ts': 'export const receipt = 1\n' })
push('feature/receipt')
git(['switch', '-q', '-c', 'feature/refund', 'main'])
commit('mina', 'feat: refund API', { 'src/api/refund.ts': 'export function refund(id: string) {\n  return id\n}\n' })
commit('mina', 'fix: reason is required', { 'src/api/refund.ts': 'export function refund(id: string, reason: string) {\n  if (!reason) throw new Error("reason")\n  return id\n}\n' })
commit('mina', 'feat: save the reason', { 'src/api/reason.ts': 'export const reasons: string[] = []\n', 'README.md': '# shop-web\n\nRefunds: see `src/api/refund.ts`.\n' })
push('feature/refund')
git(['switch', '-q', '-c', 'docs/readme', 'main'])
commit('mina', 'docs: how to run', { 'docs/run.md': 'npm start\n' })
push('docs/readme')
commit('mina', 'docs: how to test', { 'docs/test.md': 'npm test\n' })
git(['switch', '-q', '-c', 'feature/search', 'main'])
commit('mina', 'feat: search box', { 'src/search.ts': 'export const search = (q: string) => q\n' })
commit('mina', 'feat: search orders by name', { 'src/search.ts': 'export const search = (q: string) => q.trim()\n' })

const url = (n) => `https://github.test/shop/shop-web/pull/${n}`
const check = (name, conclusion) => ({ __typename: 'CheckRun', name, workflowName: 'CI', status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion, detailsUrl: `https://github.test/shop/shop-web/runs/${name}`, startedAt: '2026-12-03T00:00:00Z' })
const review = (id, login, state, body, submittedAt) => ({ id, author: { login }, state, body, submittedAt })
const base = { baseRefName: 'main', isDraft: false, isCrossRepository: false, reviewDecision: '', latestReviews: [], reviewRequests: [], assignees: [], labels: [], statusCheckRollup: [] }
const L = { feature: { name: 'feature', color: '1d76db' }, payment: { name: 'payment', color: 'd93f0b' }, docs: { name: 'docs', color: '0e8a16' } }
const approved = [review('R2', 'alex', 'APPROVED', 'Reads well now.', '2026-12-04T08:00:00Z')]
const prs = [
  { ...base, number: 42, title: 'Refund API', headRefName: 'feature/refund', url: url(42), author: { login: 'mina' }, statusCheckRollup: [check('test', 'SUCCESS'), check('lint', 'SUCCESS'), check('deploy', 'SKIPPED')], reviewDecision: 'APPROVED', latestReviews: approved, reviewRequests: [{ login: 'jun' }], assignees: [{ login: 'mina' }], labels: [L.feature, L.payment] },
  { ...base, number: 41, title: 'Block duplicate coupons', headRefName: 'feature/coupon', url: url(41), author: { login: 'alex' }, isDraft: true, statusCheckRollup: [check('test', '')], assignees: [{ login: 'mina' }], labels: [L.feature] },
  { ...base, number: 40, title: 'Resend receipts', headRefName: 'feature/receipt', url: url(40), author: { login: 'jun' }, statusCheckRollup: [check('test', 'FAILURE'), check('lint', 'SUCCESS')], reviewDecision: 'REVIEW_REQUIRED', reviewRequests: [{ login: 'mina' }] },
  { ...base, number: 39, title: 'Fix a typo in the README', headRefName: 'main', url: url(39), author: { login: 'dora' }, isCrossRepository: true, headRepositoryOwner: { login: 'dora' }, reviewDecision: 'CHANGES_REQUESTED', latestReviews: [review('R9', 'mina', 'CHANGES_REQUESTED', 'One more place.', '2026-12-02T08:00:00Z')], labels: [L.docs] }
]
const put = (name, x) => writeFileSync(join(gh, name), typeof x === 'string' ? x : JSON.stringify(x))
put('prs.json', prs)
put('people.json', ['mina', 'alex', 'jun'].map((login) => ({ login })))
put('labels.json', Object.values(L))

const body42 = `## What

Takes a refund for an order and keeps **why** it was asked.

- \`refund(id, reason)\` in \`src/api/refund.ts\`
- The reason is required

## How to check

- [x] Tests pass
- [ ] Try it on staging

See [the plan](https://github.test/shop/shop-web/issues/12).
`
const more = {
  42: {
    body: body42,
    comments: [{ id: 'C1', author: { login: 'jun' }, body: 'Should a partial refund work too?', createdAt: '2026-12-03T06:00:00Z' }, { id: 'C2', author: { login: 'mina' }, body: 'Next one. `refund` takes the whole order for now.', createdAt: '2026-12-03T07:30:00Z' }],
    reviews: [review('R1', 'alex', 'CHANGES_REQUESTED', 'The reason can be empty.', '2026-12-03T03:00:00Z'), ...approved]
  },
  41: { body: '', mergeStateStatus: 'DRAFT' },
  40: { body: 'Sends the receipt again from the order page.', mergeStateStatus: 'BLOCKED' },
  39: { body: 'Just a typo.', mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY', reviews: prs[3].latestReviews }
}
for (const p of prs) {
  const ref = p.isCrossRepository ? 'main' : p.headRefName
  const commits = git(['log', '--reverse', '--format=%H%x1f%s%x1f%an%x1f%aI', `main..${ref}`]).split('\n').filter(Boolean).map((l) => {
    const [oid, messageHeadline, name, authoredDate] = l.split('\x1f')
    return { oid, messageHeadline, authoredDate, authors: [{ name, login: name }] }
  })
  const files = git(['diff', '--name-only', `main...${ref}`]).split('\n').filter(Boolean)
  put(`pr-${p.number}.json`, { ...p, state: 'OPEN', headRefOid: git(['rev-parse', ref]), createdAt: '2026-12-02T09:00:00Z', additions: 0, deletions: 0, changedFiles: files.length, commits, comments: [], reviews: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', ...more[p.number] })
  put(`pr-${p.number}.diff`, `${git(['diff', `main...${ref}`])}\n`)
}
put('lines-42.json', [{ id: 7, user: { login: 'alex' }, body: 'An empty string passes here.', created_at: '2026-12-03T02:59:00Z', path: 'src/api/refund.ts', line: 2 }])
put('prs.after-merge.json', prs.slice(1))
put('prs.after-close.json', prs.filter((p) => p.number !== 40))
// 만들기 → #43
const made = { ...base, number: 43, title: 'feat: search orders by name', headRefName: 'feature/search', url: url(43), author: { login: 'mina' }, statusCheckRollup: [check('test', '')] }
put('prs.after-create.json', [made, ...prs])
put('pr-43.json', { ...made, state: 'OPEN', body: '## What\n', headRefOid: git(['rev-parse', 'feature/search']), createdAt: '2026-12-05T09:00:00Z', changedFiles: 1, commits: [], comments: [], reviews: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' })
put('pr-43.diff', `${git(['diff', 'main...feature/search'])}\n`)
console.log(repo)
