// Stash words and numbers both sides use. Pure (tested in test/stash.test.ts).
import type { StashEntry, StatusFile, WorkStatus } from './types'

export const STASH_REF = /^stash@\{(\d+)\}$/

/** git named it (no message was given): 「WIP on main: abc1234 subject」. */
export const isUnnamed = (s: Pick<StashEntry, 'raw'>): boolean => /^WIP on /.test(s.raw)

/** What a stash is called on screen: its message, or git's own line when it has none. */
export const stashTitle = (s: StashEntry): string => (isUnnamed(s) ? s.raw : s.message || s.ref)

/** `git stash store`: puts a stash commit back on top of the list under this line. */
export const storeLine = (s: { hash: string; message: string }): string[] => ['stash', 'store', '-m', s.message, s.hash]

/** A new name keeps the 「On main: 」 git writes in front, so the branch is still known. */
export const renamed = (s: StashEntry, name: string): string => `On ${s.branch ?? '(no branch)'}: ${name.trim()}`

/** stash@{n} once one more stash lies on top of it. */
export const pushedDown = (ref = 'stash@{0}'): string => `stash@{${Number(STASH_REF.exec(ref)?.[1] ?? 0) + 1}}`

/** The name of a stash of some files: 「pay.ts」 · 「pay.ts +2」. */
export function filesName(paths: string[]): string {
  const first = paths[0]?.split('/').pop() ?? ''
  return paths.length > 1 ? `${first} +${paths.length - 1}` : first
}

/** What git will call a stash made now without a message — for the empty message box. */
export function nextName(head: { branch?: string; hash?: string } | undefined, subject: string | undefined): string {
  return `WIP on ${head?.branch ?? '(no branch)'}: ${[head?.hash?.slice(0, 7), subject].filter(Boolean).join(' ')}`
}

/**
 * Must the staged state step aside while these files are stashed? When others are staged (git would take
 * them too), and for a staged rename · deletion: git no longer knows the old name, stashes, then fails.
 * Also for a file only announced (`git add -N`): git refuses it, and once the index stepped aside it is a new file.
 */
export function needsAside(st: WorkStatus | undefined, paths: string[]): boolean {
  return (st?.files ?? []).some((f) =>
    f.kind !== 'untracked' && f.kind !== 'ignored' &&
    (f.x !== '.' ? !paths.includes(f.path) || !!f.from || f.x === 'D' : paths.includes(f.path) && /[AR]/.test(f.y))
  )
}

/**
 * Can this file be stashed alone? Not when it was staged under a name no commit has and then deleted: only the
 * index still has it, a stash of paths takes what is in the folder, and git would drop it on the way.
 */
export const canStash = (f: StatusFile): boolean => !(f.y === 'D' && /[ARC]/.test(f.x))

export interface StashParts {
  files: number
  untracked: number
  staged: number
  /** A staged file that was changed again: `git stash --staged` breaks on it (it stashes, then fails) */
  mixed: boolean
  /** git stashes nothing while files are in conflict */
  unmerged: boolean
}

export function stashParts(st: WorkStatus | undefined): StashParts {
  const files = (st?.files ?? []).filter((f) => f.kind !== 'ignored')
  const staged = files.filter((f) => f.kind !== 'untracked' && f.kind !== 'unmerged' && f.x !== '.')
  return {
    files: files.length,
    untracked: files.filter((f) => f.kind === 'untracked').length,
    staged: staged.length,
    mixed: staged.some((f) => f.y !== '.'),
    unmerged: files.some((f) => f.kind === 'unmerged')
  }
}
