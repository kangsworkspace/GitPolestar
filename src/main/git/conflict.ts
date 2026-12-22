// Conflict reads (M4a): which operation stopped (from the files git leaves in .git), and the
// 3-way document of one conflicted file (`git merge-file -p --diff3` over the :1: :2: :3: blobs).
import { lstat, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  cleanMessage,
  isLineMergeable,
  LABELS,
  MARKER,
  parseMerged,
  type BlobInfo,
  type ConflictOp,
  type ConflictSide,
  type ConflictState,
  type MergeDoc
} from '../../shared/conflict'
import { t } from '../../shared/i18n'
import type { Result } from '../../shared/types'
import { commandFor, type WriteAction } from '../../shared/commands'
import { bytesOf, textOf } from './bytes'
import { runGit, type GitResult } from './runGit'

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = <T>(error: string): Result<T> => ({ ok: false, error: error.trim() || 'git failed' })
const short = (h: string) => h.slice(0, 7)

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p)
    return true
  } catch {
    return false
  }
}

async function text(p: string): Promise<string | null> {
  try {
    return await readFile(p, 'utf8')
  } catch {
    return null
  }
}

export async function gitDir(root: string): Promise<string | null> {
  const r = await runGit(root, ['rev-parse', '--git-dir'], { quiet: true })
  if (r.code !== 0) return null
  const g = r.stdout.trim()
  return isAbsolute(g) ? g : resolve(root, g)
}

async function headBranch(root: string): Promise<string | null> {
  const r = await runGit(root, ['symbolic-ref', '-q', '--short', 'HEAD'], { quiet: true })
  return r.code === 0 ? r.stdout.trim() : null
}

async function revParse(root: string, rev: string): Promise<string | null> {
  const r = await runGit(root, ['rev-parse', '-q', '--verify', `${rev}^{commit}`], { quiet: true })
  return r.code === 0 ? r.stdout.trim() : null
}

async function subject(root: string, hash: string): Promise<string | undefined> {
  const r = await runGit(root, ['log', '-1', '--format=%s', hash, '--'], { quiet: true })
  return r.code === 0 ? r.stdout.trim() : undefined
}

/** A friendly name for a commit: a local branch on it, else a remote one, else the short hash. */
async function nameAt(root: string, hash: string): Promise<string> {
  const r = await runGit(root, ['for-each-ref', `--points-at=${hash}`, '--format=%(refname)', 'refs/heads', 'refs/remotes'], { quiet: true })
  if (r.code === 0) {
    const refs = r.stdout.split('\n').filter(Boolean)
    const local = refs.find((x) => x.startsWith('refs/heads/'))
    if (local) return local.slice(11)
    const remote = refs.find((x) => x.startsWith('refs/remotes/') && !x.endsWith('/HEAD'))
    if (remote) return remote.slice(13)
  }
  return short(hash)
}

async function hasUnmerged(root: string): Promise<boolean> {
  const r = await runGit(root, ['ls-files', '-u', '-z'], { quiet: true })
  return r.code === 0 && r.stdout.length > 0
}

export interface ConflictHint {
  /** The app's last stash pop / apply that stopped on conflicts */
  stash?: string
}

/**
 * What is stopped right now, or null. Works the same for conflicts the app caused and ones made
 * in a terminal (the .git watcher reloads when these files appear).
 */
export async function readConflictState(root: string, hint: ConflictHint = {}): Promise<ConflictState | null> {
  const g = await gitDir(root)
  if (!g) return null
  const branch = await headBranch(root)
  const head = await revParse(root, 'HEAD')
  const here: ConflictSide = { name: branch ?? (head ? short(head) : 'HEAD'), stage: 2, hash: head ?? undefined }

  // rebase (merge backend: rebase-merge/, apply backend: rebase-apply/)
  for (const dir of ['rebase-merge', 'rebase-apply']) {
    const d = join(g, dir)
    if (!(await exists(d))) continue
    const merge = dir === 'rebase-merge'
    // `git am` stops in the same folder; only its own --skip · --abort work.
    if (!merge && (await exists(join(d, 'applying')))) {
      const n = (await text(join(d, 'next')))?.trim()
      return {
        op: 'am',
        mine: here,
        incoming: { name: ((await text(join(d, 'final-commit'))) ?? '').split('\n')[0].trim() || t('merge.incoming'), stage: 3 },
        key: `am:${n}:${head ?? ''}`,
        canSkip: true,
        canContinue: true
      }
    }
    const at = Number((await text(join(d, merge ? 'msgnum' : 'next')))?.trim() ?? NaN)
    // Commits only: git counts its `exec` lines (rewording) as steps too.
    const done = merge ? commitLines(await text(join(d, 'done'))) : 0
    const n = done || at
    const m = done ? done + commitLines(await text(join(d, 'git-rebase-todo'))) : Number((await text(join(d, merge ? 'end' : 'last')))?.trim() ?? NaN)
    const headName = (await text(join(d, 'head-name')))?.trim().replace(/^refs\/heads\//, '')
    const onto = (await text(join(d, 'onto')))?.trim()
    const stopped = ((await text(join(g, 'REBASE_HEAD'))) ?? (await text(join(d, 'stopped-sha'))) ?? '').trim()
    const stoppedHash = stopped ? ((await revParse(root, stopped)) ?? undefined) : undefined
    const subj = stoppedHash ? await subject(root, stoppedHash) : undefined
    const ontoName = onto ? await nameAt(root, onto) : 'onto'
    const msg = await text(join(d, 'message'))
    const mineName = headName && headName !== 'detached HEAD' ? headName : stoppedHash ? short(stoppedHash) : 'HEAD'
    return {
      op: 'rebase',
      // rebase re-applies my commit (stage 3) on top of the branch being built (stage 2)
      mine: { name: mineName, stage: 3, hash: stoppedHash },
      incoming: { name: ontoName, stage: 2, hash: onto },
      step: Number.isFinite(n) && Number.isFinite(m) ? { n, m, subject: subj, hash: stoppedHash } : undefined,
      message: msg ? cleanMessage(msg) : subj,
      key: `rebase:${onto ?? ''}:${at}:${stoppedHash ?? ''}`,
      canSkip: true,
      canContinue: true,
      branch: mineName
    }
  }

  const mh = (await text(join(g, 'MERGE_HEAD')))?.trim().split('\n')[0]
  if (mh) {
    const raw = (await text(join(g, 'MERGE_MSG'))) ?? ''
    const named = /^Merge (?:remote-tracking )?branch '([^']+)'/.exec(raw)?.[1]
    return {
      op: 'merge',
      mine: here,
      incoming: { name: named ?? (await nameAt(root, mh)), stage: 3, hash: mh },
      message: cleanMessage(raw),
      key: `merge:${mh}`,
      canSkip: false,
      canContinue: true
    }
  }

  for (const [file, op] of [
    ['CHERRY_PICK_HEAD', 'cherry-pick'],
    ['REVERT_HEAD', 'revert']
  ] as const) {
    const h = (await text(join(g, file)))?.trim()
    if (!h) continue
    const s = await subject(root, h)
    return {
      op,
      mine: here,
      incoming: { name: `${short(h)}${s ? ` ${s}` : ''}`, stage: 3, hash: h },
      message: cleanMessage((await text(join(g, 'MERGE_MSG'))) ?? ''),
      key: `${op}:${h}`,
      canSkip: true,
      canContinue: true
    }
  }

  // stash pop / apply (and anything else that leaves unmerged entries without a state file)
  if (await hasUnmerged(root)) {
    const op: ConflictOp = hint.stash ? 'stash' : 'unknown'
    return {
      op,
      mine: here,
      incoming: { name: hint.stash ?? t('merge.incoming'), stage: 3 },
      key: `${op}:${head ?? ''}:${hint.stash ?? ''}`,
      stashRef: hint.stash,
      canSkip: false,
      canContinue: false
    }
  }
  return null
}

/** Where the commit message for --continue lives, so an edited one can be written first. */
export async function messageFile(root: string, op: string): Promise<string | null> {
  const g = await gitDir(root)
  if (!g) return null
  if (op === 'rebase') {
    for (const dir of ['rebase-merge', 'rebase-apply']) if (await exists(join(g, dir))) return join(g, dir, 'message')
    return null
  }
  return join(g, 'MERGE_MSG')
}

interface Stage {
  mode: string
  hash: string
}

/** `git ls-files -u` for one path: stage → (mode, blob). */
async function stagesOf(root: string, path: string): Promise<Map<number, Stage>> {
  const r = await runGit(root, ['ls-files', '-u', '-z', '--', path], { quiet: true })
  const out = new Map<number, Stage>()
  if (r.code !== 0) return out
  for (const rec of r.stdout.split('\0')) {
    // <mode> SP <object> SP <stage> TAB <file>
    const m = /^(\d+) ([0-9a-f]+) (\d)\t(.*)$/s.exec(rec)
    if (m && m[4] === path) out.set(Number(m[3]), { mode: m[1], hash: m[2] })
  }
  return out
}

/** A submodule: the index holds the commit it is at, not a file. */
const GITLINK = '160000'

/** Blob as raw bytes (git cat-file), so binary files are seen as such. */
async function blobBytes(root: string, hash: string): Promise<Buffer> {
  const r = await runGit(root, ['cat-file', 'blob', hash], { quiet: true, raw: true })
  return r.raw ?? Buffer.from(r.stdout, 'utf8')
}

const commitLines = (todo: string | null | undefined) => (todo ?? '').split('\n').filter((l) => /^(p|pick|r|reword|e|edit|s|squash|f|fixup|m|merge)\s/.test(l)).length
const noEol = (b: Buffer) => b.length > 0 && b[b.length - 1] !== 10
const isBinary = (b: Buffer) => b.subarray(0, 8000).includes(0)

function info(hash: string, b: Buffer): BlobInfo {
  const binary = isBinary(b)
  return { hash, size: b.length, binary, head: binary ? undefined : b.toString('utf8').split('\n').slice(0, 12).join('\n') }
}

/**
 * A whole file from one side, then resolved. A submodule can't be checked out like that (git says nothing and leaves
 * mine): the commit of that side goes into the index.
 */
export async function takeSide(root: string, a: Extract<WriteAction, { kind: 'checkout-side' }>, exec: (args: string[]) => Promise<GitResult>): Promise<GitResult> {
  const s = (await stagesOf(root, a.path)).get(a.flag === '--ours' ? 2 : 3)
  if (s?.mode === GITLINK) return exec(['update-index', '--add', '--cacheinfo', `${GITLINK},${s.hash},${a.path}`])
  const { args, more = [] } = commandFor(a)
  const r = await exec(args)
  return r.code === 0 ? exec(more[0]) : r
}

/** git drops lines that start with # when it goes on (「#123 fix」): for such a message another character comments. */
export function continueConfig(message: string): string[] {
  if (!/^#/m.test(message)) return []
  const c = [...';@!$%^&|:'].find((x) => !message.split('\n').some((l) => l.startsWith(x)))
  return c ? ['-c', `core.commentChar=${c}`] : []
}

/** The 3-way document of one conflicted file, with sides named for this conflict. */
export async function readMergeDoc(root: string, path: string, c: Pick<ConflictState, 'mine' | 'incoming'>): Promise<Result<MergeDoc>> {
  if (!path || path.includes('\0')) return fail(t('err.noFile'))
  const st = await stagesOf(root, path)
  if (!st.size) return fail(t('merge.err.notConflicted', { path }))
  const xy = xyOf(st)
  const get = async (n: number) => {
    const s = st.get(n)
    return s ? { s, b: s.mode === GITLINK ? Buffer.from(s.hash) : await blobBytes(root, s.hash) } : null
  }
  const [b1, bm, bi] = await Promise.all([get(1), get(c.mine.stage), get(c.incoming.stage)])
  const mine = bm ? info(bm.s.hash, bm.b) : null
  const incoming = bi ? info(bi.s.hash, bi.b) : null
  if (!mine || !incoming) return ok({ path, xy, kind: 'one-sided', mine, incoming })
  // A symlink · submodule has no lines to mix: one side, whole.
  const plain = [bm!, bi!].every((x) => x.s.mode.startsWith('100'))
  if (mine.binary || incoming.binary || (b1 && isBinary(b1.b)) || !isLineMergeable(xy) || !plain) {
    return ok({ path, xy, kind: mine.binary || incoming.binary ? 'binary' : 'one-sided', mine, incoming })
  }
  const dir = await mkdtemp(join(tmpdir(), 'tail-merge-'))
  try {
    const f = { mine: join(dir, 'mine'), base: join(dir, 'base'), inc: join(dir, 'incoming') }
    await Promise.all([writeFile(f.mine, bm!.b), writeFile(f.base, b1?.b ?? Buffer.alloc(0)), writeFile(f.inc, bi!.b)])
    const r = await runGit(
      root,
      ['merge-file', '-p', '--diff3', `--marker-size=${MARKER}`, '-L', LABELS.mine, '-L', LABELS.base, '-L', LABELS.incoming, f.mine, f.base, f.inc],
      { quiet: true, raw: true }
    )
    // Exit code = number of conflicts (capped at 127); negative / signal = error.
    if (r.code === null || r.code > 127) return fail(r.stderr || t('merge.err.mergeFile'))
    return ok({ path, xy, kind: 'text', mine, incoming, merged: { ...parseMerged(textOf(r.raw!)), noEol: { m: noEol(bm!.b), i: noEol(bi!.b) } }, count: r.code })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function xyOf(st: Map<number, Stage>): string {
  const a = st.has(1)
  const o = st.has(2)
  const t = st.has(3)
  if (a && o && t) return 'UU'
  if (!a && o && t) return 'AA'
  if (a && !o && t) return 'DU'
  if (a && o && !t) return 'UD'
  if (!a && o && !t) return 'AU'
  if (!a && !o && t) return 'UA'
  return 'DD'
}

/** Write the merge view's result (text from bytes.ts) into the working file (inside the repository only). */
export async function writeWorkFile(root: string, path: string, content: string): Promise<void> {
  const full = resolve(root, path)
  const rel = relative(root, full)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('.git')) throw new Error(t('err.outside'))
  // Through a symlink the file it points to would be written.
  if ((await lstat(full).catch(() => null))?.isSymbolicLink()) throw new Error(t('err.outside'))
  await writeFile(full, bytesOf(content))
}
