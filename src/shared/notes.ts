// 패치노트: what CHANGELOG.md (CHANGELOG.en.md) says, for the window. Those files are the one place a release is
// told — scripts/release-note.mjs puts the same lines on GitHub.
//
//   ## 0.1.13 · 2026-12-22      a version and its day; no day = not out yet
//   - a line                    what changed
//   > “a word at the end”

export interface Note {
  version: string
  date: string | null
  items: string[]
  quip: string | null
}

export function parseNotes(md: string): Note[] {
  const out: Note[] = []
  for (const line of md.split(/\r?\n/)) {
    const head = /^## (\d+\.\d+\.\d+)(?: · (\d{4}-\d\d-\d\d))?\s*$/.exec(line)
    if (head) {
      out.push({ version: head[1], date: head[2] ?? null, items: [], quip: null })
      continue
    }
    const n = out.at(-1)
    if (!n) continue
    if (line.startsWith('- ')) n.items.push(line.slice(2).trim())
    else if (line.startsWith('> ')) n.quip = [n.quip, line.slice(2).trim()].filter(Boolean).join(' ')
  }
  return out
}

/** Oldest first. 0.1.10 comes after 0.1.9. */
export function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] || 0) - (y[i] || 0)
  return 0
}

/** Without the versions this copy is not yet: they are written down while they are being made. */
export const visibleNotes = (notes: Note[], version: string): Note[] => notes.filter((n) => compareVersions(n.version, version) <= 0)

/**
 * When the app starts: do the notes come by themselves, and what to remember (null = nothing new).
 * Once after an update. A first run has nothing that changed; `welcome` tells it from an app that was used before
 * there were notes.
 */
export function notesAtStart(s: { notesSeen?: string; welcome?: unknown }, version: string, notes: Note[]): { show: boolean; save: string | null } {
  const seen = s.notesSeen
  if (seen && compareVersions(version, seen) <= 0) return { show: false, save: null }
  // Seen nothing yet: only a note of this very version is news.
  const news = visibleNotes(notes, version).some((n) => (seen ? compareVersions(n.version, seen) > 0 : n.version === version))
  return { show: news && !!(seen || s.welcome), save: version }
}
