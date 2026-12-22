// 별가루 (12-16): the rows of files about to be thrown away, measured before git runs.

export interface DustRow {
  letter: string
  /** What the row says: a file's path · a stash's name */
  path: string
  x: number
  y: number
  w: number
  h: number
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
    out.push({ letter: el.querySelector('.stl')?.textContent ?? '', path: el.dataset.name ?? path, x: r.left, y: r.top, w: r.width, h: r.height })
    if (out.length === MAX_ROWS) break
  }
  return out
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

/** The same scatter every time (no Math.random): specks leave from left to right, drifting up and away. */
export const SPECKS: readonly Speck[] = Array.from({ length: 30 }, (_, i) => {
  const a = (i * 0.618034) % 1
  const b = (i * 0.754878) % 1
  const left = (i / 30) * 88 + a * 8
  return { left, top: 18 + b * 64, dx: 0.4 + a * 1.6, dy: (b - 0.72) * 2.6, size: 0.35 + ((a + b) % 1) * 0.65, delay: (left / 100) * 0.28 }
})
