// Which write a button means in the current repository state. Pure (tested in test/actions.test.ts).
import { commandLines, type WriteAction } from '@shared/commands'
import { formatCommand } from '@shared/gitParse'
import { ruleBlock } from '@shared/rules'
import type { BranchRef, Ref, RefList, RepoRules, WorkStatus, Worktree } from '@shared/types'

export interface RepoView {
  refs?: RefList
  status?: WorkStatus
}

/** Remote to push the current branch to: remote.pushDefault · branch.pushRemote (a fork), its upstream's remote, else origin, else the first one. */
export function pushRemote(v: RepoView, branch: string): string | undefined {
  const br = v.refs?.refs.find((r) => r.kind === 'local' && r.name === branch)
  // 「.」 = it follows a branch of this repository: pushing there would say done and send nothing.
  const to = br?.pushRemote ?? br?.upstreamRemote
  if (to && to !== '.') return to
  const rs = v.refs?.remotes ?? []
  return rs.includes('origin') ? 'origin' : rs[0]
}

/** Follows a branch of some remote (not one here, not nothing) */
export const followsRemote = (br: BranchRef | undefined): boolean => !!br?.upstream && br.upstreamRemote !== '.'

export function pushAction(v: RepoView): WriteAction | null {
  const branch = v.refs?.head.branch
  if (!branch || v.refs?.head.detached) return null
  const remote = pushRemote(v, branch)
  if (!remote) return null
  const br = v.refs?.refs.find((r) => r.kind === 'local' && r.name === branch)
  return { kind: 'push', remote, branch, setUpstream: !followsRemote(br) }
}

/**
 * Double-clicking a label (2판): a local branch switches to it; a remote branch switches to the
 * local branch of the same name, creating it with tracking if there is none.
 */
export function switchAction(v: RepoView, ref: { kind: string; name: string }): WriteAction | null {
  const refs = v.refs
  if (!refs) return null
  if (ref.kind === 'local') return refs.head.branch === ref.name ? null : { kind: 'switch', name: ref.name }
  if (ref.kind === 'remote') {
    const remote = refs.remotes?.find((r) => ref.name.startsWith(r + '/'))
    const local = remote ? ref.name.slice(remote.length + 1) : ref.name.split('/').slice(1).join('/')
    if (!local) return null
    if (refs.refs.some((r) => r.kind === 'local' && r.name === local)) {
      return refs.head.branch === local ? null : { kind: 'switch', name: local }
    }
    return { kind: 'switch-track', name: local, remoteRef: ref.name }
  }
  return null
}

/**
 * The other folder that has this branch checked out (for a remote branch: its local one). git lets a
 * branch be checked out only once, so going to it means going to that folder.
 */
export function worktreeOf(v: RepoView, ref: { kind: string; name: string }): Worktree | undefined {
  const a = switchAction(v, ref)
  return a?.kind === 'switch' ? v.refs?.worktrees?.find((w) => w.branch === a.name) : undefined
}

type Named = { kind: string; name: string }
/** What a double click on a commit row does: go to its branch · choose one · ask about the commit · nothing. */
export type RowCheckout = { do: 'switch'; ref: Named } | { do: 'pick'; refs: Named[] } | { do: 'ask' } | { do: 'none' }

/**
 * Double-clicking a commit row. Branches of the row: its local ones, and remote ones that have no
 * local branch yet (switching makes it). No such branch → ask; HEAD is never detached silently.
 */
export function rowCheckout(v: RepoView, hash: string, row: Ref[]): RowCheckout {
  const refs = v.refs
  if (!refs) return { do: 'none' }
  const fresh = (r: Ref) => r.kind === 'remote' && !r.name.endsWith('/HEAD') && switchAction(v, r)?.kind === 'switch-track'
  const here = row.filter((r) => r.kind === 'local' || fresh(r)).map(({ kind, name }): Named => ({ kind, name }))
  if (here.length > 1) return { do: 'pick', refs: here }
  if (here.length === 1) return switchAction(v, here[0]) ? { do: 'switch', ref: here[0] } : { do: 'none' }
  return refs.head.detached && refs.head.hash === hash ? { do: 'none' } : { do: 'ask' }
}

export function isUnborn(v: RepoView): boolean {
  return !!v.refs && !v.refs.head.hash
}

/** 「git push origin main」 — the command line preview; placeholders where input is still missing. */
export function preview(a: WriteAction | null, fallback?: string[]): string {
  if (a) {
    try {
      return commandLines(a).map((x) => formatCommand(x)).join('  →  ')
    } catch {
      /* fall through */
    }
  }
  return fallback ? formatCommand(fallback) : ''
}

/** Is this action forbidden by a repository rule (plan 「저장소별 금지 설정」)? Same function as the main process. */
export function blockedBy(a: WriteAction | null, rules: RepoRules | undefined): string | null {
  return ruleBlock(a, rules)
}
