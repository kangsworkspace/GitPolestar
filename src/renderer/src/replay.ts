// 바깥 작업 재생 (12-21): what changed in a repository while the app was not the one changing it —
// a commit, merge or push made in a terminal (often by an agent), or what an automatic fetch brought.
// The graph only ever showed the result. Here: two reads of the refs and the commit list → the things
// to show, one after another. Pure — test/replay.test.ts.
import type { MotionKind } from '@shared/motion'
import type { BranchRef, Commit, RefList } from '@shared/types'

export type ReplayKind = 'commit' | 'merge' | 'more' | 'branch' | 'delete' | 'tag' | 'rewind' | 'rewrite' | 'forward' | 'push' | 'switch' | 'stash' | 'pop'

export interface ReplayEvent {
  kind: ReplayKind
  /** The branch · remote branch · tag it is about */
  ref?: string
  refKind?: 'local' | 'remote' | 'tag'
  hash?: string
  subject?: string
  author?: string
  email?: string
  /** How many commits: the older ones of a long run (more) · rewritten · moved ahead */
  n?: number
}

/** The events of one repository, told together. */
export interface ReplayGroup {
  root: string
  events: ReplayEvent[]
}

/** Commits of one branch shown one by one; a longer run tells the older ones in one line. */
const MAX_EACH = 5
/** How far back 「is it an ancestor」 looks. */
const REACH_CAP = 5000

type Kind = 'local' | 'remote' | 'tag'
const kindOf = (r: BranchRef): Kind | null => (r.kind === 'local' || r.kind === 'remote' || r.kind === 'tag' ? r.kind : null)

/**
 * What to show for the step from `before` to `after`. `commits` is the list as it is now (newest
 * first), `known` the commits that were in it before.
 * Order: checkout → branches, the one that stopped earlier first (a side branch before the merge that
 * took it in; at the same commit the current one first) → remote branches → tags → what is gone → stash.
 */
export function replayEvents(before: RefList | undefined, after: RefList | undefined, commits: readonly Commit[], known: ReadonlySet<string> | ReadonlyMap<string, unknown>): ReplayEvent[] {
  if (!before || !after) return []
  const out: ReplayEvent[] = []
  const byHash = new Map(commits.map((c) => [c.hash, c]))
  const was = new Map(before.refs.map((r) => [r.full, r]))
  const now = new Map(after.refs.map((r) => [r.full, r]))
  /** Commits already told under another branch */
  const shown = new Set<string>()

  const reach = (from: string): Set<string> => {
    const seen = new Set<string>()
    const todo = [from]
    while (todo.length && seen.size < REACH_CAP) {
      const h = todo.pop()!
      const c = byHash.get(h)
      if (!c || seen.has(h)) continue
      seen.add(h)
      todo.push(...c.parents)
    }
    return seen
  }
  /** New commits reached from `tip` through new ones only, oldest first. */
  const fresh = (tip: string): Commit[] => {
    const got = new Set<string>()
    const todo = [tip]
    while (todo.length) {
      const h = todo.pop()!
      const c = byHash.get(h)
      if (!c || got.has(h) || known.has(h) || shown.has(h)) continue
      got.add(h)
      todo.push(...c.parents)
    }
    return commits.filter((c) => got.has(c.hash)).reverse()
  }
  const tell = (list: Commit[], ref: string, refKind: Kind) => {
    for (const c of list) shown.add(c.hash)
    const each = list.length > MAX_EACH ? list.slice(list.length - (MAX_EACH - 1)) : list
    if (each.length < list.length) out.push({ kind: 'more', ref, refKind, n: list.length - each.length })
    for (const c of each) out.push({ kind: c.parents.length > 1 ? 'merge' : 'commit', ref, refKind, hash: c.hash, subject: c.subject, author: c.author, email: c.email })
  }

  if (after.head.branch && after.head.branch !== before.head.branch) out.push({ kind: 'switch', ref: after.head.branch, refKind: 'local' })

  const locals = after.refs.filter((r) => r.kind === 'local')
  // `commits` is newest first: a later place = an older tip.
  const place = new Map(commits.map((c, i) => [c.hash, i]))
  const age = (r: BranchRef) => place.get(r.target) ?? -1
  const mine = (r: BranchRef) => (r.name === after.head.branch ? 0 : 1)
  for (const r of [...locals].sort((a, b) => age(b) - age(a) || mine(a) - mine(b))) {
    const old = was.get(r.full)
    if (old?.target === r.target) continue
    if (!old) {
      out.push({ kind: 'branch', ref: r.name, refKind: 'local' })
      tell(fresh(r.target), r.name, 'local')
      continue
    }
    const added = fresh(r.target)
    const ahead = reach(r.target)
    if (added.length && ahead.has(old.target)) tell(added, r.name, 'local')
    else if (added.length) {
      for (const c of added) shown.add(c.hash)
      out.push({ kind: 'rewrite', ref: r.name, refKind: 'local', n: added.length })
    } else if (ahead.has(old.target)) {
      const behind = reach(old.target)
      const n = [...ahead].filter((h) => !behind.has(h)).length
      if (n) out.push({ kind: 'forward', ref: r.name, refKind: 'local', n })
    } else out.push({ kind: 'rewind', ref: r.name, refKind: 'local' })
  }

  for (const r of after.refs) {
    if (r.kind !== 'remote' || r.name.endsWith('/HEAD') || was.get(r.full)?.target === r.target) continue
    if (known.has(r.target)) {
      // It came to where a local branch already was: that branch was pushed.
      const pushed = locals.some((l) => l.target === r.target && (l.upstream === r.name || r.name.endsWith(`/${l.name}`)))
      if (pushed) out.push({ kind: 'push', ref: r.name, refKind: 'remote' })
    } else tell(fresh(r.target), r.name, 'remote')
  }

  for (const r of after.refs) if (r.kind === 'tag' && !was.has(r.full)) out.push({ kind: 'tag', ref: r.name, refKind: 'tag' })

  for (const r of before.refs) {
    const k = kindOf(r)
    if (k && !r.name.endsWith('/HEAD') && !now.has(r.full)) out.push({ kind: 'delete', ref: r.name, refKind: k })
  }

  const stashed = (after.stashes?.length ?? 0) - (before.stashes?.length ?? 0)
  if (stashed) out.push({ kind: stashed > 0 ? 'stash' : 'pop' })
  return out
}

/** One more batch: it joins the last group when that is the same repository, else it is told after it. */
export function enqueue(groups: readonly ReplayGroup[], root: string, events: readonly ReplayEvent[]): readonly ReplayGroup[] {
  if (!events.length) return groups
  const last = groups[groups.length - 1]
  if (last?.root === root) return [...groups.slice(0, -1), { root, events: [...last.events, ...events] }]
  return [...groups, { root, events: [...events] }]
}

/** What gathered while the repositories were busy, as it is told: one group a repository, in the order of the tabs. */
export function inTabOrder(groups: readonly ReplayGroup[], tabs: readonly string[]): readonly ReplayGroup[] {
  const by = new Map<string, ReplayEvent[]>()
  for (const g of groups) by.set(g.root, [...(by.get(g.root) ?? []), ...g.events])
  const at = (root: string) => (tabs.indexOf(root) + 1 || tabs.length + 1)
  return [...by].map(([root, events]) => ({ root, events })).sort((a, b) => at(a.root) - at(b.root))
}

/** The constellation motion of each kind (null = the polestar itself: HEAD moved to another branch). */
export function motionOf(kind: ReplayKind): MotionKind | null {
  switch (kind) {
    case 'commit':
    case 'more':
      return 'commit'
    case 'rewind':
      return 'reset'
    case 'rewrite':
      return 'rebase'
    case 'forward':
      return 'pull'
    case 'switch':
      return null
    default:
      return kind
  }
}
