// Whose commits these are, on the graph itself (결정 2026-12-16: no author column). Pure.
// A face on every row says the same thing again and again, so a line shows one where it begins — the tip
// a merge brought in — and where the person changes. The dots below it are the same person's.
import type { Commit } from '@shared/types'
import type { LayoutRow } from './layout'

/** A long run shows its face again after this many rows, so one is always in sight. */
export const FACE_EVERY = 20

const who = (c: Pick<Commit, 'author' | 'email'>) => (c.email || c.author).toLowerCase()

/** Marks of their own (the polestar · 작업 중 · stash · a tag's star · a merge's ring) are never covered. */
export function facesOf(commits: readonly Commit[], rows: readonly LayoutRow[], head?: string): Uint8Array {
  const out = new Uint8Array(commits.length)
  const lines: ({ color: number; who: string; at: number } | undefined)[] = []
  for (let i = 0; i < commits.length && i < rows.length; i++) {
    const c = commits[i]
    if (!c.author || c.hash === head || c.stash || c.parents.length > 1 || c.refs.some((r) => r.kind === 'tag')) continue
    const { col, color } = rows[i]
    const line = lines[col]
    const me = who(c)
    if (line && line.color === color && line.who === me && i - line.at < FACE_EVERY) continue
    lines[col] = { color, who: me, at: i }
    out[i] = 1
  }
  return out
}
