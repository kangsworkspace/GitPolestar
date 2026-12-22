// 꺼내기 목록 (결정 2026-12-22): Pop opens the stashes as a small constellation under its button, the newest
// chosen; pressing one takes it out, and its star flies to 바뀐 파일. Drawn by components/PopList.tsx · pop.css.
import { create } from 'zustand'

export interface Point {
  x: number
  y: number
}

interface PopListState {
  /** The repository whose list is open */
  root: string | null
  /** A stash that was just taken out: where its star was */
  out: { root: string; at: number; from: Point } | null
  open(root: string): void
  close(): void
  fly(root: string, from: Point): void
  landed(): void
}

export const usePopList = create<PopListState>((set) => ({
  root: null,
  out: null,
  open: (root) => set({ root }),
  close: () => set({ root: null }),
  fly: (root, from) => set({ out: { root, at: Date.now(), from } }),
  landed: () => set({ out: null })
}))

/** Where the star of row `i` stands in its column (0 … 1): a crooked line, the same every time. */
const PLACES = [0.5, 0.22, 0.7, 0.36, 0.8, 0.28, 0.62]
export const starAt = (i: number): number => PLACES[i % PLACES.length]

/** The row a key goes to; null = not a key of the list. */
export function step(key: string, at: number, n: number): number | null {
  if (key === 'ArrowDown') return (at + 1) % n
  if (key === 'ArrowUp') return (at - 1 + n) % n
  return key === 'Home' ? 0 : key === 'End' ? n - 1 : null
}

const r1 = (n: number): number => Math.round(n * 10) / 10

/** From the list to 바뀐 파일, thrown a little upwards. */
export function flightPath(a: Point, b: Point): string {
  const lift = Math.min(160, 40 + Math.hypot(b.x - a.x, b.y - a.y) * 0.25)
  return `M${r1(a.x)} ${r1(a.y)}Q${r1((a.x + b.x) / 2)} ${r1(Math.min(a.y, b.y) - lift)} ${r1(b.x)} ${r1(b.y)}`
}

export interface Mote {
  /** Way from (or to) the middle, in star sizes */
  dx: number
  dy: number
  size: number
  delay: number
}

/** A ring of specks, no Math.random. */
const ring = (n: number, near: number, far: number, spread: number): readonly Mote[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i * 0.618034) % 1
    const turn = (i / n + a * 0.06) * Math.PI * 2
    const r = near + a * (far - near)
    return { dx: r1(Math.cos(turn) * r), dy: r1(Math.sin(turn) * r), size: r1(0.4 + ((i * 0.754878) % 1) * 0.6), delay: Math.round(a * spread * 100) / 100 }
  })
/** Discard scatters dust; here it comes back together into the star. */
export const GATHER = ring(18, 2.5, 6, 0.14)
/** Thrown out where the star lands. */
export const SPARKS = ring(16, 2, 5.5, 0.06)
