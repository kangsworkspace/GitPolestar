// Unified diff model (M3): parse `git diff` / `git show` output, build partial patches for
// hunk · line stage / unstage / discard, and pair lines for the side-by-side view.
// Pure — no Node / DOM imports. Tested in test/diff.test.ts.

export type LineType = ' ' | '+' | '-'

export interface DiffLine {
  t: LineType
  text: string
  /** Line number on the old side (context and '-') */
  old?: number
  /** Line number on the new side (context and '+') */
  new?: number
  /** Followed by 「\ No newline at end of file」 */
  noEol?: boolean
}

export interface Hunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  /** Text after the second @@ (function name), may be empty */
  section: string
  lines: DiffLine[]
}

export type FileStatus = 'M' | 'A' | 'D' | 'R' | 'C' | 'T'

export interface FileDiff {
  /** null for an added file */
  oldPath: string | null
  /** null for a deleted file */
  newPath: string | null
  status: FileStatus
  similarity?: number
  binary: boolean
  oldMode?: string
  newMode?: string
  /** Header lines as git printed them (diff --git … up to +++), used to rebuild patches */
  header: string[]
  hunks: Hunk[]
  adds: number
  dels: number
}

/** Decode a path git quoted C-style (`"a/\303\251 x"`). Unquoted input is returned as is. */
export function unquotePath(s: string): string {
  if (!s.startsWith('"') || !s.endsWith('"') || s.length < 2) return s
  const body = s.slice(1, -1)
  const bytes: number[] = []
  const enc = new TextEncoder()
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (ch !== '\\') {
      bytes.push(...enc.encode(ch))
      continue
    }
    const n = body[++i]
    if (n >= '0' && n <= '7') {
      const oct = body.slice(i, i + 3)
      bytes.push(parseInt(oct, 8))
      i += 2
      continue
    }
    const map: Record<string, number> = { n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 }
    bytes.push(map[n] ?? n.charCodeAt(0))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** `a/src/x.ts` → `src/x.ts`; `/dev/null` → null. */
function stripPrefix(p: string): string | null {
  const s = unquotePath(p.replace(/\t.*$/, ''))
  if (s === '/dev/null') return null
  return s.replace(/^[a-z]\//, '')
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/

/** Parse the output of `git diff` / `git show --format=` (one or more files). */
export function parseDiff(text: string): FileDiff[] {
  const files: FileDiff[] = []
  const lines = text.split('\n')
  // A trailing newline leaves one empty string; it is not a context line.
  if (lines.length && lines[lines.length - 1] === '') lines.pop()
  let f: FileDiff | null = null
  let h: Hunk | null = null
  let oldNo = 0
  let newNo = 0
  let inHeader = false

  const gitLinePaths = (line: string): [string, string] | null => {
    // diff --git a/x b/x — ambiguous with spaces; only used when nothing better comes.
    const rest = line.slice('diff --git '.length)
    if (rest.startsWith('"')) {
      const m = /^("(?:[^"\\]|\\.)*") ("(?:[^"\\]|\\.)*"|\S.*)$/.exec(rest)
      return m ? [m[1], m[2]] : null
    }
    const half = (rest.length - 1) / 2
    if (Number.isInteger(half) && rest[half] === ' ') return [rest.slice(0, half), rest.slice(half + 1)]
    const m = /^(\S+) (\S+)$/.exec(rest)
    return m ? [m[1], m[2]] : null
  }

  for (const line of lines) {
    if (line.startsWith('diff --git ') || line.startsWith('diff --cc ') || line.startsWith('diff --combined ')) {
      const p = line.startsWith('diff --git ') ? gitLinePaths(line) : null
      f = {
        oldPath: p ? stripPrefix(p[0]) : null,
        newPath: p ? stripPrefix(p[1]) : null,
        status: 'M',
        binary: false,
        header: [line],
        hunks: [],
        adds: 0,
        dels: 0
      }
      files.push(f)
      h = null
      inHeader = true
      continue
    }
    if (!f) continue
    if (inHeader) {
      if (line.startsWith('@@')) {
        inHeader = false
      } else {
        f.header.push(line)
        if (line.startsWith('new file mode ')) {
          f.status = 'A'
          f.newMode = line.slice(14)
          f.oldPath = null
        } else if (line.startsWith('deleted file mode ')) {
          f.status = 'D'
          f.oldMode = line.slice(18)
          f.newPath = null
        } else if (line.startsWith('old mode ')) f.oldMode = line.slice(9)
        else if (line.startsWith('new mode ')) {
          f.newMode = line.slice(9)
          if (f.status === 'M') f.status = 'T'
        } else if (line.startsWith('similarity index ')) f.similarity = parseInt(line.slice(17), 10)
        else if (line.startsWith('rename from ')) {
          f.status = 'R'
          f.oldPath = unquotePath(line.slice(12))
        } else if (line.startsWith('rename to ')) f.newPath = unquotePath(line.slice(10))
        else if (line.startsWith('copy from ')) {
          f.status = 'C'
          f.oldPath = unquotePath(line.slice(10))
        } else if (line.startsWith('copy to ')) f.newPath = unquotePath(line.slice(8))
        else if (line.startsWith('--- ')) {
          const p = stripPrefix(line.slice(4))
          if (p === null) {
            f.oldPath = null
            f.status = 'A'
          } else f.oldPath = p
        } else if (line.startsWith('+++ ')) {
          const p = stripPrefix(line.slice(4))
          if (p === null) {
            f.newPath = null
            f.status = 'D'
          } else f.newPath = p
        } else if (line.startsWith('Binary files ') || line === 'GIT binary patch') {
          f.binary = true
          const m = /^Binary files (.+) and (.+) differ$/.exec(line)
          if (m) {
            const a = stripPrefix(m[1])
            const b = stripPrefix(m[2])
            if (a === null) f.status = 'A'
            if (b === null) f.status = 'D'
            f.oldPath = a
            f.newPath = b
          }
        }
        continue
      }
    }
    if (line.startsWith('@@')) {
      const m = HUNK_RE.exec(line)
      if (!m) continue
      h = {
        oldStart: +m[1],
        oldLines: m[2] === undefined ? 1 : +m[2],
        newStart: +m[3],
        newLines: m[4] === undefined ? 1 : +m[4],
        section: m[5] ?? '',
        lines: []
      }
      f.hunks.push(h)
      oldNo = h.oldStart
      newNo = h.newStart
      continue
    }
    if (!h) continue
    const c = line[0]
    if (c === '\\') {
      const last = h.lines[h.lines.length - 1]
      if (last) last.noEol = true
    } else if (c === '+') {
      h.lines.push({ t: '+', text: line.slice(1), new: newNo++ })
      f.adds++
    } else if (c === '-') {
      h.lines.push({ t: '-', text: line.slice(1), old: oldNo++ })
      f.dels++
    } else if (c === ' ' || line === '') {
      // Some tools strip the trailing space of an empty context line.
      h.lines.push({ t: ' ', text: line.slice(1), old: oldNo++, new: newNo++ })
    }
  }
  // A path-only header (no ---/+++ lines: pure rename, mode change, empty file)
  for (const x of files) {
    if (x.status === 'A') x.oldPath = null
    if (x.status === 'D') x.newPath = null
  }
  return files
}

/** Display path of a file diff. */
export function diffPath(f: FileDiff): string {
  return (f.newPath ?? f.oldPath ?? '').toString()
}

/** Key of one line for selection: 「hunk:line」. */
export const lineKey = (h: number, i: number) => `${h}:${i}`

/** Lines that can be picked (changes, not context). */
export function changeKeys(f: FileDiff, hunk?: number): string[] {
  const out: string[] = []
  f.hunks.forEach((h, hi) => {
    if (hunk !== undefined && hi !== hunk) return
    h.lines.forEach((l, li) => l.t !== ' ' && out.push(lineKey(hi, li)))
  })
  return out
}

/**
 * The picked lines after the file was read again: each pick goes with its line. The old side says where a line is:
 * a removed one is the same line of it with the same words, added ones stand together before one of its lines. Among
 * those, what is the same from the top down and from the bottom up is the same line; what lies in between was touched
 * and is not picked any more — a pick must never slide onto a line nobody chose.
 */
export function keepPicks(was: FileDiff | null | undefined, picks: string[], now: FileDiff | null): string[] {
  if (!was || !now || !picks.length) return []
  const [a, b] = [runs(was), runs(now)]
  const to = new Map<string, string>()
  for (const [at, x] of a) {
    const y = b.get(at) ?? []
    const n = Math.min(x.length, y.length)
    let top = 0
    while (top < n && x[top].is === y[top].is) to.set(x[top].key, y[top++].key)
    for (let e = 1; e <= n - top && x[x.length - e].is === y[y.length - e].is; e++) to.set(x[x.length - e].key, y[y.length - e].key)
  }
  return picks.flatMap((k) => to.get(k) ?? [])
}

/** Changed lines by where they are on the old side: 「-12」 the removed line 12, 「+12」 those added before it. */
function runs(f: FileDiff): Map<string, { key: string; is: string }[]> {
  const out = new Map<string, { key: string; is: string }[]>()
  f.hunks.forEach((h, hi) => {
    let old = h.oldStart
    h.lines.forEach((l, li) => {
      const at = l.t + (l.t === '+' ? old : old++)
      if (l.t !== ' ') out.set(at, [...(out.get(at) ?? []), { key: lineKey(hi, li), is: `${l.noEol ? 1 : 0}${l.text}` }])
    })
  })
  return out
}

/**
 * Can hunks / lines of this file be applied on their own? Only plain modifications:
 * new / deleted / renamed / binary files go as whole files (git apply refuses partial ones).
 */
export function partialOk(f: FileDiff): boolean {
  return !f.binary && (f.status === 'M' || f.status === 'T') && f.hunks.length > 0
}

/**
 * Build a patch with only the picked lines (keys from lineKey; undefined = every change).
 *
 * - forward (stage: index → worktree diff, `git apply --cached`): an unpicked '+' is left out,
 *   an unpicked '-' stays as context.
 * - reverse (unstage: HEAD → index diff, `git apply --cached -R`; discard: index → worktree
 *   diff, `git apply -R`): an unpicked '+' stays as context, an unpicked '-' is left out.
 *
 * Hunk counts are recomputed. Returns null when nothing is picked.
 */
export function buildPatch(f: FileDiff, picked: Set<string> | undefined, reverse: boolean): string | null {
  if (!partialOk(f)) return null
  const out: string[] = [...f.header]
  let delta = 0
  let any = false
  f.hunks.forEach((h, hi) => {
    const body: DiffLine[] = []
    let changes = 0
    h.lines.forEach((l, li) => {
      const on = !picked || picked.has(lineKey(hi, li))
      if (l.t === ' ') body.push(l)
      else if (on) {
        body.push(l)
        changes++
      } else if (l.t === '+' && reverse) body.push({ ...l, t: ' ' })
      else if (l.t === '-' && !reverse) body.push({ ...l, t: ' ' })
      // else: left out
    })
    if (!changes) return
    any = true
    const oldN = body.filter((l) => l.t !== '+').length
    const newN = body.filter((l) => l.t !== '-').length
    // Forward: the old side is the target as is. Reverse: the new side is.
    const oldStart = reverse ? h.newStart - delta : h.oldStart
    const newStart = reverse ? h.newStart : h.oldStart + delta
    delta += newN - oldN
    out.push(`@@ -${range(oldStart, oldN)} +${range(newStart, newN)} @@${h.section ? ' ' + h.section : ''}`)
    out.push(...patchLines(body))
  })
  return any ? out.join('\n') + '\n' : null
}

/**
 * A hunk's lines as text. 「No newline at end of file」 is about the last line of a side: with only some
 * lines picked, others may now follow it. Such a line gets its newline — else git glues the next one on.
 */
function patchLines(body: DiffLine[]): string[] {
  const NO_EOL = '\\ No newline at end of file'
  const lastOld = body.findLastIndex((l) => l.t !== '+')
  const lastNew = body.findLastIndex((l) => l.t !== '-')
  return body.flatMap((l, i) => {
    if (!l.noEol) return [l.t + l.text]
    const old = l.t !== '+' && i === lastOld
    const now = l.t !== '-' && i === lastNew
    // The same line on both sides, but the end of only one of them: that is a change.
    if (l.t === ' ' && old !== now) return ['-' + l.text, ...(old ? [NO_EOL] : []), '+' + l.text, ...(now ? [NO_EOL] : [])]
    return [l.t + l.text, ...(old || now ? [NO_EOL] : [])]
  })
}

function range(start: number, n: number): string {
  // A count of 1 may be omitted, but writing it is valid too.
  return `${start},${n}`
}

/** One row of the side-by-side view: left = old, right = new. */
export interface SplitRow {
  left?: DiffLine
  right?: DiffLine
  /** Index of each side's line inside the hunk (for selection) */
  li?: number
  ri?: number
}

/** Pair a hunk's lines for the side-by-side view: a run of '-' is set against the following '+' run. */
export function splitRows(h: Hunk): SplitRow[] {
  const rows: SplitRow[] = []
  let i = 0
  const L = h.lines
  while (i < L.length) {
    if (L[i].t === ' ') {
      rows.push({ left: L[i], right: L[i], li: i, ri: i })
      i++
      continue
    }
    const dels: number[] = []
    const adds: number[] = []
    while (i < L.length && L[i].t === '-') dels.push(i++)
    while (i < L.length && L[i].t === '+') adds.push(i++)
    const n = Math.max(dels.length, adds.length)
    for (let k = 0; k < n; k++) {
      const d = dels[k]
      const a = adds[k]
      rows.push({
        left: d === undefined ? undefined : L[d],
        right: a === undefined ? undefined : L[a],
        li: d,
        ri: a
      })
    }
  }
  return rows
}

/**
 * Changed span between two lines (common prefix / suffix trimmed), for a light word-level
 * highlight on paired '-' / '+' lines. Returns [start, endA, endB] or null if nothing in common.
 */
export function changedSpan(a: string, b: string): [number, number, number] | null {
  if (a === b) return null
  let s = 0
  const max = Math.min(a.length, b.length)
  while (s < max && a[s] === b[s]) s++
  let ea = a.length
  let eb = b.length
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
    ea--
    eb--
  }
  // Nothing shared: highlighting the whole line says nothing.
  if (s === 0 && ea === a.length && eb === b.length) return null
  return [s, ea, eb]
}

/** Sum of + / − of the parsed files */
export function totals(files: FileDiff[]): { adds: number; dels: number } {
  return files.reduce((t, f) => ({ adds: t.adds + f.adds, dels: t.dels + f.dels }), { adds: 0, dels: 0 })
}
