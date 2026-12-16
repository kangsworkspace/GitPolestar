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

export const PR_FIELDS = 'number,title,headRefName,baseRefName,url,isDraft,author'

export function prListArgs(): string[] {
  return ['pr', 'list', '--state', 'open', '--limit', '50', '--json', PR_FIELDS]
}

interface GhPr {
  number: number
  title: string
  headRefName: string
  baseRefName: string
  url: string
  isDraft?: boolean
  author?: { login?: string }
}

/** `gh pr list --json …` output → PRs. Throws on bad JSON. */
export function parsePrList(json: string): PullRequest[] {
  const raw = JSON.parse(json || '[]') as GhPr[]
  if (!Array.isArray(raw)) throw new Error(t('err.ghNotList'))
  return raw
    .filter((p) => typeof p.number === 'number' && typeof p.headRefName === 'string')
    .map((p) => ({
      number: p.number,
      title: String(p.title ?? ''),
      head: p.headRefName,
      base: String(p.baseRefName ?? ''),
      url: String(p.url ?? ''),
      draft: !!p.isDraft,
      author: p.author?.login
    }))
}

/** Branch name → its open PR (graph labels show #number). */
export function prByBranch(prs: PullRequest[]): Map<string, PullRequest> {
  const m = new Map<string, PullRequest>()
  for (const p of prs) if (!m.has(p.head)) m.set(p.head, p)
  return m
}

export interface PrDraft {
  title: string
  body: string
  base: string
  head: string
  draft: boolean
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
  return ['pr', 'create', '--title', d.title.trim(), '--body-file', bodyFile, '--base', d.base, '--head', d.head, ...(d.draft ? ['--draft'] : [])]
}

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
