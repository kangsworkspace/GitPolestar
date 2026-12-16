// 계정 연결 (12-14): the account is the user's GitHub account. GitPolestar has no server and no
// sign-up of its own: 「GitHub 로그인」 runs `gh auth login --web` for the user (gh keeps the token in
// the keychain — the app never sees it), and the name · email on commits are git's own
// `user.name` · `user.email`. Pure helpers here; processes run in src/main/account.ts.

import { t } from './i18n'

export const GH_HOST = 'github.com'

/** Non-interactive device flow: gh prints a one-time code and a URL, then waits for the browser. */
export const LOGIN_ARGS = ['auth', 'login', '--web', '--git-protocol', 'https', '--hostname', GH_HOST]
/** Make git's HTTPS push · pull use the same login (gh as credential helper for github.com). */
export const SETUP_GIT_ARGS = ['auth', 'setup-git', '--hostname', GH_HOST]
export const LOGOUT_ARGS = ['auth', 'logout', '--hostname', GH_HOST]
export const STATUS_ARGS = ['auth', 'status', '--hostname', GH_HOST]
export const USER_ARGS = ['api', 'user']
export const REPO_FIELDS = 'nameWithOwner,description,isPrivate,url,updatedAt'
export const REPO_LIST_ARGS = ['repo', 'list', '--limit', '200', '--json', REPO_FIELDS]
export const DEVICE_URL = 'https://github.com/login/device'
export const GH_SITE = 'https://cli.github.com'
export const AVATAR_HOST = 'https://avatars.githubusercontent.com/'

export interface GhUser {
  login: string
  id: number
  name?: string
  /** avatar_url — shown when it loads, else the first letter */
  avatar?: string
}

/** What the account can do on this Mac. */
export type GhAuth =
  /** No gh. `brew` = Homebrew is there, so 「gh 설치」 can run `brew install gh` */
  | { kind: 'missing'; brew: boolean }
  | { kind: 'login' }
  | { kind: 'ok'; user?: GhUser }

/** The login flow as the window sees it. */
export type LoginEvent =
  | { phase: 'starting' }
  | { phase: 'code'; code: string; url: string }
  | { phase: 'done'; login?: string }
  | { phase: 'fail'; line: string; prompt?: boolean }
  | { phase: 'canceled' }

export interface LoginParse {
  code?: string
  url?: string
  login?: string
  /** gh wanted to ask something (an old gh, or a flag it does not know): the app cannot answer */
  prompt?: boolean
}

const CODE = /one-time code(?::| \()\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i
const URL_RE = /(https:\/\/[^\s]+\/login\/device)\b/
const LOGGED = /Logged in as\s+(\S+)/
const PROMPT = /^\?\s|required when not running interactively|--web or --with-token|unknown flag/im

/** Everything gh printed so far → code · URL · login (all optional). Colours are stripped. */
export function parseLogin(text: string): LoginParse {
  const t = text.replace(/\x1b\[[0-9;]*m/g, '')
  const out: LoginParse = {}
  const c = CODE.exec(t)
  if (c) out.code = c[1].toUpperCase()
  const u = URL_RE.exec(t)
  if (u) out.url = u[1]
  else if (out.code) out.url = DEVICE_URL
  const l = LOGGED.exec(t)
  if (l) out.login = l[1].replace(/[^\w-]/g, '')
  // 「Press Enter to open …」 is harmless: stdin is closed, so gh reads EOF and goes on.
  if (PROMPT.test(t)) out.prompt = true
  return out
}

/** `gh api user` JSON → the user. Throws on bad JSON. */
export function parseUser(json: string): GhUser {
  const u = JSON.parse(json) as { login?: unknown; id?: unknown; name?: unknown; avatar_url?: unknown }
  if (typeof u.login !== 'string' || typeof u.id !== 'number') throw new Error(t('account.err.user'))
  return {
    login: u.login,
    id: u.id,
    name: typeof u.name === 'string' && u.name.trim() ? u.name.trim() : undefined,
    // Only GitHub's picture host: the page's CSP allows that one (index.html img-src).
    avatar: typeof u.avatar_url === 'string' && u.avatar_url.startsWith(AVATAR_HOST) ? u.avatar_url : undefined
  }
}

/** GitHub's private commit email: links commits to the account without showing a real address. */
export function noreplyEmail(u: Pick<GhUser, 'id' | 'login'>): string {
  return `${u.id}+${u.login}@users.noreply.github.com`
}

export type Scope = 'local' | 'global' | 'system' | 'worktree' | 'command' | 'env'

export interface Identity {
  /** What git would use in this repository (config, or GIT_AUTHOR_* · EMAIL in the environment) */
  name?: string
  email?: string
  nameFrom?: Scope
  emailFrom?: Scope
  /** `git config --global` values — what 설정 › 계정 edits */
  global: { name?: string; email?: string }
  /** Values of this repository only (`--local`): they win here */
  local: { name?: string; email?: string }
}

/** `git config --show-scope --get-regexp ^user\.(name|email)$` → identity (last value of a key wins, like git). */
export function parseIdentity(out: string, env: Record<string, string | undefined> = {}): Identity {
  const id: Identity = { global: {}, local: {} }
  for (const line of out.split('\n')) {
    const m = /^(\w+)\tuser\.(name|email) (.*)$/.exec(line)
    if (!m) continue
    const [, scope, key, raw] = m
    const v = raw.trim()
    if (!v) continue
    if (key === 'name') {
      id.name = v
      id.nameFrom = scope as Scope
    } else {
      id.email = v
      id.emailFrom = scope as Scope
    }
    if (scope === 'global' || scope === 'local') id[scope][key as 'name' | 'email'] = v
  }
  // The environment beats config (git's order); both author and committer must be given.
  const en = env.GIT_AUTHOR_NAME?.trim() && env.GIT_COMMITTER_NAME?.trim()
  const ee = (env.GIT_AUTHOR_EMAIL?.trim() && env.GIT_COMMITTER_EMAIL?.trim()) || env.EMAIL?.trim()
  if (en) {
    id.name = env.GIT_AUTHOR_NAME!.trim()
    id.nameFrom = 'env'
  }
  if (ee) {
    id.email = (env.GIT_AUTHOR_EMAIL?.trim() || env.EMAIL!.trim())
    id.emailFrom = 'env'
  }
  return id
}

/**
 * No name or no email set anywhere. git on a Mac does NOT refuse then: it makes one up from the
 * login name and the host (`user@host.local`) and commits with it — checked 12-14 with
 * git 2.50. So the app asks before the commit instead of waiting for git to fail.
 */
export function identityMissing(id: Identity | undefined): boolean {
  return !!id && (!id.name || !id.email)
}

/** Values to put in the two fields: what is set, else (logged in) the GitHub name and noreply email. */
export function suggestIdentity(id: Pick<Identity, 'name' | 'email'> | undefined, user?: GhUser): { name: string; email: string } {
  return {
    name: id?.name || (user ? user.name || user.login : ''),
    email: id?.email || (user ? noreplyEmail(user) : '')
  }
}

export const emailOk = (email: string): boolean => /^[^\s@<>]+@[^\s@<>]+$/.test(email.trim())

/** Enough to save: a name and something that looks like an address. */
export function identityProblem(name: string, email: string): string | null {
  if (!name.trim()) return t('err.noName')
  if (!emailOk(email)) return t('account.err.email')
  return null
}

/** `git config --global user.name …` · `user.email …` */
export function identityArgs(name: string, email: string): string[][] {
  return [
    ['config', '--global', 'user.name', name.trim()],
    ['config', '--global', 'user.email', email.trim()]
  ]
}

/**
 * Does 「GitHub 로그인」 fix an auth failure on this remote? Only for HTTPS github.com: `gh auth
 * setup-git` makes gh the credential helper there. SSH remotes need a key — login does not help.
 */
export function loginFixes(url: string | undefined): boolean {
  if (!url) return false
  return /^https?:\/\/([^@/]+@)?github\.com(:443)?\//i.test(url.trim())
}

export interface GhRepo {
  /** owner/name */
  name: string
  description?: string
  private: boolean
  /** https://github.com/owner/name */
  url: string
  updatedAt?: string
}

/** `gh repo list --json …` → repositories, newest first as gh gives them. Throws on bad JSON. */
export function parseRepoList(json: string): GhRepo[] {
  const raw = JSON.parse(json || '[]') as { nameWithOwner?: unknown; description?: unknown; isPrivate?: unknown; url?: unknown; updatedAt?: unknown }[]
  if (!Array.isArray(raw)) throw new Error(t('err.ghNotList'))
  return raw
    .filter((r) => typeof r.nameWithOwner === 'string' && typeof r.url === 'string')
    .map((r) => ({
      name: r.nameWithOwner as string,
      description: typeof r.description === 'string' && r.description ? r.description : undefined,
      private: !!r.isPrivate,
      url: r.url as string,
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined
    }))
}

/** Folder name a clone gets: the repository's name. */
export function cloneFolder(repo: Pick<GhRepo, 'name'>): string {
  return repo.name.split('/').pop()!.replace(/\.git$/, '')
}

/** The HTTPS address git clones (works with `gh auth setup-git`). */
export function cloneUrl(repo: Pick<GhRepo, 'url'>): string {
  return /\.git$/.test(repo.url) ? repo.url : `${repo.url}.git`
}

/** First-run 시작 화면: shown while settings have no record of it. */
export type WelcomeRecord = 'done' | 'skipped'
