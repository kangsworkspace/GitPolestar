// 「GitHub에 올리기」 (결정 2026-12-15): a repository without any remote → a new GitHub repository through
// the user's gh, or an existing empty one by its address. Pure helpers; processes run in src/main/publish.ts.
import { GH_HOST, noreplyEmail, type GhUser } from './account'
import { looksCloneable } from './frame'
import { t } from './i18n'
import { hasCredential } from './redact'

export type Visibility = 'private' | 'public'

export interface PublishDraft {
  /** '' = the logged-in account (gh decides) */
  owner: string
  name: string
  description: string
  visibility: Visibility
  /** Set this repository's commit email (`--local`) to this address once it is published */
  localEmail?: string
}

export const ORGS_ARGS = ['api', 'user/orgs', '--hostname', GH_HOST]

/** `gh api user/orgs` JSON → login names. Throws on bad JSON. */
export function parseOrgs(json: string): string[] {
  const raw = JSON.parse(json || '[]') as { login?: unknown }[]
  if (!Array.isArray(raw)) throw new Error(t('err.ghNotList'))
  return raw.map((o) => o.login).filter((l): l is string => typeof l === 'string' && /^[\w-]+$/.test(l))
}

/** Folder name → a name GitHub takes (it turns everything else into 「-」 itself). */
export function suggestName(folder: string): string {
  return folder
    .normalize('NFC')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/(\.git)+$/i, '')
    .slice(0, 100)
}

export function nameProblem(name: string): string | null {
  const n = name.trim()
  if (!n) return t('err.noName')
  if (n.length > 100) return t('publish.err.long')
  if (!/^[A-Za-z0-9._-]+$/.test(n)) return t('publish.err.chars')
  if (n.startsWith('-')) return t('name.err.dash')
  if (n === '.' || n === '..' || /\.git$/i.test(n)) return t('publish.err.name')
  return null
}

export function fullName(d: Pick<PublishDraft, 'owner' | 'name'>): string {
  return d.owner ? `${d.owner}/${d.name.trim()}` : d.name.trim()
}

/** `gh repo create … --source . --remote origin --push` — the same argv is shown and run. */
export function createArgs(d: PublishDraft): string[] {
  const p = nameProblem(d.name)
  if (p) throw new Error(p)
  if (d.owner && !/^[A-Za-z0-9][\w-]*$/.test(d.owner)) throw new Error(t('publish.err.owner'))
  const text = d.description.replace(/\s+/g, ' ').trim()
  return [
    'repo',
    'create',
    fullName(d),
    d.visibility === 'public' ? '--public' : '--private',
    '--source',
    '.',
    '--remote',
    'origin',
    '--push',
    ...(text ? [`--description=${text}`] : [])
  ]
}

export function localEmailArgs(email: string): string[] {
  return ['config', '--local', 'user.email', email]
}

/** 「주소로 잇기」: an address git can push to, without a token in it (it would stay in .git/config). */
export function urlProblem(url: string): string | null {
  const u = url.trim()
  if (!u) return t('publish.err.noUrl')
  if (!looksCloneable(u)) return t('publish.err.url')
  if (hasCredential(u)) return t('publish.err.credential')
  return null
}

export function remoteAddArgs(url: string): string[] {
  const p = urlProblem(url)
  if (p) throw new Error(p)
  return ['remote', 'add', 'origin', url.trim()]
}

export function connectPushArgs(branch: string): string[] {
  return ['push', '-u', '--progress', 'origin', branch]
}

/** gh's 「Name already exists on this account」: back to the name field. */
export function nameTaken(stderr: string): boolean {
  return /name already exists/i.test(stderr)
}

export const isNoreply = (email: string | undefined): boolean => !!email && /@users\.noreply\.github\.com$/i.test(email.trim())

/**
 * The noreply address to offer for a public repository, or null: not logged in · the commits already
 * use one · the address comes from the environment (git config would not change it).
 */
export function offerNoreply(d: Pick<PublishDraft, 'visibility'>, email: string | undefined, from: string | undefined, user: GhUser | undefined): string | null {
  if (d.visibility !== 'public' || !user || from === 'env' || isNoreply(email)) return null
  return noreplyEmail(user)
}

/** What the sheet needs to know about a repository before it goes up. */
export interface PublishInfo {
  orgs: string[]
  /** Addresses already in the commits that would go up (author · committer), noreply ones left out */
  emails: string[]
  commits: number
}

/** `git log --format=%ae%n%ce` → the addresses a public repository would show. */
export function exposedEmails(out: string): string[] {
  return [...new Set(out.split('\n').map((l) => l.trim()).filter((e) => e && !isNoreply(e) && e.toLowerCase() !== 'noreply@github.com'))]
}

export type PublishResult =
  | { ok: true; url?: string }
  /** taken = the name exists · remote = the repository is there but the push failed (origin is set) */
  | { ok: false; error: string; why?: 'taken' | 'remote' | 'auth' | 'login' | 'commit' | 'canceled'; stderr?: string; code?: number | null }
