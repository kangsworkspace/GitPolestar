// M5 「rebase 뒤 Push 거절」: after a rewrite (amend · rebase) the remote still has the old commits —
// 「pull 후 다시 push」 would merge them back in, so the band offers force push with lease / cancel.
// Someone else's commits → pull. Both → terminal. Remote unseen → fetch first. Temp repos only.
import { execFileSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { pushGap } from '../src/main/git/pushGap'
import { gapParts, gapWords, needsFetch, pushWay, type PushGap } from '../src/shared/pushGap'
import { cleanup, commit, git, repoWithOrigin, tmp } from './helpers/repo'

afterAll(cleanup)

/** work has feature/refund with two commits, pushed with upstream. */
function setup() {
  const { work, bare } = repoWithOrigin()
  git(work, 'switch', '-q', '-c', 'feature/refund')
  commit(work, 'refund.ts', 'feat: 환불')
  commit(work, 'refund.ts', 'feat: 환불 메일')
  git(work, 'push', '-q', '-u', 'origin', 'feature/refund')
  return { work, bare }
}

/** Another clone pushes one commit to feature/refund. */
function someoneElsePushes(bare: string) {
  const other = tmp('tail-other-')
  git(other, 'clone', '-q', bare, 'c')
  const c = `${other}/c`
  git(c, 'switch', '-q', 'feature/refund')
  commit(c, 'other.ts', 'fix: 다른 사람')
  git(c, 'push', '-q', 'origin', 'feature/refund')
}

function pushStderr(work: string): string {
  try {
    execFileSync('git', ['push', 'origin', 'feature/refund'], { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return ''
  } catch (e) {
    return String((e as { stderr?: string }).stderr ?? '')
  }
}

describe('pushWay (pure)', () => {
  const g = (p: Partial<PushGap>): PushGap => ({ remote: 'origin/x', known: true, rewritten: 0, theirs: 0, mine: 1, ...p })
  it('decides the way', () => {
    expect(pushWay(null, false)).toBe('fetch')
    expect(pushWay(g({ known: false }), false)).toBe('fetch')
    expect(pushWay(g({ theirs: 2 }), true)).toBe('fetch')
    expect(pushWay(g({ rewritten: 2 }), false)).toBe('force')
    expect(pushWay(g({ theirs: 1 }), false)).toBe('pull')
    expect(pushWay(g({ theirs: 1, rewritten: 1 }), false)).toBe('terminal')
    expect(pushWay(g({}), false)).toBe('none')
  })
  it('words for the band (fragments, no sentences)', () => {
    expect(gapWords(g({ rewritten: 2 }), 'force')).toBe('origin/x 에 옛 커밋 2개 · 다시 정리한 브랜치')
    expect(gapWords(g({ theirs: 1, rewritten: 1 }), 'terminal')).toBe('origin/x · 새 커밋 1개 · 옛 커밋 1개')
    // On screen: the counts first (never cut), the branch after.
    expect(gapParts(g({ rewritten: 2 }), 'force')).toEqual({ core: '옛 커밋 2개', rest: 'origin/x · 다시 정리한 브랜치' })
    expect(gapParts(g({ theirs: 1, rewritten: 1 }), 'terminal')).toEqual({ core: '새 커밋 1개 · 옛 커밋 1개', rest: 'origin/x' })
    for (const w of ['force', 'terminal', 'pull'] as const) expect(gapWords(g({ theirs: 1, rewritten: 1 }), w)).not.toMatch(/습니다/)
  })
})

describe('pushGap on temp repositories', () => {
  it('amend after push: the remote has my old commit → force (pull would mix it back)', async () => {
    const { work } = setup()
    git(work, 'commit', '-q', '--amend', '-m', 'feat: 환불 메일 (고침)')
    const err = pushStderr(work)
    expect(err).toMatch(/rejected/)
    expect(needsFetch(err)).toBe(false)
    const g = await pushGap(work, 'origin', 'feature/refund')
    expect(g).toMatchObject({ known: true, rewritten: 1, theirs: 0, mine: 1 })
    expect(pushWay(g, needsFetch(err))).toBe('force')
  })

  it('a rebase onto a newer base: every old commit counts as mine (rewritten)', async () => {
    const { work } = setup()
    git(work, 'switch', '-q', 'main')
    commit(work, 'base.ts', 'chore: 바탕')
    git(work, 'switch', '-q', 'feature/refund')
    git(work, 'rebase', '-q', 'main')
    const g = await pushGap(work, 'origin', 'feature/refund')
    expect(g.rewritten).toBe(2)
    expect(g.theirs).toBe(0)
    expect(pushWay(g, false)).toBe('force')
  })

  it('someone else pushed (after a fetch): pull', async () => {
    const { work, bare } = setup()
    someoneElsePushes(bare)
    commit(work, 'refund.ts', 'feat: 내 커밋')
    const err = pushStderr(work)
    expect(needsFetch(err)).toBe(true) // the remote tip is unknown here: fetch first
    expect(pushWay(await pushGap(work, 'origin', 'feature/refund'), needsFetch(err))).toBe('fetch')
    git(work, 'fetch', '-q', 'origin')
    const g = await pushGap(work, 'origin', 'feature/refund')
    expect(g).toMatchObject({ theirs: 1, rewritten: 0 })
    expect(pushWay(g, false)).toBe('pull')
  })

  it('both: someone pushed and I amended → terminal', async () => {
    const { work, bare } = setup()
    someoneElsePushes(bare)
    git(work, 'commit', '-q', '--amend', '-m', 'feat: 환불 메일 (고침)')
    git(work, 'fetch', '-q', 'origin')
    const g = await pushGap(work, 'origin', 'feature/refund')
    expect(g.theirs).toBe(1)
    expect(g.rewritten).toBe(1)
    expect(pushWay(g, false)).toBe('terminal')
  })

  it('no remote-tracking branch: not known', async () => {
    const { work } = setup()
    git(work, 'switch', '-q', '-c', 'feature/new')
    const g = await pushGap(work, 'origin', 'feature/new')
    expect(g.known).toBe(false)
    expect(pushWay(g, false)).toBe('fetch')
  })
})
