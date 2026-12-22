// ⌘K 찾기 (M5) — what the window can't find in the commits it has loaded: older commits by
// message or hash, the tracked files, and the last commit that touched a file.
import type { FoundCommit } from '../../shared/types'
import { runGit } from './runGit'

const q = { quiet: true, timeoutMs: 10_000 }
const MAX_COMMITS = 30
const MAX_FILES = 200_000

const SEP = '\x1f'

export async function findInRepo(root: string, query: string): Promise<FoundCommit[]> {
  const text = query.trim()
  if (text.length < 2 || text.length > 200 || text.includes('\0')) return []
  const out: FoundCommit[] = []
  const seen = new Set<string>()
  const fmt = `--format=%H${SEP}%s${SEP}%an${SEP}%at`
  const take = (stdout: string) => {
    for (const line of stdout.split('\n')) {
      const [hash, subject, author, at] = line.split(SEP)
      if (!hash || seen.has(hash)) continue
      seen.add(hash)
      out.push({ hash, subject: subject ?? '', author: author ?? '', time: Number(at) || 0 })
    }
  }
  if (/^[0-9a-f]{4,40}$/i.test(text)) {
    const r = await runGit(root, ['-c', 'log.showSignature=false', 'log', '-1', '--no-walk', fmt, `${text}^{commit}`, '--'], q)
    if (r.code === 0) take(r.stdout)
  }
  // --fixed-strings: the query is text, not a pattern. Every branch and tag; not the stash, whose inner commits (「index on …」) nobody wrote.
  const by = (what: string) => runGit(root, ['-c', 'log.showSignature=false', 'log', '--exclude=refs/stash', '--all', '-i', '--fixed-strings', what, `-n${MAX_COMMITS}`, fmt, '--'], q)
  for (const r of await Promise.all([by(`--grep=${text}`), by(`--author=${text}`)])) if (r.code === 0) take(r.stdout)
  return out.slice(0, MAX_COMMITS)
}

export async function listFiles(root: string): Promise<string[]> {
  const r = await runGit(root, ['-c', 'core.quotePath=false', 'ls-files', '-z'], { ...q, maxBytes: 32 * 1024 * 1024 })
  if (r.code !== 0 && !r.truncated) return []
  return r.stdout.split('\0').filter(Boolean).slice(0, MAX_FILES)
}

export async function lastTouch(root: string, path: string): Promise<string | null> {
  if (!path || path.includes('\0') || path.startsWith('-')) return null
  const r = await runGit(root, ['log', '-1', '--format=%H', '--', path], q)
  return r.code === 0 ? r.stdout.trim() || null : null
}
