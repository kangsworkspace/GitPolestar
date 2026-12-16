// 설정 › 저장소 (M4b): push 금지 · 강제 push 금지 · 보호 브랜치 · 자동 fetch 간격 — pure rules and
// the hub obeying them in temp repositories (local bare origin).
import { afterAll, describe, expect, it } from 'vitest'
import { fetchDue, fetchMinutes, isProtected, parseProtect, protectNote, ruleBlock } from '../src/shared/rules'
import type { RepoRules } from '../src/shared/types'
import { Hub } from '../src/main/git/hub'
import { cleanup, commit, git, repoWithOrigin } from './helpers/repo'

afterAll(cleanup)

describe('rules (pure)', () => {
  it('protected patterns: names and one-level *', () => {
    const r: RepoRules = { protect: ['main', 'release/*'] }
    expect(isProtected(r, 'main')).toBe(true)
    expect(isProtected(r, 'release/1.4')).toBe(true)
    expect(isProtected(r, 'release/1.4/hot')).toBe(false)
    expect(isProtected(r, 'feature/main')).toBe(false)
    expect(isProtected(r, null)).toBe(false)
    expect(isProtected({}, 'main')).toBe(false)
    expect(parseProtect(' main\nrelease/*, main ,,\n')).toEqual(['main', 'release/*'])
  })

  it('what is blocked', () => {
    const push = { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false } as const
    const force = { kind: 'push-force', remote: 'origin', branch: 'main' } as const
    const del = { kind: 'push-delete', remote: 'origin', branch: 'main' } as const
    expect(ruleBlock(push, { push: false })).toBe('push 금지 저장소')
    expect(ruleBlock(force, { push: false })).toBe('강제 push 금지 저장소')
    expect(ruleBlock(force, { forcePush: false })).toBe('강제 push 금지 저장소')
    expect(ruleBlock(push, { forcePush: false })).toBeNull()
    expect(ruleBlock(force, { protect: ['main'] })).toBe('보호 브랜치(main)')
    expect(ruleBlock(del, { protect: ['main'] })).toBe('보호 브랜치(main)')
    expect(ruleBlock(push, { protect: ['main'] })).toBeNull() // a normal push to main is fine
    expect(ruleBlock({ ...force, branch: 'feature/x' }, { protect: ['main'] })).toBeNull()
    expect(ruleBlock({ kind: 'fetch' }, { push: false })).toBeNull()
  })

  it('protected branch: history writes ask first', () => {
    const r: RepoRules = { protect: ['main'] }
    expect(protectNote({ kind: 'commit', message: 'x', amend: false }, 'main', r)).toMatch(/보호 브랜치/)
    expect(protectNote({ kind: 'reset', mode: 'soft', hash: 'abcdef1' }, 'main', r)).toMatch(/보호 브랜치/)
    expect(protectNote({ kind: 'rebase-i', base: 'abcdef1', items: [] }, 'main', r)).toMatch(/보호 브랜치/)
    expect(protectNote({ kind: 'pull', mode: 'ff-only' }, 'main', r)).toBeNull()
    expect(protectNote({ kind: 'stage-all' }, 'main', r)).toBeNull()
    expect(protectNote({ kind: 'commit', message: 'x', amend: false }, 'feature/x', r)).toBeNull()
  })

  it('auto fetch interval: the repository first, else the app default; due after that many minutes', () => {
    expect(fetchMinutes(undefined, 5)).toBe(5)
    expect(fetchMinutes({ autoFetch: 15 }, 5)).toBe(15)
    expect(fetchMinutes({ autoFetch: 0 }, 5)).toBe(0)
    expect(fetchDue(0, 5, 5 * 60_000 - 1)).toBe(false)
    expect(fetchDue(0, 5, 5 * 60_000)).toBe(true)
    expect(fetchDue(0, 0, 10 ** 9)).toBe(false)
  })
})

describe('hub obeys the rules (temp repo + bare origin)', () => {
  it('push 금지: runs nothing, says 「실행 안 함」', async () => {
    const { work, bare } = repoWithOrigin()
    commit(work, 'a.ts', 'local only')
    const h = new Hub({ changed: () => undefined, state: () => undefined }, async () => ({ push: false }))
    const r = await h.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })
    expect(r.ok).toBe(false)
    expect(r.failure).toEqual({ kind: 'blocked', title: 'push 금지 저장소 · 실행 안 함' })
    expect(git(bare, 'rev-parse', 'main').trim()).not.toBe(git(work, 'rev-parse', 'main').trim())
    await h.closeAll()
  })

  it('보호 브랜치: no force push to it; to another branch it goes', async () => {
    const { work, bare } = repoWithOrigin()
    const h = new Hub({ changed: () => undefined, state: () => undefined }, async () => ({ protect: ['main'] }))
    git(work, 'commit', '-q', '--amend', '-m', 'rewritten')
    const r = await h.write(work, { kind: 'push-force', remote: 'origin', branch: 'main' })
    expect(r.failure?.kind).toBe('blocked')
    expect(r.failure?.title).toMatch(/보호 브랜치\(main\)/)
    git(work, 'switch', '-q', '-c', 'feature/x')
    git(work, 'push', '-q', 'origin', 'feature/x')
    git(work, 'commit', '-q', '--amend', '-m', 'rewritten again')
    const ok = await h.write(work, { kind: 'push-force', remote: 'origin', branch: 'feature/x' })
    expect(ok.ok, ok.stderr).toBe(true)
    expect(git(bare, 'log', '-1', '--format=%s', 'feature/x').trim()).toBe('rewritten again')
    await h.closeAll()
  })

  it('자동 fetch: each repository on its own interval (끔 · 5 · 15분)', async () => {
    const a = repoWithOrigin().work
    const b = repoWithOrigin().work
    const c = repoWithOrigin().work
    const rules: Record<string, RepoRules> = { [a]: { autoFetch: 15 }, [b]: { autoFetch: 0 } }
    const h = new Hub({ changed: () => undefined, state: () => undefined }, async (root) => rules[root])
    const t0 = Date.now()
    h.setAutoFetch(5, () => [a, b, c]) // app default 5 min (c)
    const min = 60_000
    // A fetch the clock started must end before the next look (a busy repository is skipped).
    const tick = async (at: number) => {
      const got = await h.tickAutoFetch(at)
      for (let i = 0; i < 200 && [a, b, c].some((r) => h.queues.get(r).busy); i++) await new Promise((r) => setTimeout(r, 25))
      return got
    }
    expect(await tick(t0 + 4 * min)).toEqual([])
    expect(await tick(t0 + 5 * min + 1000)).toEqual([c])
    expect(await tick(t0 + 9 * min)).toEqual([])
    expect(await tick(t0 + 15 * min + 1000)).toEqual([a, c])
    expect(await tick(t0 + 120 * min)).toEqual([a, c]) // b: 끔
    await h.closeAll()
  })
})
