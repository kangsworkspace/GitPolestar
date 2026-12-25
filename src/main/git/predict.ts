// 충돌 미리 알림 (M4c): trial merges of the current branch with its upstream · the default branch ·
// a picked branch · the other local branches. No Electron imports (tests drive it directly).
//
// `git merge-tree --write-tree` merges in memory: the working tree, the index and the refs are not
// touched. It does write the merged blobs / trees into the object store — so the app points
// GIT_OBJECT_DIRECTORY at a temporary folder (the repository's own objects as an alternate) and
// throws it away: the repository is left byte-for-byte as it was.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { t } from '../../shared/i18n'
import {
  conflictFiles,
  conflictRanges,
  hasMergeTree,
  mergeTreeArgs,
  overlapFiles,
  parseGitVersion,
  parseMergeTree,
  pickTargets,
  type PredictFile,
  type PredictItem,
  type PredictTarget,
  type Prediction
} from '../../shared/predict'
import type { RefList } from '../../shared/types'
import { readConflictState } from './conflict'
import { readRefs } from './repo'
import { gitBinary, runGit } from './runGit'

const q = { quiet: true, timeoutMs: 20_000 }
/** Content conflicts whose line ranges are read (the rest show the file only). */
const RANGE_FILES = 20

let version: { bin: string; ok: boolean; v: string } | null = null

/** Does this git have `merge-tree --write-tree`? (Asked once per git binary.) */
export async function mergeTreeSupported(root: string): Promise<{ ok: boolean; version: string }> {
  // 「git」 can be another one once the terminal's PATH is read (shellPath.ts).
  const bin = `${gitBinary()}\0${process.env.PATH}`
  if (!version || version.bin !== bin || process.env.TAIL_PREDICT_OLD_GIT) {
    const r = await runGit(root, ['--version'], q)
    const v = r.stdout.trim()
    version = { bin, ok: !process.env.TAIL_PREDICT_OLD_GIT && hasMergeTree(parseGitVersion(v)), v }
  }
  return { ok: version.ok, version: version.v }
}

/** Results per (current tip, target tip): a reload with nothing new costs no git at all. */
const cache = new Map<string, PredictItem>()
const CACHE_MAX = 400

function remember(key: string, it: PredictItem): void {
  cache.set(key, it)
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!)
}

export function clearPredictCache(): void {
  cache.clear()
}

async function objectsDir(root: string): Promise<string | null> {
  const r = await runGit(root, ['rev-parse', '--git-path', 'objects'], q)
  if (r.code !== 0) return null
  const p = r.stdout.trim()
  return isAbsolute(p) ? p : resolve(root, p)
}

async function defaultBranch(root: string, remotes: string[], upstreamRemote?: string): Promise<string | null> {
  for (const remote of [upstreamRemote, 'origin', ...remotes]) {
    if (!remote) continue
    const r = await runGit(root, ['symbolic-ref', '-q', '--short', `refs/remotes/${remote}/HEAD`], q)
    if (r.code === 0 && r.stdout.trim()) return r.stdout.trim()
  }
  return null
}

/** One target against HEAD. `env` holds the throwaway object folder. */
async function tryOne(root: string, head: string, to: PredictTarget & { tip: string }, exact: boolean, env: () => Promise<Record<string, string> | null>): Promise<PredictItem> {
  const t0 = performance.now()
  const base: Omit<PredictItem, 'state' | 'ms'> = { target: to.name, kind: to.kind, head, tip: to.tip, files: [], exact }
  const done = (state: PredictItem['state'], extra: Partial<PredictItem> = {}): PredictItem => ({
    ...base,
    state,
    ms: Math.round(performance.now() - t0),
    ...extra
  })
  const mb = await runGit(root, ['merge-base', head, to.tip], q)
  const mbase = mb.stdout.trim()
  if (mb.code === 0 && mbase === to.tip) return done('contained')
  if (mb.code === 0 && mbase === head) return done('ff')
  if (!exact) {
    // git < 2.38: files both sides changed since the merge base. Not a verdict — 「could」.
    if (mb.code !== 0 || !mbase) return done('error', { error: t('predict.err.noBase') })
    const [a, b] = await Promise.all([
      runGit(root, ['diff', '--name-only', '-z', '--no-renames', mbase, head], q),
      runGit(root, ['diff', '--name-only', '-z', '--no-renames', mbase, to.tip], q)
    ])
    const files = overlapFiles(a.stdout.split('\0').filter(Boolean), b.stdout.split('\0').filter(Boolean))
    return done(files.length ? 'clash' : 'clean', { files })
  }
  const e = await env()
  if (!e) return done('error', { error: t('predict.err.temp') })
  const r = await runGit(root, mergeTreeArgs(head, to.tip), { ...q, env: e })
  if (r.code !== 0 && r.code !== 1) return done('error', { error: (r.stderr || 'merge-tree failed').trim().split('\n')[0] })
  const mt = parseMergeTree(r.stdout)
  if (r.code === 0) return done('clean')
  const files: PredictFile[] = conflictFiles(mt)
  // Where in the file: the trial result has the conflict markers (read from the throwaway objects).
  for (const f of files.filter((x) => x.type === 'content').slice(0, RANGE_FILES)) {
    const blob = await runGit(root, ['cat-file', 'blob', `${mt.tree}:${f.path}`], { ...q, env: e, maxBytes: 4 << 20 })
    if (blob.code === 0 && !blob.stdout.includes('\0')) f.ranges = conflictRanges(blob.stdout)
  }
  return done('clash', { files })
}

/** Only the branch that was dragged */
function pair(refs: RefList, name: string | undefined): PredictTarget[] {
  const r = refs.refs.find((x) => (x.kind === 'local' || x.kind === 'remote') && x.name === name)
  return r ? [{ name: r.name, kind: 'picked', tip: r.target }] : []
}

/** What the current branch is tried against */
async function around(root: string, refs: RefList, branch: string, opt: { picked?: string; max?: number }): Promise<PredictTarget[]> {
  const me = refs.refs.find((r) => r.kind === 'local' && r.name === branch)
  const def = await defaultBranch(root, refs.remotes ?? [], me?.upstreamRemote)
  return pickTargets(refs, { picked: opt.picked, defaultBranch: def, max: opt.max })
}

/**
 * Trial-merge the current branch with each target. Skips (with a reason) when stopped on conflicts
 * or not on a branch. `picked` is a branch the user asked about (branch menu 「충돌 미리 보기」).
 * `into`: that pair alone, as if `into` were checked out (드래그로 병합).
 */
export async function predict(root: string, opt: { picked?: string; max?: number; into?: string } = {}): Promise<Prediction> {
  const t0 = performance.now()
  const none = (skipped: string, branch: string | null = null, head = ''): Prediction => ({
    branch,
    head,
    items: [],
    method: 'none',
    skipped,
    ms: Math.round(performance.now() - t0)
  })
  if (await readConflictState(root)) return none(t('predict.skip.conflict'))
  const refs = await readRefs(root)
  if (!refs.ok) return none(refs.error)
  const onto = opt.into === undefined ? undefined : refs.value.refs.find((r) => r.kind === 'local' && r.name === opt.into)
  const head = (opt.into === undefined ? refs.value.head.hash : onto?.target) ?? ''
  const branch = opt.into ?? (refs.value.head.detached ? null : (refs.value.head.branch ?? null))
  if (!branch || !head) return none(t('predict.skip.noBranch'), branch, head)
  const targets = onto ? pair(refs.value, opt.picked) : await around(root, refs.value, branch, opt)
  const sup = await mergeTreeSupported(root)

  let tmp: string | null = null
  let envP: Promise<Record<string, string> | null> | null = null
  const env = () =>
    (envP ??= (async () => {
      const objects = await objectsDir(root)
      if (!objects) return null
      tmp = await mkdtemp(join(tmpdir(), 'gp-predict-'))
      return { GIT_OBJECT_DIRECTORY: tmp, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects }
    })())
  const items: PredictItem[] = []
  try {
    for (const t of targets) {
      if (!t.tip || t.tip === head) continue
      const key = `${root}\0${head}\0${t.tip}\0${sup.ok ? 'x' : 'o'}`
      const hit = cache.get(key)
      if (hit) {
        items.push({ ...hit, target: t.name, kind: t.kind })
        continue
      }
      const it = await tryOne(root, head, t as PredictTarget & { tip: string }, sup.ok, env)
      if (it.state !== 'error') remember(key, it)
      items.push(it)
    }
  } finally {
    if (tmp) await rm(tmp, { recursive: true, force: true })
  }
  return { branch, head, items, method: sup.ok ? 'merge-tree' : 'overlap', ms: Math.round(performance.now() - t0) }
}
