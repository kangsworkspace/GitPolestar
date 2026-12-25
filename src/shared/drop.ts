// 이름표 · 별 끌어 놓기 (M5 · 12-24) — pure part. A branch dropped on another offers Merge (default) or
// Rebase. The dragged branch is merged into the one it is dropped on; a branch that is not checked out
// is switched to first. Rebase only ever moves the branch you are on.
import type { WriteAction } from './commands'

export interface DropRef {
  kind: 'local' | 'remote' | 'tag' | 'head'
  name: string
  /** The label of the checked-out branch */
  head?: boolean
}

export interface DropPair {
  /** The checked-out branch (what changes) */
  head: string
  /** The other branch (merged in / rebased onto) */
  other: string
  /** `head` is not checked out yet: switch to it first */
  switch?: true
}

/** null = this drop does nothing (same label, a tag, neither is the current branch, detached HEAD). */
export function dropPair(src: DropRef, dst: DropRef, headBranch: string | undefined): DropPair | null {
  if (!headBranch) return null
  if (src.kind === 'tag' || dst.kind === 'tag') return null
  const isHead = (r: DropRef) => !!r.head || (r.kind === 'local' && r.name === headBranch) || (r.kind === 'head' && r.name === headBranch)
  const a = isHead(src)
  const b = isHead(dst)
  if (a === b) return null
  const other = a ? dst.name : src.name
  if (!other || other === headBranch) return null
  return { head: headBranch, other }
}

/** 「dragged → dropped on」 where the target is a local branch that is not checked out. null = not that case. */
export function mergeInto(src: DropRef, dst: DropRef, headBranch: string | undefined): DropPair | null {
  if (dst.kind !== 'local' || dst.head || dst.name === headBranch) return null
  // A detached HEAD's label has no name to merge once we are elsewhere.
  if (src.kind === 'tag' || src.kind === 'head' || (src.kind === 'local' && src.name === dst.name)) return null
  return { head: dst.name, other: src.name, switch: true }
}

/** The merges a drop offers: the way it was dragged first, then the one that stays on the current branch. */
export function dropMerges(src: DropRef, dst: DropRef, headBranch: string | undefined): DropPair[] {
  return [mergeInto(src, dst, headBranch), dropPair(src, dst, headBranch)].filter((p) => p !== null)
}

/** The branches a star at a tip stands for, the one to use first: the current one · local · remote. */
export function tipRefs<T extends DropRef>(refs: readonly T[]): T[] {
  const rank = (r: DropRef) => (r.head ? 0 : r.kind === 'local' ? 1 : 2)
  return refs.filter((r) => r.kind === 'local' || r.kind === 'remote').sort((a, b) => rank(a) - rank(b))
}

export function dropActions(p: DropPair): { merge: WriteAction; rebase: WriteAction } {
  return {
    merge: { kind: 'merge', name: p.other, into: p.head },
    rebase: { kind: 'rebase', onto: p.other, branch: p.head }
  }
}
