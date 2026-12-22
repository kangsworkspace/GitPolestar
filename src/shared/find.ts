// ⌘K 찾기 (M5) — pure ranking. One field finds branches, commits (message · hash), files and
// commands; the window (components/Find.tsx) gathers the items, this orders them.

export type FindKind = 'branch' | 'commit' | 'file' | 'command'

export interface FindItem {
  kind: FindKind
  /** Unique within its kind */
  id: string
  /** What is matched and shown */
  text: string
  /** Second, dim part of the row (hash · author · path folder · shortcut) */
  sub?: string
  /** Commits: full hash (a prefix of it matches too) */
  hash?: string
  /** Commits: who wrote it (found by it too, after those whose message matches) */
  by?: string
}

/** Group order in the list, and how many rows each may take. */
export const GROUPS: { kind: FindKind; max: number }[] = [
  { kind: 'command', max: 6 },
  { kind: 'branch', max: 6 },
  { kind: 'commit', max: 8 },
  { kind: 'file', max: 8 }
]

/**
 * 0 = no match. Higher is better: whole text · prefix · word start · substring · (files only) the
 * letters in order (`stb` → src/toolbar.ts). Case is ignored.
 */
export function score(query: string, text: string, fuzzy = false): number {
  const q = query.trim().toLowerCase()
  if (!q) return 1
  const t = text.toLowerCase()
  if (t === q) return 100
  if (t.startsWith(q)) return 80 - Math.min(20, t.length / 10)
  const i = t.indexOf(q)
  if (i > 0) {
    const before = t[i - 1]
    const wordStart = /[\s/._\-:·(]/.test(before)
    return (wordStart ? 60 : 40) - Math.min(20, i / 5)
  }
  if (!fuzzy) return 0
  // Letters in order; a file name match counts more than a folder match.
  let at = 0
  let gaps = 0
  for (const ch of q) {
    if (ch === ' ') continue
    const j = t.indexOf(ch, at)
    if (j < 0) return 0
    gaps += j - at
    at = j + 1
  }
  return Math.max(1, 20 - Math.min(19, gaps / 3))
}

function itemScore(q: string, it: FindItem): number {
  if (it.kind === 'commit') {
    const h = it.hash?.toLowerCase() ?? ''
    const qq = q.trim().toLowerCase()
    if (qq.length >= 4 && /^[0-9a-f]+$/.test(qq) && h.startsWith(qq)) return 90
    return score(q, it.text) || (q.trim() && it.by ? score(q, it.by) / 10 : 0)
  }
  if (it.kind === 'file') {
    const name = it.text.slice(it.text.lastIndexOf('/') + 1)
    const byName = score(q, name)
    return Math.max(byName ? byName + 5 : 0, score(q, it.text, true))
  }
  return score(q, it.text)
}

/** Best first, grouped in GROUPS order, each group capped. Empty query: commands only. */
export function rank(query: string, items: FindItem[]): FindItem[] {
  const q = query.trim()
  const out: FindItem[] = []
  for (const g of GROUPS) {
    if (!q && g.kind !== 'command') continue
    const scored: { it: FindItem; s: number; i: number }[] = []
    items.forEach((it, i) => {
      if (it.kind !== g.kind) return
      const s = itemScore(q, it)
      if (s > 0) scored.push({ it, s, i })
    })
    // Stable: equal scores keep the order they came in (newest commits first, branches as git lists them).
    scored.sort((a, b) => b.s - a.s || a.i - b.i)
    const seen = new Set<string>()
    for (const x of scored) {
      if (seen.has(x.it.id)) continue
      seen.add(x.it.id)
      out.push(x.it)
      if (seen.size >= g.max) break
    }
  }
  return out
}
