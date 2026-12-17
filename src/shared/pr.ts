// Pull requests through the GitHub CLI (M4b). GitPolestar stores no token: it calls the `gh` the user is
// already logged in with. Pure helpers here; the process runs in src/main/gh.ts.
import { msgFile } from './commands'
import { t } from './i18n'

export interface PullRequest {
  number: number
  title: string
  /** Branch the PR is from (headRefName) */
  head: string
  /** Branch it goes into (baseRefName) */
  base: string
  url: string
  draft: boolean
  author?: string
  /** From another repository: its branch is not one of ours */
  fork: boolean
  /** Whose repository that is */
  owner?: string
  /** CI of its last commit, all together. Missing = no checks */
  checks?: PrChecks
  /** Where the review stands. Missing = nobody asked, nobody answered */
  review?: PrReview
  /** Asked for a review and not answered yet (logins · team names) */
  reviewers: string[]
  assignees: string[]
  labels: PrLabel[]
}

export type PrChecks = 'pass' | 'fail' | 'pending'
export type PrReview = 'approved' | 'changes' | 'required'

export interface PrLabel {
  name: string
  /** Six hex digits, as GitHub keeps it */
  color: string
}

/** One check run or commit status */
export interface PrCheck {
  name: string
  state: PrChecks | 'skip'
  url?: string
}

/** What the PR section can do in this repository. */
export type GhState =
  | { kind: 'ok' }
  /** No `gh` on this Mac */
  | { kind: 'missing' }
  /** `gh auth status` failed */
  | { kind: 'login' }
  /** Not a GitHub repository (or no remote gh knows) */
  | { kind: 'not-github'; text: string }
  | { kind: 'error'; text: string }

/** The one line the sidebar shows instead of the list (plan: 「gh 로그인하세요」 한 줄). */
export function ghNotice(s: GhState): string | null {
  switch (s.kind) {
    case 'ok':
      return null
    case 'missing':
      return t('err.noGh')
    case 'login':
      return t('pr.notice.login')
    case 'not-github':
      return t('pr.notice.notGithub')
    case 'error':
      return t('pr.notice.error', { why: s.text })
  }
}

const PR_FIELDS = 'number,title,headRefName,baseRefName,url,isDraft,author,isCrossRepository,headRepositoryOwner,reviewDecision,latestReviews,reviewRequests,assignees,labels'
const CHECKS = ',statusCheckRollup'

/** `checks: false` — a token that may not read checks: gh refuses the whole answer when they are asked for. */
export function prListArgs(checks = true): string[] {
  return ['pr', 'list', '--state', 'open', '--limit', '50', '--json', PR_FIELDS + (checks ? CHECKS : '')]
}

export const noChecksAllowed = (stderr: string): boolean => /not accessible by/i.test(stderr)

interface GhWho {
  login?: string
  name?: string
  slug?: string
}

interface GhCheck {
  name?: string
  workflowName?: string
  status?: string
  conclusion?: string
  detailsUrl?: string
  startedAt?: string
  /** A commit status (not a check run) has these instead */
  context?: string
  state?: string
  targetUrl?: string
}

interface GhReview {
  id?: string
  author?: GhWho
  state?: string
  body?: string
  submittedAt?: string
}

interface GhPr {
  number: number
  title: string
  headRefName: string
  baseRefName: string
  url: string
  isDraft?: boolean
  author?: GhWho
  isCrossRepository?: boolean
  headRepositoryOwner?: GhWho | null
  statusCheckRollup?: GhCheck[] | null
  reviewDecision?: string
  latestReviews?: GhReview[] | null
  reviewRequests?: GhWho[] | null
  assignees?: GhWho[] | null
  labels?: { name?: string; color?: string }[] | null
}

const who = (x: GhWho | undefined): string => x?.login || x?.slug || x?.name || ''

/** A check that ran again is there twice: the later one counts. */
export function parseChecks(raw: GhCheck[] | null | undefined): PrCheck[] {
  const last = new Map<string, { at: string; check: PrCheck }>()
  for (const c of raw ?? []) {
    const name = c.context ?? [c.workflowName, c.name].filter(Boolean).join(' / ')
    const at = c.startedAt ?? ''
    const had = last.get(name)
    if (had && had.at > at) continue
    last.set(name, { at, check: { name, state: checkState(c), url: c.detailsUrl || c.targetUrl || undefined } })
  }
  return [...last.values()].map((x) => x.check)
}

function checkState(c: GhCheck): PrCheck['state'] {
  if (c.status && c.status !== 'COMPLETED') return 'pending'
  const s = c.conclusion || c.state || ''
  if (s === 'SUCCESS') return 'pass'
  if (s === 'SKIPPED' || s === 'NEUTRAL') return 'skip'
  if (s === 'PENDING' || s === 'EXPECTED' || s === '') return 'pending'
  return 'fail'
}

export function allChecks(list: PrCheck[]): PrChecks | undefined {
  for (const s of ['fail', 'pending', 'pass'] as const) if (list.some((c) => c.state === s)) return s
  return list.length ? 'pass' : undefined
}

/** GitHub only decides where a rule asks for reviews; elsewhere the last review of each person does. */
function reviewOf(p: GhPr): PrReview | undefined {
  if (p.reviewDecision === 'APPROVED') return 'approved'
  if (p.reviewDecision === 'CHANGES_REQUESTED') return 'changes'
  const last = (p.latestReviews ?? []).map((r) => r.state)
  if (last.includes('CHANGES_REQUESTED')) return 'changes'
  if (p.reviewDecision === 'REVIEW_REQUIRED') return 'required'
  if (last.includes('APPROVED')) return 'approved'
  return p.reviewRequests?.length ? 'required' : undefined
}

export const hexOk = (c: string | undefined): string => (/^[0-9a-f]{6}$/i.test(c ?? '') ? c! : '')

function toPr(p: GhPr): PullRequest {
  return {
    number: p.number,
    title: String(p.title ?? ''),
    head: p.headRefName,
    base: String(p.baseRefName ?? ''),
    url: String(p.url ?? ''),
    draft: !!p.isDraft,
    author: p.author?.login,
    fork: !!p.isCrossRepository,
    owner: p.isCrossRepository ? who(p.headRepositoryOwner ?? undefined) || undefined : undefined,
    checks: allChecks(parseChecks(p.statusCheckRollup)),
    review: reviewOf(p),
    reviewers: (p.reviewRequests ?? []).map(who).filter(Boolean),
    assignees: (p.assignees ?? []).map(who).filter(Boolean),
    labels: (p.labels ?? []).map((l) => ({ name: l.name ?? '', color: hexOk(l.color) }))
  }
}

/** `gh pr list --json …` output → PRs. Throws on bad JSON. */
export function parsePrList(json: string): PullRequest[] {
  const raw = JSON.parse(json || '[]') as GhPr[]
  if (!Array.isArray(raw)) throw new Error(t('err.ghNotList'))
  return raw.filter((p) => typeof p.number === 'number' && typeof p.headRefName === 'string').map(toPr)
}

/** Its branch as GitHub writes it: 「dora:main」 for a fork's */
export const headName = (p: Pick<PullRequest, 'head' | 'owner'>): string => (p.owner ? `${p.owner}:${p.head}` : p.head)

/** Branch name → its open PR (graph labels show #number). */
export function prByBranch(prs: PullRequest[]): Map<string, PullRequest> {
  const m = new Map<string, PullRequest>()
  for (const p of prs) if (!p.fork && !m.has(p.head)) m.set(p.head, p)
  return m
}

/** One look for a PR: 막힘 (failed · changes asked) · 됨 (approved, nothing failing or running) · 기다림 */
export type PrTone = 'draft' | 'bad' | 'ok' | 'wait'

export function prTone(p: Pick<PullRequest, 'draft' | 'checks' | 'review'>): PrTone {
  if (p.checks === 'fail' || p.review === 'changes') return 'bad'
  if (p.draft) return 'draft'
  return p.review === 'approved' && p.checks !== 'pending' ? 'ok' : 'wait'
}

export type PrFilter = 'all' | 'mine' | 'review'
export const PR_FILTERS: PrFilter[] = ['all', 'mine', 'review']

/** mine = I opened it or it is assigned to me · review = my review is asked for */
export function filterPrs(prs: PullRequest[], filter: PrFilter, me: string | undefined, q = ''): PullRequest[] {
  const is = (x: string | undefined) => !!me && x?.toLowerCase() === me.toLowerCase()
  const k = q.trim().toLowerCase()
  return prs.filter(
    (p) =>
      (filter === 'all' || (filter === 'mine' ? is(p.author) || p.assignees.some(is) : p.reviewers.some(is))) &&
      (!k || `#${p.number} ${p.title} ${p.head} ${p.author ?? ''}`.toLowerCase().includes(k))
  )
}

export interface PrDraft {
  title: string
  body: string
  base: string
  head: string
  draft: boolean
  reviewers?: string[]
  assignees?: string[]
  labels?: string[]
}

export interface PrCreated {
  url?: string
  /** Made, but gh could not do the rest (a reviewer it cannot ask …) */
  warn?: string
}

/** What is wrong with the draft, or null. */
export function prProblem(d: PrDraft): string | null {
  if (!d.title.trim()) return t('pr.err.title')
  if (!d.head) return t('common.detached')
  if (!d.base) return t('pr.err.noBase')
  if (d.base === d.head) return t('pr.err.sameBase')
  if (/^-|\s/.test(d.base) || /^-|\s/.test(d.head)) return t('pr.err.badBranch')
  return null
}

/** `gh pr create` argv. The body goes through a file (any length, no quoting). Preview = placeholder. */
export function prCreateArgs(d: PrDraft, bodyFile = msgFile()): string[] {
  const each = (flag: string, list: string[] | undefined) => (list ?? []).flatMap((x) => [flag, csv(x)])
  return [
    'pr', 'create', '--title', d.title.trim(), '--body-file', bodyFile, '--base', d.base, '--head', d.head,
    ...each('--reviewer', d.reviewers), ...each('--assignee', d.assignees), ...each('--label', d.labels), ...(d.draft ? ['--draft'] : [])
  ]
}

/** gh reads these flags as comma-separated lists: a label with a comma in it goes in quotes. */
const csv = (s: string): string => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

/** Base branches to offer: the remote's default first (main · master · develop), then the rest. */
export function baseChoices(remoteBranches: string[], head: string): string[] {
  const names = [...new Set(remoteBranches.map((r) => r.replace(/^[^/]+\//, '')).filter((n) => n && n !== 'HEAD' && n !== head))]
  const rank = (n: string) => (n === 'main' ? 0 : n === 'master' ? 1 : n === 'develop' ? 2 : 3)
  return names.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

/** The PR URL gh prints last on success. */
export function createdUrl(stdout: string): string | undefined {
  return stdout.split('\n').map((l) => l.trim()).filter((l) => /^https?:\/\//.test(l)).pop()
}

export function prNumber(url: string | undefined): number | undefined {
  const n = /\/pull\/(\d+)/.exec(url ?? '')?.[1]
  return n ? Number(n) : undefined
}

// ---------- 보기 ----------

export interface PrCommit {
  hash: string
  subject: string
  author: string
  time: number
}

export type PrAnswer = 'approved' | 'changes' | 'reviewed'

/** One entry of the conversation: a comment, a review, or a comment on a line */
export interface PrTalk {
  id: string
  who: string
  time: number
  kind: PrAnswer | 'comment' | 'line'
  body: string
  /** kind 'line': the file and line */
  at?: string
}

export interface PrDetail extends PullRequest {
  body: string
  state: 'open' | 'closed' | 'merged'
  /** The commit a merge is for: gh refuses if the branch moved since it was read */
  headOid: string
  created: number
  adds: number
  dels: number
  files: number
  commits: PrCommit[]
  runs: PrCheck[]
  /** The last review of each person */
  answers: { who: string; kind: PrAnswer }[]
  talk: PrTalk[]
  /** Why GitHub would refuse to merge now. Missing = it can, or it is still looking (`looking`) */
  block?: PrBlock
  looking: boolean
}

export type PrBlock = 'draft' | 'conflict' | 'behind' | 'rules'

const VIEW_FIELDS = `${PR_FIELDS},body,state,headRefOid,createdAt,additions,deletions,changedFiles,commits,comments,reviews,mergeable,mergeStateStatus`

export const prViewArgs = (n: number, checks = true): string[] => ['pr', 'view', String(n), '--json', VIEW_FIELDS + (checks ? CHECKS : '')]
export const prDiffArgs = (n: number): string[] => ['pr', 'diff', String(n), '--color', 'never']
/** Comments on lines are not in `gh pr view` */
export const prLinesArgs = (n: number): string[] => ['api', `repos/{owner}/{repo}/pulls/${n}/comments?per_page=100`]

interface GhPrView extends GhPr {
  body?: string
  state?: string
  headRefOid?: string
  createdAt?: string
  additions?: number
  deletions?: number
  changedFiles?: number
  commits?: { oid?: string; messageHeadline?: string; authoredDate?: string; authors?: GhWho[] }[]
  comments?: { id?: string; author?: GhWho; body?: string; createdAt?: string }[]
  reviews?: GhReview[]
  mergeable?: string
  mergeStateStatus?: string
}

const unix = (iso: string | undefined): number => Math.floor((Date.parse(iso ?? '') || 0) / 1000)

function reviewKind(state: string | undefined): PrAnswer {
  return state === 'APPROVED' ? 'approved' : state === 'CHANGES_REQUESTED' ? 'changes' : 'reviewed'
}

function blockOf(p: GhPrView): PrBlock | undefined {
  if (p.isDraft) return 'draft'
  if (p.mergeable === 'CONFLICTING' || p.mergeStateStatus === 'DIRTY') return 'conflict'
  if (p.mergeStateStatus === 'BEHIND') return 'behind'
  return p.mergeStateStatus === 'BLOCKED' ? 'rules' : undefined
}

/** `gh pr view --json …` + the comments on lines (REST) → what the PR screen shows. Throws on bad JSON. */
export function parsePrView(json: string, lines = '[]'): PrDetail {
  const p = JSON.parse(json) as GhPrView
  const talk: PrTalk[] = [
    ...(p.comments ?? []).map((c, i): PrTalk => ({ id: c.id ?? `c${i}`, who: who(c.author), time: unix(c.createdAt), kind: 'comment', body: c.body ?? '' })),
    ...(p.reviews ?? [])
      // A review that only holds comments on lines has nothing to say itself.
      .filter((r) => r.state !== 'PENDING' && (r.body || reviewKind(r.state) !== 'reviewed'))
      .map((r, i): PrTalk => ({ id: r.id ?? `r${i}`, who: who(r.author), time: unix(r.submittedAt), kind: reviewKind(r.state), body: r.body ?? '' })),
    ...parseLines(lines)
  ]
  return {
    ...toPr(p),
    body: p.body ?? '',
    state: p.state === 'MERGED' ? 'merged' : p.state === 'CLOSED' ? 'closed' : 'open',
    headOid: p.headRefOid ?? '',
    created: unix(p.createdAt),
    adds: p.additions ?? 0,
    dels: p.deletions ?? 0,
    files: p.changedFiles ?? 0,
    commits: (p.commits ?? []).map((c) => ({ hash: c.oid ?? '', subject: c.messageHeadline ?? '', author: c.authors?.[0]?.name || who(c.authors?.[0]), time: unix(c.authoredDate) })),
    runs: parseChecks(p.statusCheckRollup),
    answers: (p.latestReviews ?? []).map((r) => ({ who: who(r.author), kind: reviewKind(r.state) })),
    talk: talk.sort((a, b) => a.time - b.time),
    block: blockOf(p),
    looking: !p.isDraft && p.state === 'OPEN' && (p.mergeable === 'UNKNOWN' || p.mergeStateStatus === 'UNKNOWN')
  }
}

function parseLines(json: string): PrTalk[] {
  const raw = JSON.parse(json || '[]') as { id?: number; user?: GhWho; body?: string; created_at?: string; path?: string; line?: number | null; original_line?: number | null }[]
  if (!Array.isArray(raw)) return []
  return raw.map((c, i) => {
    const line = c.line ?? c.original_line
    return { id: `l${c.id ?? i}`, who: who(c.user), time: unix(c.created_at), kind: 'line', body: c.body ?? '', at: `${c.path ?? ''}${line ? `:${line}` : ''}` }
  })
}

// ---------- 하기 ----------

export type MergeHow = 'merge' | 'squash' | 'rebase'
export const MERGE_HOWS: MergeHow[] = ['merge', 'squash', 'rebase']

export type PrAct =
  | { kind: 'merge'; n: number; how: MergeHow; head: string }
  | { kind: 'close' | 'reopen' | 'ready' | 'checkout'; n: number }
  | { kind: 'comment'; n: number; body: string }
  | { kind: 'review'; n: number; verdict: 'approve' | 'changes'; body: string }

/** The gh argv of an action — the preview and the run use the same one. Throws on bad input. */
export function prActArgs(a: PrAct, bodyFile = msgFile()): string[] {
  if (!Number.isInteger(a.n) || a.n <= 0) throw new Error(t('pr.err.number'))
  const n = String(a.n)
  switch (a.kind) {
    case 'merge':
      if (!MERGE_HOWS.includes(a.how)) throw new Error(t('pr.err.number'))
      // Only what was on screen: a commit pushed since then makes gh refuse.
      return ['pr', 'merge', n, `--${a.how}`, ...(/^[0-9a-f]{40,64}$/.test(a.head) ? ['--match-head-commit', a.head] : [])]
    case 'comment':
      return ['pr', 'comment', n, '--body-file', bodyFile]
    case 'review':
      return ['pr', 'review', n, a.verdict === 'approve' ? '--approve' : '--request-changes', ...(a.body.trim() ? ['--body-file', bodyFile] : [])]
    default:
      return ['pr', a.kind, n]
  }
}

/** Which ways of merging the repository allows, and whether GitHub deletes the branch by itself. */
export interface PrRules {
  hows: MergeHow[]
  autoDelete: boolean
}

export const prRulesArgs = (): string[] => ['repo', 'view', '--json', 'mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed,deleteBranchOnMerge']

export function parsePrRules(json: string): PrRules {
  const r = JSON.parse(json) as Record<string, boolean | undefined>
  const hows = MERGE_HOWS.filter((h) => r[h === 'merge' ? 'mergeCommitAllowed' : `${h}MergeAllowed`] !== false)
  return { hows: hows.length ? hows : MERGE_HOWS, autoDelete: !!r.deleteBranchOnMerge }
}

/** What the 만들기 form offers */
export interface PrChoices {
  templates: { name: string; text: string }[]
  people: string[]
  labels: PrLabel[]
}

export const prPeopleArgs = (): string[] => ['api', 'repos/{owner}/{repo}/assignees?per_page=100']
export const prLabelsArgs = (): string[] => ['label', 'list', '--limit', '200', '--json', 'name,color']

/** Where GitHub looks for PR templates (any case). The single file comes first: it is the default one. */
export function templatePaths(files: string[]): string[] {
  const one = files.filter((f) => /^(\.github\/|docs\/)?pull_request_template\.(md|txt)$/i.test(f))
  const many = files.filter((f) => /^(\.github\/|docs\/)?pull_request_template\/[^/]+\.(md|txt)$/i.test(f))
  return [...one, ...many]
}

// ---------- 브랜치 ----------

export interface PrPair {
  head: string
  base: string
}

/** 「origin/feature/x」 → 「feature/x」 */
export function bareName(remotes: string[], name: string): string {
  const r = remotes.find((x) => name.startsWith(`${x}/`))
  return r ? name.slice(r.length + 1) : name
}

type Refs = { remotes?: string[]; defaults?: Record<string, string>; refs: { kind: string; name: string; target: string }[] }

/** Base branch to suggest: the default branch of the remote gh looks at first, else main · master · develop. */
export function suggestBase(refs: Refs | undefined, head: string): string {
  const names = (refs?.refs ?? []).filter((r) => r.kind === 'remote').map((r) => bareName(refs?.remotes ?? [], r.name)).filter((n) => n !== 'HEAD' && n !== head)
  const own = ['upstream', 'github', 'origin', ...(refs?.remotes ?? [])].map((r) => refs?.defaults?.[r]).find((x) => !!x)
  return [own, 'main', 'master', 'develop'].find((n) => !!n && names.includes(n)) ?? names[0] ?? ''
}

/** The remote a merged PR's branch is deleted from. On several (a fork beside it): only the one that has the PR's commit. */
export function dropRemote(refs: Refs | undefined, p: { head: string; headOid?: string }): string | undefined {
  const on = (refs?.remotes ?? []).flatMap((r) => (refs?.refs ?? []).filter((x) => x.kind === 'remote' && x.name === `${r}/${p.head}`).map((x) => ({ r, at: x.target })))
  const sure = on.length > 1 ? on.filter((x) => x.at === p.headOid) : on
  return sure.length === 1 ? sure[0].r : undefined
}

/** A label dropped on another: a PR from the one to the other. The target must be on the remote. */
export function prPair(src: { kind: string; name: string }, dst: { kind: string; name: string }, refs: { remotes?: string[]; refs: { kind: string; name: string }[] } | undefined): PrPair | null {
  const ok = (k: string) => k === 'local' || k === 'remote'
  if (!refs || !ok(src.kind) || !ok(dst.kind)) return null
  const bare = (r: { kind: string; name: string }) => (r.kind === 'remote' ? bareName(refs.remotes ?? [], r.name) : r.name)
  const [head, base] = [bare(src), bare(dst)]
  if (head === base || head === 'HEAD' || base === 'HEAD') return null
  return refs.refs.some((r) => r.kind === 'remote' && bareName(refs.remotes ?? [], r.name) === base) ? { head, base } : null
}

/** What must be pushed before a PR from `head`: the whole branch, or its last commits. null = nothing. */
export function unpushed(
  head: string,
  refs: { remotes?: string[]; refs: { kind: string; name: string; target: string; upstream?: string; track?: string }[] } | undefined
): { whole: boolean; n: number } | null {
  const local = refs?.refs.find((r) => r.kind === 'local' && r.name === head)
  if (!refs || !local) return null
  const there = refs.refs.find((r) => r.kind === 'remote' && bareName(refs.remotes ?? [], r.name) === head)
  // A branch made from origin/main follows main: that is not this branch on the remote.
  if (!there) return { whole: true, n: 0 }
  if (there.target === local.target) return null
  const n = local.upstream === there.name ? Number(/ahead (\d+)/.exec(local.track ?? '')?.[1] ?? 0) : 0
  return n || local.upstream !== there.name ? { whole: false, n } : null
}
