// Per-repository rules (M4b, 설정 › 저장소). They live in the app's settings file, keyed by the
// repository root — nothing is ever written into the repository. Pure: the main process blocks with
// the same function the window uses to show the lock, so the two never disagree.
import { commandFor, type WriteAction } from './commands'
import { t } from './i18n'
import type { RepoRules } from './types'

/** Choices for 「자동 fetch」 per repository; undefined = the app default (저장소 메뉴). */
export const FETCH_CHOICES = [0, 5, 15, 30] as const

/** Does `branch` match a protected pattern? Patterns are names, `*` matches within one level. */
export function isProtected(rules: RepoRules | undefined, branch: string | null | undefined): boolean {
  if (!branch || !rules?.protect?.length) return false
  return rules.protect.some((p) => {
    const pat = p.trim()
    if (!pat) return false
    if (!pat.includes('*')) return pat === branch
    const re = new RegExp('^' + pat.split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$')
    return re.test(branch)
  })
}

/** Clean a typed list: one name per line or comma, trimmed, no duplicates. */
export function parseProtect(text: string): string[] {
  return [...new Set(text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean))]
}

/**
 * Forbidden by a rule: the reason, or null. Forbidden actions run nothing (「실행 안 함」).
 * - push 금지 → push · 원격 삭제 · 강제 push 도
 * - 강제 push 금지 → 강제 push
 * - 보호 브랜치 → 그 브랜치로의 강제 push · 원격에서 지우기
 */
export function ruleBlock(a: WriteAction | null, rules: RepoRules | undefined): string | null {
  if (!a || !rules) return null
  let rule: string | undefined
  try {
    rule = commandFor(a).rule
  } catch {
    return null
  }
  if (!rule) return null
  if (rules.push === false) return rule === 'forcePush' ? t('rule.noForcePush') : t('rule.noPush')
  if (rule === 'forcePush' && rules.forcePush === false) return t('rule.noForcePush')
  if ((a.kind === 'push-force' || a.kind === 'push-delete') && isProtected(rules, a.branch)) return t('rule.protected', { branch: a.branch })
  return null
}

/** Writes that change the current branch's history — on a protected branch they ask first. */
const ON_BRANCH = new Set(['commit', 'reset', 'rebase', 'rebase-i', 'merge', 'cherry-pick', 'revert', 'pull'])

/** The extra sentence of the confirm band on a protected branch, or null. */
export function protectNote(a: WriteAction, branch: string | null | undefined, rules: RepoRules | undefined): string | null {
  if (!ON_BRANCH.has(a.kind) || !isProtected(rules, branch)) return null
  if (a.kind === 'pull' && a.mode === 'ff-only') return null
  return t('rule.protectedNote', { branch: branch ?? '' })
}

/** Minutes between automatic fetches for this repository (0 = off). */
export function fetchMinutes(rules: RepoRules | undefined, appDefault: number): number {
  const m = rules?.autoFetch
  return typeof m === 'number' && m >= 0 ? m : appDefault
}

/** Is an automatic fetch due? `last` = when this repository was last fetched (or opened). */
export function fetchDue(last: number, minutes: number, now: number): boolean {
  return minutes > 0 && now - last >= minutes * 60_000
}
