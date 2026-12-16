// interactive rebase reads (M4b): the commits 「여기서부터 다시 정리…」 would rewrite.
import { t } from '../../shared/i18n'
import type { PlanCommit, RebasePlan } from '../../shared/rebase'
import type { Result } from '../../shared/types'
import { readConflictState } from './conflict'
import { runGit } from './runGit'

/** More than this and the list would not fit a screen anyway — the terminal is better for it. */
export const PLAN_MAX = 200

const q = { quiet: true }

/**
 * The plan for rewriting `from` and everything after it up to HEAD. `from` must be an ancestor of
 * HEAD with only plain commits in between (merge commits would be flattened by a plain rebase -i).
 */
export async function readRebasePlan(root: string, from: string): Promise<Result<RebasePlan>> {
  const fail = (error: string): Result<RebasePlan> => ({ ok: false, error })
  const head = (await runGit(root, ['rev-parse', '-q', '--verify', 'HEAD'], q)).stdout.trim()
  if (!head) return fail(t('common.noCommits'))
  const full = (await runGit(root, ['rev-parse', '-q', '--verify', `${from}^{commit}`], q)).stdout.trim()
  if (!full) return fail(t('rebase.err.notFound'))
  const br = await runGit(root, ['symbolic-ref', '-q', '--short', 'HEAD'], q)
  const branch = br.code === 0 ? br.stdout.trim() : null
  const plan = (commits: PlanCommit[], base: string | null, baseName: string, dirty: number, problem?: string): Result<RebasePlan> => ({
    ok: true,
    value: { base, baseName, branch, head, commits, dirty, problem }
  })

  if ((await runGit(root, ['merge-base', '--is-ancestor', full, 'HEAD'], q)).code !== 0) {
    return fail(t('rebase.err.notAncestor', { hash: full.slice(0, 7), branch: branch ?? 'HEAD' }))
  }
  const parent = (await runGit(root, ['rev-parse', '-q', '--verify', `${full}^`], q)).stdout.trim() || null
  const range = parent ? [`${parent}..HEAD`] : ['HEAD']
  const sep = '\x1f'
  const end = '\x1e'
  const log = await runGit(root, ['log', '--reverse', `--format=%H${sep}%P${sep}%an${sep}%at${sep}%s${sep}%B${end}`, ...range, '--'], q)
  if (log.code !== 0) return fail(log.stderr.trim() || t('rebase.err.log'))
  const rows = log.stdout.split(end).map((r) => r.replace(/^\n/, '')).filter(Boolean)
  // Not on any remote branch = not pushed yet.
  const local = await runGit(root, ['rev-list', ...range, '--not', '--remotes'], q)
  const unpushed = new Set(local.code === 0 ? local.stdout.split('\n').filter(Boolean) : [])
  const commits: PlanCommit[] = []
  let merges = 0
  for (const r of rows) {
    const [hash, parents, author, at, subject, message] = r.split(sep)
    if ((parents ?? '').trim().split(' ').filter(Boolean).length > 1) merges++
    commits.push({ hash, subject, message: (message ?? '').trim(), author, time: Number(at), pushed: !unpushed.has(hash) })
  }
  const st = await runGit(root, ['status', '--porcelain=v1', '-uno'], q)
  const dirty = st.code === 0 ? st.stdout.split('\n').filter(Boolean).length : 0
  let baseName = t('rebase.firstCommit')
  if (parent) {
    const at = await runGit(root, ['for-each-ref', `--points-at=${parent}`, '--format=%(refname:short)', 'refs/heads', 'refs/remotes'], q)
    const names = at.stdout.split('\n').filter((n) => n && !n.endsWith('/HEAD'))
    baseName = names[0] ? `${names[0]}(${parent.slice(0, 7)})` : parent.slice(0, 7)
  }
  let problem: string | undefined
  if (await readConflictState(root)) problem = t('rebase.err.stopped')
  else if (merges) problem = t('rebase.err.merges', { n: merges })
  else if (commits.length > PLAN_MAX) problem = t('rebase.err.tooMany', { n: commits.length, max: PLAN_MAX })
  return plan(commits, parent, baseName, dirty, problem)
}
