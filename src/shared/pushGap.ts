// Push rejected (M5) — pure part. main/git/pushGap.ts counts; this decides which way the band offers.

import { t } from './i18n'

export interface PushGap {
  /** e.g. origin/feature/refund */
  remote: string
  /** The remote-tracking ref exists (else: fetch first) */
  known: boolean
  /** Remote-only commits that were on this branch before, or the same change (rebase · amend left them behind) */
  rewritten: number
  /** Remote-only commits from elsewhere (someone pushed) */
  theirs: number
  /** Local-only commits */
  mine: number
  /** Remote-only commits whose change is nowhere on this branch: a force push takes them off the remote. Others' first. */
  lost?: { hash: string; subject: string; author: string }[]
  lostCount?: number
}

/**
 * - `fetch`: the remote has commits this repository has not seen — read them first
 * - `pull`: someone else pushed — pull, then push again (the old way)
 * - `force`: only my old commits are there (I rebased) — force push with lease, or cancel; pull would mix them back in
 * - `terminal`: both — neither button is safe
 * - `none`: nothing remote-only (the remote moved back, or a hook refused) — retry
 */
export type PushWay = 'fetch' | 'pull' | 'force' | 'terminal' | 'none'

export function pushWay(g: PushGap | null | undefined, fetchFirst: boolean): PushWay {
  if (!g || !g.known || fetchFirst) return 'fetch'
  if (g.theirs && g.rewritten) return 'terminal'
  if (g.rewritten) return 'force'
  if (g.theirs) return 'pull'
  return 'none'
}

/** git said the remote has work we don't have at all (its tip is unknown here). */
export function needsFetch(stderr: string): boolean {
  return /\(fetch first\)|remote contains work that you do not/i.test(stderr)
}

export function shortRemoteBranch(remote: string, branch: string): string {
  return `${remote}/${branch}`
}

/**
 * The band's title in two parts: `core` (how many commits) is never cut, `rest` (the branch) gives way when the
 * window is narrow. The whole sentence is `gapWords`, in the tooltip.
 */
export function gapParts(g: PushGap, way: PushWay): { core: string; rest: string } {
  if (way === 'force') return { core: t('push.gapCore.force', { n: g.rewritten }), rest: t('push.gapRest.force', { remote: g.remote }) }
  if (way === 'terminal') return { core: t('push.gapCore.both', { n: g.theirs, old: g.rewritten }), rest: g.remote }
  if (way === 'pull') return { core: t('push.gapCore.pull', { n: g.theirs }), rest: g.remote }
  return { core: g.remote, rest: '' }
}

/** The band's fragment for each way. */
export function gapWords(g: PushGap, way: PushWay): string {
  if (way === 'force') return t('push.gap.force', { remote: g.remote, n: g.rewritten })
  if (way === 'terminal') return t('push.gap.both', { remote: g.remote, n: g.theirs, old: g.rewritten })
  if (way === 'pull') return t('push.gap.pull', { remote: g.remote, n: g.theirs })
  return g.remote
}
