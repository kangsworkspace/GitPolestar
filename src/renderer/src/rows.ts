// Display rows = git's commits + the 「작업 중」 row on top + one grey row per stash.
// Pure functions (tested in test/rows.test.ts).
import { t } from '@shared/i18n'
import type { Commit, StashEntry, WorkStatus } from '@shared/types'
import { stashTitle } from '@shared/stash'
import type { LayoutInput } from './graph/layout'

export const WIP = 'WIP'

export function wipCommit(head: string | undefined, st: WorkStatus): Commit {
  return {
    hash: WIP,
    parents: head ? [head] : [],
    author: '',
    email: '',
    time: Math.floor(Date.now() / 1000),
    refs: [],
    subject: t('list.wip', { n: st.files.filter((f) => f.kind !== 'ignored').length })
  }
}

export function hasWip(st: WorkStatus | undefined): boolean {
  return !!st && st.files.some((f) => f.kind !== 'ignored')
}

/** A stash as a row: drawn like 「작업 중」 (grey, dashed) hanging off the commit it was made on. */
export function stashCommit(s: StashEntry): Commit {
  return {
    hash: s.hash,
    parents: s.base ? [s.base] : [],
    author: '',
    email: '',
    time: s.time,
    refs: [],
    subject: stashTitle(s),
    stash: s.ref
  }
}

/**
 * Put each stash right above the commit it was made on (a stash has no children, so this keeps
 * the topological order). `placed` collects stashes already shown, so a later page doesn't add
 * them twice. Stashes whose base isn't in `commits` wait for a later page; on the last one (`end`)
 * those left were made on a commit no branch has any more (amended · deleted): they stand alone, by date.
 */
export function insertStashes(commits: readonly Commit[], stashes: readonly StashEntry[], placed: Set<string>, end = false): Commit[] {
  if (!stashes.length) return commits.slice()
  const byBase = new Map<string, StashEntry[]>()
  for (const s of stashes) {
    if (placed.has(s.hash) || !s.base) continue
    const arr = byBase.get(s.base)
    if (arr) arr.push(s)
    else byBase.set(s.base, [s])
  }
  if (!byBase.size) return commits.slice()
  const known = new Set(end ? commits.map((c) => c.hash) : [])
  const alone = end ? [...byBase].flatMap(([base, s]) => (known.has(base) ? [] : s)).sort((a, b) => b.time - a.time) : []
  const out: Commit[] = []
  const putAlone = (before: number) => {
    while (alone.length && alone[0].time >= before) {
      const s = alone.shift()!
      out.push({ ...stashCommit(s), parents: [] })
      placed.add(s.hash)
    }
  }
  for (const c of commits) {
    putAlone(c.time)
    const here = byBase.get(c.hash)
    if (here) {
      for (const s of here) {
        out.push(stashCommit(s))
        placed.add(s.hash)
      }
    }
    out.push(c)
  }
  putAlone(-Infinity)
  return out
}

/** Stashes the graph shows (「그래프에서 숨기기」). */
export const shownStashes = (stashes: readonly StashEntry[] | undefined, hidden: readonly string[] | undefined): StashEntry[] =>
  (stashes ?? []).filter((s) => !hidden?.includes(s.hash))

/** Full display list for a fresh read. */
export function compose(
  commits: readonly Commit[],
  stashes: readonly StashEntry[],
  status: WorkStatus | undefined,
  head: string | undefined,
  end = false
): { list: Commit[]; wip: boolean; placed: Set<string> } {
  const placed = new Set<string>()
  const body = insertStashes(commits, stashes, placed, end)
  const wip = hasWip(status)
  return { list: wip ? [wipCommit(head, status!), ...body] : body, wip, placed }
}

/** WIP and stash rows are muted in the layout (grey dot, dashed edges, real colour handed down). */
export function toInput(c: Commit, isWip: boolean): LayoutInput {
  return { hash: c.hash, parents: c.parents, wip: isWip || !!c.stash }
}

/**
 * Rows that are ancestors of `hash` (inclusive), within what is loaded — 2판: hovering a label
 * dims everything else. Returns a mask indexed like `list`.
 */
export function ancestorMask(list: readonly Commit[], index: ReadonlyMap<string, number>, hash: string): Uint8Array {
  const mask = new Uint8Array(list.length)
  const start = index.get(hash)
  if (start === undefined) return mask
  const stack = [start]
  while (stack.length) {
    const i = stack.pop()!
    if (mask[i]) continue
    mask[i] = 1
    for (const p of list[i].parents) {
      const j = index.get(p)
      if (j !== undefined && !mask[j]) stack.push(j)
    }
  }
  return mask
}
