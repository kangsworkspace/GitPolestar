// 별가루 (12-16): the rows of files about to be thrown away, measured before git runs.

export interface DustRow {
  letter: string
  /** What the row says: a file's path · a stash's name */
  path: string
  x: number
  y: number
  w: number
  h: number
  /** Where its words begin, from the row's left edge */
  pad: number
}

/** More than this at once and the dust says nothing more — the rest just go. */
const MAX_ROWS = 12

export function dustRows(paths: string[]): DustRow[] {
  const want = new Set(paths)
  const out: DustRow[] = []
  for (const el of document.querySelectorAll<HTMLElement>('[data-dust]')) {
    const path = el.dataset.dust ?? ''
    if (!want.has(path)) continue
    const r = el.getBoundingClientRect()
    if (r.bottom <= 0 || r.top >= window.innerHeight) continue
    const words = el.querySelector('.stl, .nm')?.getBoundingClientRect().left ?? r.left
    out.push({ letter: el.querySelector('.stl')?.textContent ?? '', path: el.dataset.name ?? path, x: r.left, y: r.top, w: r.width, h: r.height, pad: words - r.left })
    if (out.length === MAX_ROWS) break
  }
  return out
}

/** A row on its way out: when its command was done, and which of how many it is. */
export interface FlyingRow extends DustRow {
  at: number
  i: number
  n: number
}

/** One row's whole way (motion.css): trembles 0.36 s · wiped 0.42 s, stars leaving behind the wipe · the last one is gone 1 s later. */
const ROW_MS = 1850
/** Rows go one after another. */
export const ROW_STEP = 0.05
export const dustMs = (n: number): number => ROW_MS + (n - 1) * ROW_STEP * 1000

/** Changed files and new ones are two git commands: the second joins the rows still flying, it does not cut them short. */
export function addDust(old: { rows: FlyingRow[] } | undefined, rows: DustRow[], at: number): { rows: FlyingRow[] } {
  const flying = (old?.rows ?? []).filter((r) => r.at + dustMs(r.n) > at)
  return { rows: [...flying, ...rows.map((r, i) => ({ ...r, at, i, n: rows.length }))] }
}

export interface Speck {
  /** Start, percent of the row */
  left: number
  top: number
  /** Where it drifts, in units of the row height */
  dx: number
  dy: number
  size: number
  delay: number
}

/** The same scatter every time (no Math.random): each leaves when the wipe reaches it, up or down in turn, some far and some near. */
export const SPECKS: readonly Speck[] = Array.from({ length: 30 }, (_, i) => {
  const a = (i * 0.618034) % 1
  const b = (i * 0.754878) % 1
  const left = 2 + (i / 29) * 92
  return { left, top: 25 + b * 50, dx: (a - 0.4) * 5, dy: (i % 2 ? 1 : -1) * (0.7 + b * 2.3), size: 0.45 + ((a + b) % 1) * 0.9, delay: 0.34 + (left / 100) * 0.4 }
})

/** With many rows each has fewer stars. */
export const specksFor = (n: number): readonly Speck[] => {
  const every = n <= 4 ? 1 : n <= 8 ? 2 : 3
  return SPECKS.filter((_, i) => i % every === 0)
}
