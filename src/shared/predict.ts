// 충돌 미리 알림 (M4c). Before a merge / rebase / pull is run: would the current branch and a target
// (its upstream · the default branch · a branch the user picked · the other local branches) collide?
// The answer comes from a trial merge that touches neither the working tree, the index nor any ref:
// `git merge-tree --write-tree` (git 2.38+). main/git/predict.ts runs it; this file is pure.
import { t } from './i18n'
import type { BranchRef, RefList } from './types'

/** Why a branch is being checked. Order = which one the band talks about first. */
export type TargetKind = 'picked' | 'upstream' | 'default' | 'branch'
export const KIND_ORDER: TargetKind[] = ['picked', 'upstream', 'default', 'branch']

export interface PredictTarget {
  /** Name as the user sees it and as git takes it: `main` · `origin/main` */
  name: string
  kind: TargetKind
  /** Commit the target points at (from the refs the window already read) */
  tip?: string
}

export interface PredictFile {
  path: string
  /** git's conflict type: content · modify/delete · rename/delete · rename/rename · add/add · binary … */
  type: string
  /** git's own line, e.g. 「CONFLICT (content): Merge conflict in src/pay.ts」 */
  text: string
  /** Lines (1-based, in the current branch's file) where both sides changed. Only for content conflicts. */
  ranges: [number, number][]
}

export type PredictState =
  /** both changed the same place */
  | 'clash'
  /** merges without a conflict */
  | 'clean'
  /** the target is already in the current branch — nothing to merge */
  | 'contained'
  /** the current branch is behind: a fast-forward, nothing can collide */
  | 'ff'
  | 'error'

export interface PredictItem {
  target: string
  kind: TargetKind
  head: string
  tip: string
  state: PredictState
  files: PredictFile[]
  /** false = git without merge-tree: files changed on both sides (could collide, not sure) */
  exact: boolean
  ms: number
  error?: string
}

export interface Prediction {
  /** Current branch (null = detached / unborn — nothing is predicted) */
  branch: string | null
  head: string
  items: PredictItem[]
  method: 'merge-tree' | 'overlap' | 'none'
  /** Why nothing was predicted (stopped on conflicts, detached HEAD …) */
  skipped?: string
  ms: number
}

/** Branches checked besides the upstream · default · picked one (each is a trial merge). */
export const MAX_BRANCHES = 16
/** merge-tree landed in git 2.38 (2022-10). */
export const MERGE_TREE_MIN: [number, number] = [2, 38]

export function parseGitVersion(s: string): [number, number, number] | null {
  const m = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(s)
  return m ? [+m[1], +m[2], +(m[3] ?? 0)] : null
}

export function hasMergeTree(v: [number, number, number] | null): boolean {
  if (!v) return false
  return v[0] > MERGE_TREE_MIN[0] || (v[0] === MERGE_TREE_MIN[0] && v[1] >= MERGE_TREE_MIN[1])
}

export function mergeTreeArgs(head: string, tip: string): string[] {
  // -z: NUL-separated, so paths with spaces / newlines survive. --messages is the default.
  return ['merge-tree', '--write-tree', '-z', head, tip]
}

export interface MergeTreeOut {
  tree: string
  /** Index entries of conflicted paths (stage 1 base · 2 ours · 3 theirs) */
  entries: { mode: string; oid: string; stage: number; path: string }[]
  messages: { paths: string[]; type: string; text: string }[]
}

/**
 * `git merge-tree --write-tree -z` output:
 *   <tree> NUL  (<mode> SP <oid> SP <stage> TAB <path> NUL)*  NUL
 *   (<count> NUL <path>{count} NUL... <type> NUL <message> NUL)*
 * (exit 0 = clean, 1 = conflicts; the shape is the same.)
 */
export function parseMergeTree(out: string): MergeTreeOut {
  const parts = out.split('\0')
  const res: MergeTreeOut = { tree: parts[0]?.trim() ?? '', entries: [], messages: [] }
  let i = 1
  for (; i < parts.length; i++) {
    const p = parts[i]
    if (p === '') {
      i++
      break
    }
    const m = /^(\d+) ([0-9a-f]+) (\d)\t([\s\S]*)$/.exec(p)
    if (m) res.entries.push({ mode: m[1], oid: m[2], stage: +m[3], path: m[4] })
  }
  while (i < parts.length) {
    const n = Number(parts[i])
    if (!Number.isInteger(n) || n < 1 || i + n + 2 > parts.length - 1) break
    const paths = parts.slice(i + 1, i + 1 + n)
    const type = parts[i + 1 + n] ?? ''
    const text = (parts[i + 2 + n] ?? '').trim()
    res.messages.push({ paths, type, text })
    i += n + 3
  }
  return res
}

/** `CONFLICT (contents)` → `content` (git's message says 「content」 for the same type). */
export function conflictType(type: string): string | null {
  const m = /^CONFLICT \(([^)]+)\)/.exec(type)
  if (!m) return null
  return m[1] === 'contents' ? 'content' : m[1]
}

/** Conflicted files with git's own words. Ranges are filled in later from the trial result. */
export function conflictFiles(mt: MergeTreeOut): PredictFile[] {
  const byPath = new Map<string, PredictFile>()
  for (const m of mt.messages) {
    const type = conflictType(m.type)
    if (!type) continue
    const path = m.paths[0]
    if (!path || byPath.has(path)) continue
    byPath.set(path, { path, type, text: m.text, ranges: [] })
  }
  // A conflicted index entry without a CONFLICT message (should not happen): still a conflict.
  for (const e of mt.entries) {
    if (!byPath.has(e.path)) byPath.set(e.path, { path: e.path, type: 'content', text: `CONFLICT in ${e.path}`, ranges: [] })
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * Line ranges of the conflicts in a merged file with markers, numbered as lines of the current
 * branch's side (the 「<<<<<<<」 part): what you would see opening the file before merging.
 */
export function conflictRanges(text: string): [number, number][] {
  const out: [number, number][] = []
  let ours = 0
  let mode: 'out' | 'ours' | 'base' | 'theirs' = 'out'
  let start = 0
  for (const line of text.split('\n')) {
    if (mode === 'out' && line.startsWith('<<<<<<<')) {
      mode = 'ours'
      start = ours + 1
      continue
    }
    if (mode === 'ours' && line.startsWith('|||||||')) {
      mode = 'base'
      continue
    }
    if ((mode === 'ours' || mode === 'base') && line.startsWith('=======')) {
      // An empty side (one deleted those lines): point at the line where it would be.
      out.push([start, Math.max(start, ours)])
      mode = 'theirs'
      continue
    }
    if (mode === 'theirs' && line.startsWith('>>>>>>>')) {
      mode = 'out'
      continue
    }
    if (mode === 'out' || mode === 'ours') ours++
  }
  return out
}

/** Fallback for git < 2.38: files changed on both sides since the merge base (maybe a conflict). */
export function overlapFiles(mine: string[], theirs: string[]): PredictFile[] {
  const other = new Set(theirs)
  return [...new Set(mine)]
    .filter((p) => other.has(p))
    .sort()
    .map((path) => ({ path, type: 'both-changed', text: t('predict.type.overlap', { path }), ranges: [] }))
}

/**
 * Which branches to try against the current one, in band order: the one picked from a branch menu,
 * the upstream, the default branch (origin/HEAD, else main · master), then other local branches.
 */
export function pickTargets(refs: RefList, opt: { picked?: string; defaultBranch?: string | null; max?: number } = {}): PredictTarget[] {
  const head = refs.head.branch
  if (!head || refs.head.detached) return []
  const byName = new Map<string, BranchRef>()
  for (const r of refs.refs) if (r.kind === 'local' || r.kind === 'remote') byName.set(r.name, r)
  const me = refs.refs.find((r) => r.kind === 'local' && r.name === head)
  const out: PredictTarget[] = []
  const add = (name: string | undefined | null, kind: TargetKind) => {
    if (!name || name === head || out.some((t) => t.name === name)) return
    const r = byName.get(name)
    if (!r) return
    out.push({ name, kind, tip: r.target })
  }
  add(opt.picked, 'picked')
  add(me?.upstream, 'upstream')
  const def = opt.defaultBranch ?? (byName.has('main') ? 'main' : byName.has('master') ? 'master' : null)
  add(def, 'default')
  // The local twin of the default (`main` when the default is `origin/main`) as well.
  if (def?.includes('/')) add(def.slice(def.indexOf('/') + 1), 'default')
  const max = opt.max ?? MAX_BRANCHES
  let n = 0
  for (const r of refs.refs) {
    if (r.kind !== 'local' || n >= max) continue
    const before = out.length
    add(r.name, 'branch')
    if (out.length > before) n++
  }
  return out
}

/** Short words for git's conflict types (the 「파일 보기」 list). */
export function typeWords(type: string): string {
  switch (type) {
    case 'content':
      return t('predict.type.content')
    case 'modify/delete':
      return t('predict.type.modifyDelete')
    case 'rename/delete':
      return t('predict.type.renameDelete')
    case 'rename/rename':
      return t('predict.type.renameRename')
    case 'add/add':
      return t('predict.type.addAdd')
    case 'binary':
      return t('predict.type.binary')
    case 'file/directory':
      return t('predict.type.fileDir')
    case 'both-changed':
      return t('predict.type.both')
    default:
      return type
  }
}

/** 「feature/refund 와 main 이 부딪힐 것 같아요 · 파일 2개」 */
export function clashTitle(head: string, item: Pick<PredictItem, 'target' | 'files' | 'exact'>): string {
  const n = item.files.length
  return item.exact
    ? t('predict.band.title', { head, target: item.target, n })
    : t('predict.band.titleMaybe', { head, target: item.target, n })
}

/** 1-12 · 40 · 7-9 */
export function rangeText(r: [number, number][]): string {
  return r.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(' · ')
}

/** Key of one (current tip, target tip) pair: 「닫기」 hides the band until either moves. */
export const laterKey = (it: Pick<PredictItem, 'target' | 'head' | 'tip'>) => `${it.target}\0${it.head}\0${it.tip}`

/** The item the band talks about: the first clash among picked · upstream · default not put off. */
export function bandItem(p: Prediction | undefined, later: Set<string> | string[]): PredictItem | null {
  if (!p) return null
  const off = later instanceof Set ? later : new Set(later)
  for (const kind of ['picked', 'upstream', 'default'] as TargetKind[]) {
    const it = p.items.find((x) => x.kind === kind && x.state === 'clash' && !off.has(laterKey(x)))
    if (it) return it
  }
  return null
}

/** Names of branches that would collide with the current one (sidebar · labels). */
export function clashNames(p: Prediction | undefined): Map<string, PredictItem> {
  const m = new Map<string, PredictItem>()
  for (const it of p?.items ?? []) if (it.state === 'clash') m.set(it.target, it)
  return m
}
