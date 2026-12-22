// Conflicts (M4a): what is stopped (merge · rebase · cherry-pick · revert · stash), which side is
// 「mine」 and which is 「incoming」, and the 3-way model of one conflicted file.
//
// The 3-way split is git's own: `git merge-file -p --diff3` over the :1: :2: :3: blobs, with long
// markers so lines in the file that look like markers can't be mistaken for them. This module parses
// that output into chunks and builds the result from what the user picked. Pure — no Node / DOM.
// Tested in test/conflict.test.ts.

import { t } from './i18n'

/** The operation that stopped. 'stash' = stash pop / apply left conflicts (no state file in .git). */
export type ConflictOp = 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am' | 'stash' | 'unknown'

/** One side, as the user sees it. `stage` is git's index stage (2 = --ours, 3 = --theirs). */
export interface ConflictSide {
  /** Branch name or short hash + subject, e.g. 「main」 · 「feature/refund」 · 「a1c9e02 fix: …」 */
  name: string
  stage: 2 | 3
  hash?: string
}

export interface ConflictState {
  op: ConflictOp
  /** Left: what the user is on (rebase: the commit being re-applied = stage 3) */
  mine: ConflictSide
  /** Right: what comes in (rebase: the branch it goes onto = stage 2) */
  incoming: ConflictSide
  /** rebase: commit n of m (1-based) */
  step?: { n: number; m: number; subject?: string; hash?: string }
  /** The commit message git prepared (MERGE_MSG · rebase message), comment lines removed */
  message?: string
  /** Changes with each stop: a new stop clears the 「seen」 list of conflicted files */
  key: string
  /** stash: the stash it came from, if the app knows */
  stashRef?: string
  /** stash: what was staged before it, to put back on 「그만두기」 */
  keep?: { head: string; tree: string }
  /** --skip exists for this op */
  canSkip: boolean
  /** --continue exists for this op (stash: no — resolving is the end) */
  canContinue: boolean
  /** rebase: branch being rebased (head-name) */
  branch?: string
}

/** git operation word for --continue / --skip / --abort. null = stash / unknown (no sequencer). */
export function seqOp(op: ConflictOp): 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am' | null {
  return op === 'merge' || op === 'rebase' || op === 'cherry-pick' || op === 'revert' || op === 'am' ? op : null
}

export const opWord = (op: ConflictOp): string => (op === 'unknown' ? t('conflict.op.unknown') : t(`cmd.op.${op === 'stash' ? 'pop' : op}`))

/** 「feature/refund 를 main 에 merge 하다가 멈췄습니다」 — the band title. */
export function conflictTitle(c: ConflictState): string {
  switch (c.op) {
    case 'merge':
      return t('conflict.title.merge', { from: c.incoming.name, to: c.mine.name })
    case 'rebase':
      return t('conflict.title.rebase', { from: c.branch ?? c.mine.name, to: c.incoming.name })
    case 'cherry-pick':
      return t('conflict.title.cherryPick', { from: c.incoming.name, to: c.mine.name })
    case 'revert':
      return t('conflict.title.revert', { from: c.incoming.name })
    case 'am':
      return t('conflict.title.am', { to: c.mine.name })
    case 'stash':
      return t('conflict.title.stash', { ref: c.stashRef ?? 'stash' })
    default:
      return t('conflict.title.other')
  }
}

/** Unmerged XY (porcelain v2 `u` lines) in words — never 「ours / theirs」. */
export function conflictKind(xy: string, op: ConflictOp): string {
  // rebase swaps the stages: 「us」 is the branch being built (incoming), 「them」 is my commit.
  const flip = op === 'rebase'
  const us = flip ? t('conflict.side.theirs') : t('conflict.side.mine')
  const them = flip ? t('conflict.side.mine') : t('conflict.side.theirs')
  switch (xy) {
    case 'UU':
      return t('conflict.kind.bothModified')
    case 'AA':
      return t('conflict.kind.bothAdded')
    case 'DD':
      return t('conflict.kind.bothDeleted')
    case 'DU':
      return t('conflict.kind.deletedBy', { side: us })
    case 'UD':
      return t('conflict.kind.deletedBy', { side: them })
    case 'AU':
      return t('conflict.kind.addedBy', { side: us })
    case 'UA':
      return t('conflict.kind.addedBy', { side: them })
    default:
      return xy
  }
}

/** Can the file be merged line by line (both sides have it)? Delete / add-only conflicts can't. */
export function isLineMergeable(xy: string): boolean {
  return xy === 'UU' || xy === 'AA'
}

/** For a whole-file pick: git's flag for the user's side. */
export function checkoutFlag(side: 'mine' | 'incoming', c: Pick<ConflictState, 'mine' | 'incoming'>): '--ours' | '--theirs' {
  const stage = side === 'mine' ? c.mine.stage : c.incoming.stage
  return stage === 2 ? '--ours' : '--theirs'
}

/** Remove git's comment lines (「# Conflicts: …」 is always last) and trailing blank lines from a prepared message. */
export function cleanMessage(raw: string): string {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  // Everything after a scissors line is dropped by git too.
  const cut = lines.findIndex((l) => /^\S -+ >8 -+$/.test(l))
  // git's own lines only: 「#123 fix」 or a heading is the user's. The character is # unless it had to be another.
  const files = lines.findIndex((l) => /^\S Conflicts:$/.test(l))
  const end = Math.min(cut < 0 ? lines.length : cut, files < 0 ? lines.length : files)
  const squash = /^(\S) This is a combination of \d+ commits\.$/m.exec(raw)?.[1]
  return lines
    .slice(0, end)
    .filter((l) => !(squash && l[0] === squash && /^.(\s|$)/.test(l)))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------- 3-way model ----------

/** Marker size for `git merge-file --marker-size` — long, so ordinary text never matches. */
export const MARKER = 31
export const LABELS = { mine: 'tail-mine', base: 'tail-base', incoming: 'tail-incoming' } as const

export type Chunk =
  | { k: 'same'; lines: string[] }
  | { k: 'conflict'; base: string[]; mine: string[]; inc: string[] }

export interface ThreeWay {
  /** Sides whose file does not end with a newline: it matters when the last lines are theirs */
  noEol?: { m: boolean; i: boolean }
  chunks: Chunk[]
  /** The file ends with a newline (the last line had one) */
  finalNewline: boolean
}

/** Parse `git merge-file -p --diff3 --marker-size=MARKER` output (mine = the current file). */
export function parseMerged(text: string, marker = MARKER): ThreeWay {
  const lines = text.split('\n')
  let finalNewline = false
  if (lines.length && lines[lines.length - 1] === '') {
    lines.pop()
    finalNewline = true
  }
  const m = (c: string) => c.repeat(marker)
  const open = m('<') + ' '
  const baseM = m('|') + ' '
  const mid = m('=')
  const close = m('>') + ' '
  const chunks: Chunk[] = []
  let same: string[] = []
  let cur: { base: string[]; mine: string[]; inc: string[] } | null = null
  let part: 'mine' | 'base' | 'inc' = 'mine'
  for (const raw of lines) {
    const l = raw.endsWith('\r') ? raw.slice(0, -1) : raw
    if (!cur && (l.startsWith(open) || l === open.trimEnd())) {
      if (same.length) chunks.push({ k: 'same', lines: same })
      same = []
      cur = { base: [], mine: [], inc: [] }
      part = 'mine'
      continue
    }
    if (cur) {
      if (part === 'mine' && (l.startsWith(baseM) || l === baseM.trimEnd())) {
        part = 'base'
        continue
      }
      if ((part === 'mine' || part === 'base') && l === mid) {
        part = 'inc'
        continue
      }
      if (part === 'inc' && (l.startsWith(close) || l === close.trimEnd())) {
        chunks.push({ k: 'conflict', ...cur })
        cur = null
        continue
      }
      cur[part].push(raw)
      continue
    }
    same.push(raw)
  }
  // An unterminated block (should not happen) is kept as text so nothing is lost.
  if (cur) same.push(...cur.mine, ...cur.base, ...cur.inc)
  if (same.length) chunks.push({ k: 'same', lines: same })
  return { chunks, finalNewline }
}

/** What the user picked in one conflict. Lines are indexes into that side's lines. */
export interface ChunkPick {
  m: boolean[]
  i: boolean[]
  /** Which side goes first when both are picked (VS Code 「Combination」 order) */
  first: 'm' | 'i'
  /** The user touched it (a pick, 「비우기」 included). Undecided conflicts block saving. */
  decided: boolean
}

export type Side = 'm' | 'i'
export type Quick = 'mine' | 'incoming' | 'both' | 'none'

export function conflicts(w: ThreeWay): Extract<Chunk, { k: 'conflict' }>[] {
  return w.chunks.filter((c): c is Extract<Chunk, { k: 'conflict' }> => c.k === 'conflict')
}

export function emptyPicks(w: ThreeWay): ChunkPick[] {
  return conflicts(w).map((c) => ({ m: c.mine.map(() => false), i: c.inc.map(() => false), first: 'm', decided: false }))
}

/** One conflict as a whole: mine · incoming · both (in the current order) · nothing. */
export function quickPick(p: ChunkPick, how: Quick): ChunkPick {
  const all = (a: boolean[], v: boolean) => a.map(() => v)
  switch (how) {
    case 'mine':
      return { ...p, m: all(p.m, true), i: all(p.i, false), decided: true }
    case 'incoming':
      return { ...p, m: all(p.m, false), i: all(p.i, true), decided: true }
    case 'both':
      return { ...p, m: all(p.m, true), i: all(p.i, true), decided: true }
    case 'none':
      return { ...p, m: all(p.m, false), i: all(p.i, false), decided: true }
  }
}

/** The hunk check box of one side: all on → all off, else all on. Picking a side second puts it after. */
export function toggleSide(p: ChunkPick, side: Side): ChunkPick {
  const cur = p[side]
  const on = !cur.every(Boolean) || cur.length === 0
  const other: Side = side === 'm' ? 'i' : 'm'
  const otherOn = p[other].some(Boolean)
  return { ...p, [side]: cur.map(() => on), first: on && !otherOn ? side : p.first, decided: true }
}

export function toggleLine(p: ChunkPick, side: Side, j: number): ChunkPick {
  const next = p[side].slice()
  next[j] = !next[j]
  const other: Side = side === 'm' ? 'i' : 'm'
  const first = next[j] && !p[side].some(Boolean) && !p[other].some(Boolean) ? side : p.first
  return { ...p, [side]: next, first, decided: true }
}

export function swapOrder(p: ChunkPick): ChunkPick {
  return { ...p, first: p.first === 'm' ? 'i' : 'm' }
}

/** Box state for a side: all · some · none. */
export function sideState(p: ChunkPick, side: Side): 'all' | 'some' | 'none' {
  const a = p[side]
  if (a.length && a.every(Boolean)) return 'all'
  return a.some(Boolean) ? 'some' : 'none'
}

/** A line of the result, with where it came from. */
export interface ResultLine {
  text: string
  from: 'same' | Side
  /** index of the conflict it belongs to */
  c?: number
}

/** The picked lines of one conflict, in order. */
export function pickedLines(c: Extract<Chunk, { k: 'conflict' }>, p: ChunkPick): ResultLine[] {
  const take = (side: Side, idx: number): ResultLine[] =>
    (side === 'm' ? c.mine : c.inc).filter((_, j) => p[side][j]).map((text) => ({ text, from: side, c: idx }))
  const second: Side = p.first === 'm' ? 'i' : 'm'
  return [...take(p.first, -1), ...take(second, -1)]
}

/** The result as lines (for the result pane). Undecided conflicts appear as a single gap entry. */
export type ResultRow = ResultLine | { gap: number }

export function resultRows(w: ThreeWay, picks: ChunkPick[]): ResultRow[] {
  const out: ResultRow[] = []
  let ci = 0
  for (const ch of w.chunks) {
    if (ch.k === 'same') {
      for (const text of ch.lines) out.push({ text, from: 'same' })
      continue
    }
    const p = picks[ci]
    if (!p?.decided) out.push({ gap: ci })
    else for (const l of pickedLines(ch, p)) out.push({ ...l, c: ci })
    ci++
  }
  return out
}

/** The file text to write. Undecided conflicts are written as nothing — callers block saving first. */
export function buildResult(w: ThreeWay, picks: ChunkPick[]): string {
  const lines = resultRows(w, picks).flatMap((r) => ('gap' in r ? [] : [r.text]))
  if (!lines.length) return ''
  return lines.join('\n') + (endsWithNewline(w, picks) ? '\n' : '')
}

function endsWithNewline(w: ThreeWay, picks: ChunkPick[]): boolean {
  const last = w.chunks[w.chunks.length - 1]
  const from = last?.k === 'conflict' && picks.length ? pickedLines(last, picks[picks.length - 1]).pop()?.from : undefined
  return w.noEol && (from === 'm' || from === 'i') ? !w.noEol[from] : w.finalNewline
}

/** Text from a text field (it only knows \n) in the line endings of the file. */
export function keepEol(text: string, w: ThreeWay): string {
  if (text.includes('\r')) return text
  const lines = w.chunks.flatMap((c) => (c.k === 'same' ? c.lines : [...c.mine, ...c.inc]))
  const crlf = lines.filter((l) => l.endsWith('\r')).length
  return crlf * 2 > lines.length ? text.replace(/\n/g, '\r\n') : text
}

export function remaining(picks: ChunkPick[]): number {
  return picks.filter((p) => !p.decided).length
}

/** A conflict that git would have written as-is into the working file (for 「편집기에서 보기」 · tests). */
export function withMarkers(w: ThreeWay, labels = { mine: 'mine', incoming: 'incoming' }): string {
  const out: string[] = []
  for (const ch of w.chunks) {
    if (ch.k === 'same') out.push(...ch.lines)
    else out.push(`<<<<<<< ${labels.mine}`, ...ch.mine, '=======', ...ch.inc, `>>>>>>> ${labels.incoming}`)
  }
  return out.join('\n') + (w.finalNewline ? '\n' : '')
}

/**
 * 「편집기에서 열기」 (M5): what is picked so far, and git-style markers for the conflicts not decided
 * yet — the file the editor opens. Nothing picked = the same as withMarkers.
 */
export function withPicks(w: ThreeWay, picks: ChunkPick[], labels = { mine: 'mine', incoming: 'incoming' }): string {
  const out: string[] = []
  let ci = 0
  for (const ch of w.chunks) {
    if (ch.k === 'same') {
      out.push(...ch.lines)
      continue
    }
    const p = picks[ci++]
    if (p?.decided) out.push(...pickedLines(ch, p).map((l) => l.text))
    else out.push(`<<<<<<< ${labels.mine}`, ...ch.mine, '=======', ...ch.inc, `>>>>>>> ${labels.incoming}`)
  }
  if (!out.length) return ''
  return out.join('\n') + (w.finalNewline ? '\n' : '')
}

/** Conflict markers left in a file (a line that starts with 7 of < = > and then a space or ends). */
export function hasMarkers(text: string): boolean {
  return /^(<{7}|>{7}|={7})( |$)/m.test(text)
}

/** One conflicted file as the merge view gets it. */
export interface MergeDoc {
  path: string
  /** porcelain v2 XY, e.g. UU · AA · DU */
  xy: string
  /** text: 3-way chunks · binary / one-sided: pick a whole side only */
  kind: 'text' | 'binary' | 'one-sided'
  mine: BlobInfo | null
  incoming: BlobInfo | null
  /** text only */
  merged?: ThreeWay
  /** git merge-file's conflict count */
  count?: number
}

export interface BlobInfo {
  hash: string
  size: number
  binary: boolean
  /** First lines of a text blob, for the one-sided cards */
  head?: string
}
