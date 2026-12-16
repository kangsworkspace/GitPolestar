// 이름표 끌어 놓기 (M5) — pure part. A label dropped on another label offers Merge (default) or
// Rebase. Both change the branch you are on, so one of the two labels must be it (HEAD's branch);
// the other one is what gets merged in / rebased onto.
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

export function dropActions(p: DropPair): { merge: WriteAction; rebase: WriteAction } {
  return {
    merge: { kind: 'merge', name: p.other, into: p.head },
    rebase: { kind: 'rebase', onto: p.other, branch: p.head }
  }
}
