// Row → SVG primitives. Pure: takes graph tokens, returns path strings and a dot description.
// The component only maps these to <path>/<circle>; no geometry lives in components.
import type { GraphMarks, GraphTokens } from '../theme/types'
import { NONE, type LayoutRow } from './layout'

export interface PathPrim {
  d: string
  color: string
  dashed: boolean
}

export type DotPrim =
  | { kind: 'circle'; cx: number; cy: number; r: number; fill: string; stroke?: string; sw?: number; dash?: string; opacity?: number; cls?: string }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; rx: number; fill: string }
  | { kind: 'path'; d: string; fill: string; stroke?: string; sw?: number; cls?: string }

export interface RowPrims {
  paths: PathPrim[]
  dots: DotPrim[]
}

export interface DotFlags {
  merge: boolean
  head: boolean
  wip: boolean
  stash?: boolean
  /** A tag points here */
  tag?: boolean
}

/** Pre-brand shapes: lane dot + accent ring for HEAD, tags unmarked. */
export const PLAIN_MARKS: GraphMarks = { head: 'ring', tag: 'plain' }

const r1 = (n: number) => Math.round(n * 100) / 100

/** Four-point star (별자리). k = waist (smaller = sharper). */
export function starPath(x: number, y: number, r: number, k: number): string {
  const a = r1(r * k)
  return `M${x} ${r1(y - r)}Q${r1(x + a)} ${r1(y - a)} ${r1(x + r)} ${y}Q${r1(x + a)} ${r1(y + a)} ${x} ${r1(y + r)}Q${r1(x - a)} ${r1(y + a)} ${r1(x - r)} ${y}Q${r1(x - a)} ${r1(y - a)} ${x} ${r1(y - r)}Z`
}

/** A thin four-point star with straight edges, turned by `turn` (radians): the short rays of the polestar. */
export function rayPath(x: number, y: number, r: number, k: number, turn: number): string {
  const pts: string[] = []
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 ? r * k : r
    const a = turn + (i * Math.PI) / 4 - Math.PI / 2
    pts.push(`${r1(x + rr * Math.cos(a))} ${r1(y + rr * Math.sin(a))}`)
  }
  return `M${pts.join('L')}Z`
}

/** ids of the two gradients the polestar is filled with (CommitList draws them once, styles.css colours them). */
export const POLE_HALO = 'pole-halo'
export const POLE_BODY = 'pole-body'
/** How far the light reaches past the star, and where its even part ends (0–1 of the halo's radius). */
export const POLE_SPREAD = 6
export const POLE_HALO_FLAT = 0.26

/** Left/right padding of the graph column (v2: round(lane * .75) + 2). */
export function graphPad(g: GraphTokens): number {
  return Math.round(g.lane * 0.75) + 2
}

export function laneX(g: GraphTokens, lane: number): number {
  return graphPad(g) + lane * g.lane
}

export function graphWidth(g: GraphTokens, lanes: number): number {
  return graphPad(g) * 2 + Math.max(0, lanes - 1) * g.lane
}

/** True when the dot of `lane` does not fit in a graph column this wide. */
export function isCut(g: GraphTokens, width: number, lane: number): boolean {
  return laneX(g, lane) + g.dot + g.lw > width
}

export function colorVar(color: number, laneCount: number): string {
  if (color < 0 || laneCount <= 0) return 'var(--mute)'
  return `var(--l${color % laneCount})`
}

/** One edge segment between (x1,y1) and (x2,y2). kind tells which end is at the dot. */
export function segment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  kind: 'pass' | 'in' | 'out',
  g: GraphTokens
): string {
  if (x1 === x2) return `M${x1} ${y1}V${y2}`
  if (g.edge === 'straight') return `M${x1} ${y1}L${x2} ${y2}`
  if (g.edge === 'curve') {
    const m = (y1 + y2) / 2
    return `M${x1} ${y1}C${x1} ${m} ${x2} ${m} ${x2} ${y2}`
  }
  // 'round': leave/enter the dot horizontally, bend with radius r, run vertically in the lane.
  const s = Math.sign(x2 - x1)
  const r = Math.min(g.radius, Math.abs(x2 - x1), Math.abs(y2 - y1))
  if (kind === 'out') return `M${x1} ${y1}H${x2 - s * r}Q${x2} ${y1} ${x2} ${y1 + r}V${y2}`
  return `M${x1} ${y1}V${y2 - r}Q${x1} ${y2} ${x1 + s * r} ${y2}H${x2}`
}

export function rowPrims(row: LayoutRow, flags: DotFlags, g: GraphTokens, laneCount: number, marks: GraphMarks = PLAIN_MARKS): RowPrims {
  const top = 0
  const bot = g.rh
  const y = g.rh / 2
  const cx = laneX(g, row.col)
  const paths: PathPrim[] = []
  const dashed = flags.wip || !!flags.stash

  for (let i = 0; i < row.pass.length; i++) {
    if (row.pass[i] === NONE) continue
    const x = laneX(g, i)
    paths.push({ d: `M${x} ${top}V${bot}`, color: colorVar(row.pass[i], laneCount), dashed: false })
  }
  for (const e of row.ins) {
    paths.push({ d: segment(laneX(g, e.lane), top, cx, y, 'in', g), color: colorVar(e.color, laneCount), dashed })
  }
  for (const e of row.outs) {
    paths.push({ d: segment(cx, y, laneX(g, e.lane), bot, 'out', g), color: colorVar(e.color, laneCount), dashed })
  }

  return { paths, dots: dotPrims(cx, y, flags, colorVar(row.color, laneCount), g, marks) }
}

export function dotPrims(cx: number, cy: number, f: DotFlags, color: string, g: GraphTokens, marks: GraphMarks = PLAIN_MARKS): DotPrim[] {
  const d = g.dot
  const thin = g.lw * 0.75
  if (f.wip) {
    return [{ kind: 'circle', cx, cy, r: d + 0.5, fill: 'var(--dot-bg)', stroke: 'var(--mute)', sw: thin, dash: `${thin * 1.5} ${thin * 1.35}` }]
  }
  if (f.stash) {
    const h = 2 * d - 1
    return [{ kind: 'rect', x: cx - d + 0.5, y: cy - d + 0.5, w: h, h, rx: thin, fill: 'var(--mute)' }]
  }
  // 별자리: HEAD = the polestar — a blue star with a white-hot centre, white light around it and four short
  // rays between its points (결정 2026-12-19; colours --pole-*). No ring. The light stays inside the row.
  if (f.head && marks.head === 'polestar') {
    const R = d + g.headGap
    return [
      // cls: motion.css lets the star settle in when HEAD moves, the light breathe and the rays twinkle
      { kind: 'circle', cx, cy, r: R + POLE_SPREAD, fill: `url(#${POLE_HALO})`, cls: 'pole-glow' },
      { kind: 'path', d: rayPath(cx, cy, r1(R * 0.95), 0.22, Math.PI / 4), fill: 'var(--pole-ray)', cls: 'pole-ray' },
      { kind: 'path', d: starPath(cx, cy, R + 1.5, 0.25), fill: `url(#${POLE_BODY})`, stroke: 'var(--pole-rim)', sw: 1, cls: 'pole' }
    ]
  }
  // 별자리: a tagged commit is a bright star in its lane colour (a merge keeps its hollow ring around it).
  if (f.tag && marks.tag === 'star') {
    const R = r1(d * 1.6)
    return f.merge
      ? [
          { kind: 'circle', cx, cy, r: R, fill: 'var(--dot-bg)', stroke: color, sw: thin },
          { kind: 'path', d: starPath(cx, cy, r1(d * 1.25), 0.3), fill: color }
        ]
      : [{ kind: 'path', d: starPath(cx, cy, R, 0.3), fill: color, stroke: 'var(--dot-bg)', sw: thin }]
  }
  const out: DotPrim[] = []
  if (g.dots === 'v1') {
    out.push(
      f.merge
        ? { kind: 'circle', cx, cy, r: d - 1, fill: color }
        : { kind: 'circle', cx, cy, r: d + 1, fill: 'var(--dot-bg)', stroke: color, sw: g.lw }
    )
  } else {
    out.push(
      f.merge
        ? { kind: 'circle', cx, cy, r: d, fill: 'var(--dot-bg)', stroke: color, sw: g.lw }
        : { kind: 'circle', cx, cy, r: d, fill: color }
    )
  }
  if (f.head) out.push({ kind: 'circle', cx, cy, r: d + g.headGap, fill: 'none', stroke: 'var(--acc)', sw: thin })
  return out
}
