// What the graph shows around a git action (12-16): which commits just came from a remote (they light up),
// where the polestar flies, and what a button would change (the faint preview). Pure — test/sky.test.ts.
import type { Commit, RefList, WorkStatus } from '@shared/types'
import { parseTrack } from './format'
import { pushRemote } from './actions'
import { WIP } from './rows'

/** Commits that light up one after another; older ones light with the first. */
const LIT_STEPS = 12

/**
 * Commits that came from a remote since the last read: not in the list before, and reached from a remote
 * branch through other new ones. A commit made here is on no remote branch yet, so it is not one of them.
 * → hash → step: the oldest lights first.
 */
export function arrivals(list: readonly Commit[], known: ReadonlyMap<string, number>, refs: RefList | undefined): Map<string, number> {
  const steps = new Map<string, number>()
  if (!known.size || !refs) return steps
  const fresh = new Map<string, Commit>()
  for (const c of list) if (c.hash !== WIP && !c.stash && !known.has(c.hash)) fresh.set(c.hash, c)
  const todo = refs.refs.filter((r) => r.kind === 'remote').map((r) => r.target)
  const came = new Set<string>()
  while (todo.length) {
    const h = todo.pop()!
    const c = fresh.get(h)
    if (!c || came.has(h)) continue
    came.add(h)
    todo.push(...c.parents)
  }
  const order = list.filter((c) => came.has(c.hash))
  const n = Math.min(order.length, LIT_STEPS)
  order.forEach((c, i) => steps.set(c.hash, Math.max(0, n - 1 - i)))
  return steps
}

export interface Point {
  x: number
  y: number
}

/**
 * The polestar's way from its old row to the new one: a shallow arc to the right of the lanes. Ends that
 * are scrolled away are cut to just outside the window. null = nothing to see.
 */
export function flightPath(from: Point, to: Point, view: { top: number; height: number; row: number; lane: number }): string | null {
  const lo = view.top - view.row
  const hi = view.top + view.height + view.row
  if ((from.y < lo && to.y < lo) || (from.y > hi && to.y > hi)) return null
  if (from.x === to.x && from.y === to.y) return null
  const cut = (y: number) => Math.max(lo, Math.min(hi, y))
  const y1 = cut(from.y)
  const y2 = cut(to.y)
  const bend = Math.min(view.lane * 2.5, Math.abs(y2 - y1) / 3)
  return `M${from.x} ${y1}Q${Math.max(from.x, to.x) + bend} ${(y1 + y2) / 2} ${to.x} ${y2}`
}

const r1 = (n: number) => Math.round(n * 10) / 10

/**
 * 드래그로 병합 (12-24): the line from one star to another (or to the pointer), as a constellation is drawn —
 * thin, with small stars on it. It ends `trim` short of each centre. The more upright it is the more it bows
 * to the right, so it does not lie on the lane both stars may share. null = too close to draw.
 */
export function joinLine(a: Point, b: Point, o: { lane: number; trim: [number, number] }): { d: string; stars: Point[] } | null {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const len = Math.hypot(dx, dy)
  if (len <= o.trim[0] + o.trim[1]) return null
  const bow = Math.min(o.lane * 2.5, Math.abs(dy) / 3) * (Math.abs(dy) / len)
  const c = { x: (a.x + b.x) / 2 + bow * 2, y: (a.y + b.y) / 2 }
  // Shorten from both ends toward the control point: the line leaves each star the way it curves.
  const from = (p: Point, trim: number): Point => {
    const l = Math.hypot(c.x - p.x, c.y - p.y)
    return { x: p.x + ((c.x - p.x) * trim) / l, y: p.y + ((c.y - p.y) * trim) / l }
  }
  const [s, e] = [from(a, o.trim[0]), from(b, o.trim[1])]
  const on = (t: number): Point => {
    const [u, v, w] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t]
    return { x: r1(u * s.x + v * c.x + w * e.x), y: r1(u * s.y + v * c.y + w * e.y) }
  }
  const n = Math.min(5, Math.floor(len / (o.lane * 3)))
  // Not evenly spaced: every other one sits a little further along.
  const stars = Array.from({ length: n }, (_, i) => on((i + 1 + (i % 2 ? 0.18 : -0.12)) / (n + 1)))
  return { d: `M${r1(s.x)} ${r1(s.y)}Q${r1(c.x)} ${r1(c.y)} ${r1(e.x)} ${r1(e.y)}`, stars }
}

/** The button under the pointer whose result the graph can show. */
export type Hint = 'commit' | 'amend' | 'push' | 'pull'

export interface Foresee {
  /** Where the label (and the star) would be */
  row: string
  star: boolean
  chip?: { name: string; kind: 'head' | 'remote' }
  /** The message the row would have */
  text?: string
  /** Files that would still be uncommitted (the 「작업 중」 row stays) */
  rest?: number
  /** Where they are now: that label — and star — fades */
  from?: { row: string; chip: string; star: boolean }
}

export interface ForeseeView {
  refs?: RefList
  status?: WorkStatus
  wip: boolean
  index: ReadonlyMap<string, number>
  draft: { summary: string }
}

/** What the graph would look like after it; null = it can't be known (or nothing would move). */
export function foresee(v: ForeseeView, hint: Hint | null): Foresee | null {
  const head = v.refs?.head
  if (!hint || !v.refs || !head) return null
  const text = v.draft.summary.trim()
  if (hint === 'amend') return head.hash && text ? { row: head.hash, star: false, text } : null
  const label = { name: head.branch ?? 'HEAD', kind: 'head' as const }
  const leaving = head.hash ? { row: head.hash, chip: head.branch ? `refs/heads/${head.branch}` : 'HEAD', star: true } : undefined
  if (hint === 'commit') {
    if (!v.wip || !text) return null
    const rest = (v.status?.files ?? []).filter((f) => f.kind !== 'ignored' && f.y !== '.').length
    return { row: WIP, star: true, chip: label, text, rest, from: leaving }
  }
  if (!head.branch || !head.hash) return null
  const local = v.refs.refs.find((r) => r.kind === 'local' && r.name === head.branch)
  const up = local?.upstream ? v.refs.refs.find((r) => r.kind === 'remote' && r.name === local.upstream) : undefined
  const { ahead, behind } = parseTrack(local?.track)
  if (hint === 'push') {
    // Refused as it is (the remote has commits this branch hasn't), or already there.
    if (behind || up?.target === head.hash) return null
    const name = local?.upstream ?? `${pushRemote(v, head.branch)}/${head.branch}`
    return { row: head.hash, star: false, chip: { name, kind: 'remote' }, from: up && { row: up.target, chip: up.full, star: false } }
  }
  // Pull is --ff-only: with own commits it stops, and what isn't fetched yet can't be shown.
  if (!up || ahead || !behind || !v.index.has(up.target)) return null
  return { row: up.target, star: true, chip: label, from: leaving }
}
