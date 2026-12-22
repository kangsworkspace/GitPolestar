// Push rejected (M5): is the remote ahead because someone else pushed, or because this branch was
// rewritten (rebase · 다시 정리 · amend) and the remote still has the old commits? 「pull 후 다시
// push」 is right only for the first — after a rebase it merges the old commits back in.
import { runGit } from './runGit'
import { shortRemoteBranch, type PushGap } from '../../shared/pushGap'

const q = { quiet: true, timeoutMs: 20_000 }
const REFLOG = 200
/** Named in the band; the rest are counted */
const LOST = 4

export async function pushGap(root: string, remote: string, branch: string): Promise<PushGap> {
  const local = `refs/heads/${branch}`
  const theirsRef = `refs/remotes/${remote}/${branch}`
  const gap: PushGap = { remote: shortRemoteBranch(remote, branch), known: false, rewritten: 0, theirs: 0, mine: 0 }
  const has = await runGit(root, ['rev-parse', '-q', '--verify', `${theirsRef}^{commit}`], q)
  const me = await runGit(root, ['rev-parse', '-q', '--verify', `${local}^{commit}`], q)
  if (has.code !== 0 || me.code !== 0) return gap
  gap.known = true
  // Remote-only commits, `=` when the same change is on my side (rebased as is), `+` otherwise.
  const marks = await runGit(root, ['rev-list', '--right-only', '--cherry-mark', `${local}...${theirsRef}`], q)
  const mine = await runGit(root, ['rev-list', '--count', theirsRef + '..' + local], q)
  gap.mine = Number(mine.stdout.trim()) || 0
  const remoteOnly = marks.stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ same: l.startsWith('='), hash: l.replace(/^[=+<>]\s*/, '') }))
  if (!remoteOnly.length) return gap
  // Commits this branch had before (its reflog) and no longer has: rewritten ones (amend · squash too).
  const log = await runGit(root, ['log', '-g', '--format=%H', `-n${REFLOG}`, local], q)
  const before = [...new Set(log.stdout.split('\n').map((s) => s.trim()).filter(Boolean))]
  let old = new Set<string>()
  if (before.length) {
    const r = await runGit(root, ['rev-list', ...before, '--not', local], q)
    if (r.code === 0) old = new Set(r.stdout.split('\n').map((s) => s.trim()).filter(Boolean))
  }
  const gone = [...remoteOnly.filter((c) => !c.same && !old.has(c.hash)), ...remoteOnly.filter((c) => !c.same && old.has(c.hash))].map((c) => c.hash)
  if (gone.length) {
    const r = await runGit(root, ['-c', 'log.showSignature=false', 'log', '--no-walk=unsorted', '--format=%H%x1f%s%x1f%an', ...gone.slice(0, LOST), '--'], q)
    gap.lost = r.stdout.split('\n').filter(Boolean).map((l) => l.split('\x1f')).map(([hash, subject, author]) => ({ hash, subject, author }))
    gap.lostCount = gone.length
  }
  for (const c of remoteOnly) {
    if (c.same || old.has(c.hash)) gap.rewritten++
    else gap.theirs++
  }
  return gap
}
