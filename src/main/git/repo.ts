import { basename, dirname } from 'node:path'
import { realpath, stat } from 'node:fs/promises'
import {
  parseWorktrees,
  WORKTREE_ARGS,
  blameArgs,
  compareArgs,
  fileLogArgs,
  parseBlame,
  parseFileLog,
  parseNameStatusZ,
  REFS_ARGS,
  STASH_ARGS,
  STATUS_ARGS,
  DIFF_MAX_BYTES,
  diffArgs,
  isUnbornError,
  logArgs,
  mergeNumstat,
  numstatArgs,
  parseNumstatZ,
  parseLog,
  parseRefs,
  parseShow,
  parseStashList,
  parseStatusV2,
  showArgs
} from '../../shared/gitParse'
import { parseDiff } from '../../shared/diff'
import { t } from '../../shared/i18n'
import type { BlameLine, ChangedFile, CommitDetail, DiffReq, FileRev, DiffResult, LogPage, OpenFailCode, RefList, RepoInfo, Result, WorkStatus, Worktree } from '../../shared/types'
import { openFailCode } from '../../shared/openFail'
import { textOf } from './bytes'
import { runGit } from './runGit'

const ok = <T>(value: T): Result<T> => ({ ok: true, value })
const fail = <T>(error: string, code?: OpenFailCode): Result<T> => ({ ok: false, error: error.trim() || 'git failed', ...(code ? { code } : {}) })

/**
 * A folder → its repository (`inside` = a sub-folder was asked for: the window offers the top level). Every failure says why, with a code
 * the window turns into a band (창 틀 12-15: a non-repository folder used to do nothing at all).
 */
export async function resolveRepo(path: string): Promise<Result<RepoInfo>> {
  try {
    const s = await stat(path)
    if (!s.isDirectory()) return fail(t('open.err.notFolder', { name: basename(path) }), 'not-dir')
  } catch {
    return fail(t('open.err.missing', { path }), 'missing')
  }
  // The .git folder itself was picked: open the repository it belongs to.
  const at = basename(path) === '.git' ? dirname(path) : path
  const r = await runGit(at, ['rev-parse', '--show-toplevel', '--show-prefix'], { quiet: true, timeoutMs: 10_000 })
  if (r.code !== 0) {
    const code = openFailCode(r.stderr)
    return fail(code === 'not-repo' ? t('open.err.notRepo', { name: basename(at) }) : lastLine(r.stderr) || t('err.gitExit', { code: r.code }), code)
  }
  const [root, prefix = ''] = r.stdout.split('\n')
  const inside = prefix.replace(/\/$/, '')
  return ok({ root, name: basename(root), ...(inside ? { inside } : {}) })
}

/** Which of these are inside a git work tree now (최근 목록: the others are dimmed). */
export async function checkRepos(paths: string[]): Promise<boolean[]> {
  return Promise.all(
    paths.slice(0, 50).map(async (p) => {
      try {
        if (!(await stat(p)).isDirectory()) return false
      } catch {
        return false
      }
      const r = await runGit(p, ['rev-parse', '--is-inside-work-tree'], { quiet: true, timeoutMs: 5000 })
      return r.code === 0 && r.stdout.trim() === 'true'
    })
  )
}

function lastLine(s: string): string {
  return (s.trim().split('\n').pop() ?? '').trim()
}

export async function readLog(repo: string, skip: number, limit: number): Promise<Result<LogPage>> {
  const r = await runGit(repo, logArgs(skip, limit))
  if (r.code !== 0) {
    if (isUnbornError(r.stderr)) return ok({ commits: [], end: true })
    return fail(r.stderr)
  }
  const commits = parseLog(r.stdout)
  return ok({ commits, end: commits.length < limit })
}

export async function readRefs(repo: string): Promise<Result<RefList>> {
  const [refs, head, hash, remotes, stash, trees] = await Promise.all([
    runGit(repo, REFS_ARGS),
    runGit(repo, ['symbolic-ref', '-q', 'HEAD']),
    runGit(repo, ['rev-parse', '-q', '--verify', 'HEAD']),
    runGit(repo, ['remote'], { quiet: true }),
    runGit(repo, STASH_ARGS),
    runGit(repo, WORKTREE_ARGS, { quiet: true })
  ])
  if (refs.code !== 0) return fail(refs.stderr)
  const list = parseRefs(refs.stdout, head.code === 0 ? head.stdout : '', hash.code === 0 ? hash.stdout : '')
  list.remotes = remotes.code === 0 ? remotes.stdout.split('\n').filter(Boolean) : []
  list.stashes = stash.code === 0 ? parseStashList(stash.stdout) : []
  list.worktrees = trees.code === 0 ? await otherFolders(repo, parseWorktrees(trees.stdout)) : []
  return ok(list)
}

/** Not this folder, and only those that are there: git keeps listing a deleted one until it is pruned. */
async function otherFolders(repo: string, all: Worktree[]): Promise<Worktree[]> {
  const real = (p: string) => realpath(p).catch(() => null)
  const [here, ...paths] = await Promise.all([repo, ...all.map((w) => w.path)].map(real))
  return all.filter((_, i) => paths[i] !== null && paths[i] !== here)
}

export async function readCommit(repo: string, hash: string, quiet = false): Promise<Result<CommitDetail>> {
  if (!/^[0-9a-f]{4,64}$/i.test(hash)) return fail(t('err.badHash'))
  const [r, n] = await Promise.all([runGit(repo, showArgs(hash), { quiet }), runGit(repo, numstatArgs(hash), { quiet: true })])
  if (r.code !== 0) return fail(r.stderr)
  const d = parseShow(r.stdout)
  if (n.code === 0) d.files = mergeNumstat(d.files, parseNumstatZ(n.stdout))
  if (d.parents.length === 3) d.files.push(...(await newFilesOfStash(repo, d.parents[2])))
  return ok(d)
}

/** `git stash -u` keeps new files in a third parent of their own, which `git show <stash>` never mentions. */
async function newFilesOfStash(repo: string, hash: string): Promise<CommitDetail['files']> {
  const [r, n] = await Promise.all([runGit(repo, showArgs(hash), { quiet: true }), runGit(repo, numstatArgs(hash), { quiet: true })])
  if (r.code !== 0) return []
  const d = parseShow(r.stdout)
  if (d.parents.length || !/^untracked files on /.test(d.message)) return []
  return (n.code === 0 ? mergeNumstat(d.files, parseNumstatZ(n.stdout)) : d.files).map((f) => ({ ...f, at: hash }))
}

/** One file's diff (M3). `git diff --no-index` exits 1 when files differ — that is success. */
export async function readDiff(repo: string, req: DiffReq, quiet = false, ws = false): Promise<Result<DiffResult>> {
  if (req.kind === 'commit' && ![req.hash, req.at ?? req.hash].every((h) => /^[0-9a-f]{4,64}$/i.test(h))) return fail(t('err.badHash'))
  if (req.kind === 'range' && ![req.base, req.tip].every((h) => /^[0-9a-f]{4,64}$/i.test(h))) return fail(t('err.badHash'))
  if (req.kind === 'against' && !isHash(req.hash)) return fail(t('err.badHash'))
  if (!req.path) return fail(t('err.noFile'))
  const r = await runGit(repo, diffArgs(req, ws), { maxBytes: DIFF_MAX_BYTES, raw: true, quiet })
  const okCode = r.code === 0 || (req.kind === 'work' && req.untracked && r.code === 1)
  if (!okCode && !r.truncated) return fail(r.stderr)
  // Lines picked from it are written back: no byte may be lost.
  let text = textOf(r.raw!)
  if (r.truncated) text = text.slice(0, text.lastIndexOf('\n') + 1)
  const files = parseDiff(text)
  return ok({ file: files[0] ?? null, truncated: !!r.truncated })
}

const isHash = (h: string) => /^[0-9a-f]{4,64}$/i.test(h)
/** How far 「파일 기록」 goes back, and how much of a file 「blame」 reads. */
const FILE_LOG = 500
const BLAME_MAX_BYTES = 16 * 1024 * 1024

/** 「작업 폴더와 비교」: what differs between a commit and the files on disk (12-16). */
export async function readCompare(repo: string, hash: string, quiet = false): Promise<Result<ChangedFile[]>> {
  if (!isHash(hash)) return fail(t('err.badHash'))
  const [r, n] = await Promise.all([runGit(repo, compareArgs(hash, '--name-status'), { quiet }), runGit(repo, compareArgs(hash, '--numstat'), { quiet: true })])
  if (r.code !== 0) return fail(r.stderr)
  const files = parseNameStatusZ(r.stdout)
  return ok(n.code === 0 ? mergeNumstat(files, parseNumstatZ(n.stdout)) : files)
}

export async function readFileLog(repo: string, path: string, rev?: string): Promise<Result<FileRev[]>> {
  if (!path || path.includes('\0')) return fail(t('err.noFile'))
  if (rev !== undefined && !isHash(rev)) return fail(t('err.badHash'))
  const r = await runGit(repo, fileLogArgs(path, FILE_LOG, rev))
  if (r.code !== 0) return isUnbornError(r.stderr) ? ok([]) : fail(r.stderr)
  return ok(parseFileLog(r.stdout))
}

export async function readBlame(repo: string, path: string, rev?: string): Promise<Result<BlameLine[]>> {
  if (!path || path.includes('\0')) return fail(t('err.noFile'))
  if (rev !== undefined && !isHash(rev)) return fail(t('err.badHash'))
  const r = await runGit(repo, blameArgs(path, rev), { maxBytes: BLAME_MAX_BYTES })
  if (r.code !== 0 && !r.truncated) return fail(lastLine(r.stderr))
  return ok(parseBlame(r.stdout))
}

export async function readStatus(repo: string, quiet = false): Promise<Result<WorkStatus>> {
  const r = await runGit(repo, STATUS_ARGS, { quiet })
  if (r.code !== 0) return fail(r.stderr)
  return ok(parseStatusV2(r.stdout))
}
