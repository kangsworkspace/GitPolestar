// Command preview strings: what the toolbar / bands show must be exactly what runs.
import { describe, expect, it } from 'vitest'
import { branchNameProblem, commandFor, msgFile, type WriteAction } from '../src/shared/commands'
import { formatCommand } from '../src/shared/gitParse'
import { blockedBy, preview, pushAction, switchAction } from '../src/renderer/src/actions'
import type { RefList } from '../src/shared/types'

const show = (a: WriteAction) => formatCommand(commandFor(a).args)

describe('command previews (one button = one git command)', () => {
  it('remote commands carry --progress so the band can show it', () => {
    expect(show({ kind: 'fetch' })).toBe('git fetch --all --prune --progress')
    expect(show({ kind: 'pull', mode: 'ff-only' })).toBe('git pull --ff-only --progress')
    expect(show({ kind: 'pull', mode: 'merge' })).toBe('git pull --no-rebase --no-edit --progress')
    expect(show({ kind: 'pull', mode: 'rebase' })).toBe('git pull --rebase --progress')
    expect(show({ kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })).toBe('git push --progress origin main')
    expect(show({ kind: 'push', remote: 'origin', branch: 'feature/coupon', setUpstream: true })).toBe(
      'git push -u --progress origin feature/coupon'
    )
  })

  it('force push is always --force-with-lease, never --force, and asks first', () => {
    const spec = commandFor({ kind: 'push-force', remote: 'origin', branch: 'main' })
    expect(formatCommand(spec.args)).toBe('git push --force-with-lease --force-if-includes --progress origin main')
    expect(spec.args).not.toContain('--force')
    expect(spec.danger).toBeTruthy()
    expect(spec.rule).toBe('forcePush')
  })

  it('dangerous actions ask; everyday ones do not', () => {
    const danger = (a: WriteAction) => !!commandFor(a).danger
    expect(danger({ kind: 'branch-delete', name: 'feature/x', force: false })).toBe(true)
    expect(danger({ kind: 'branch-delete', name: 'feature/x', force: true })).toBe(true)
    expect(danger({ kind: 'stash-drop', ref: 'stash@{1}' })).toBe(true)
    expect(danger({ kind: 'push-delete', remote: 'origin', branch: 'old' })).toBe(true)
    expect(danger({ kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })).toBe(false)
    expect(danger({ kind: 'commit', message: 'x', amend: true })).toBe(false)
    expect(danger({ kind: 'stash-pop' })).toBe(false)
  })

  it('branches, switch, stash', () => {
    expect(show({ kind: 'branch-create', name: 'feature/coupon' })).toBe('git switch -c feature/coupon')
    expect(show({ kind: 'branch-create', name: 'fix/x', start: 'a1b2c3d' })).toBe('git switch -c fix/x a1b2c3d')
    expect(show({ kind: 'switch', name: 'main' })).toBe('git switch main')
    expect(show({ kind: 'switch-track', name: 'feature/a', remoteRef: 'origin/feature/a' })).toBe(
      'git switch -c feature/a --track origin/feature/a'
    )
    expect(show({ kind: 'switch-detach', hash: 'a1b2c3d4' })).toBe('git switch --detach a1b2c3d4')
    expect(show({ kind: 'branch-delete', name: 'old', force: false })).toBe('git branch -d old')
    expect(show({ kind: 'branch-delete', name: 'old', force: true })).toBe('git branch -D old')
    expect(show({ kind: 'branch-rename', from: 'old', to: 'new' })).toBe('git branch -m old new')
    expect(show({ kind: 'stash-push', message: '작업 중 · main' })).toBe("git stash push -u -m '작업 중 · main'")
    expect(show({ kind: 'stash-push', message: '  ' })).toBe('git stash push -u')
    expect(show({ kind: 'stash-pop' })).toBe('git stash pop')
    expect(show({ kind: 'stash-pop', ref: 'stash@{2}' })).toBe('git stash pop stash@{2}')
    expect(show({ kind: 'stash-drop', ref: 'stash@{0}' })).toBe('git stash drop stash@{0}')
  })

  it('stage / unstage put paths after --, unborn HEAD uses rm --cached', () => {
    expect(show({ kind: 'stage', paths: ['src/a.ts', '-weird name.txt'] })).toBe("git add -A -- src/a.ts '-weird name.txt'")
    expect(show({ kind: 'stage-all' })).toBe('git add -A')
    expect(show({ kind: 'unstage', paths: ['a.ts'], unborn: false })).toBe('git restore --staged -- a.ts')
    expect(show({ kind: 'unstage', paths: ['a.ts'], unborn: true })).toBe('git rm --cached -r -q -- a.ts')
    expect(show({ kind: 'unstage-all', unborn: false })).toBe('git restore --staged -- :/')
  })

  it('commit: message through a temp file; preview shows a placeholder', () => {
    expect(show({ kind: 'commit', message: "fix: 'quote' \"double\"", amend: false })).toBe(`git commit -F ${msgFile()}`)
    expect(show({ kind: 'commit', message: 'x', amend: true })).toBe(`git commit --amend -F ${msgFile()}`)
    expect(show({ kind: 'commit', message: '', amend: true })).toBe('git commit --amend --no-edit')
    expect(commandFor({ kind: 'commit', message: 'x', amend: false }, '/tmp/m').args).toEqual(['commit', '-F', '/tmp/m'])
    expect(() => commandFor({ kind: 'commit', message: '  ', amend: false })).toThrow(/메시지 필요/)
  })

  it('refuses inputs that could become options or bad refs', () => {
    expect(() => commandFor({ kind: 'branch-create', name: '--force' })).toThrow()
    expect(() => commandFor({ kind: 'switch', name: 'a b' })).toThrow()
    expect(() => commandFor({ kind: 'push', remote: '--mirror', branch: 'main', setUpstream: false })).toThrow()
    expect(() => commandFor({ kind: 'stash-drop', ref: '--all' })).toThrow()
    expect(() => commandFor({ kind: 'switch-detach', hash: '--orphan' })).toThrow()
    expect(() => commandFor({ kind: 'stage', paths: [] })).toThrow()
  })

  it('branch name rules follow git check-ref-format', () => {
    for (const bad of ['', '-x', 'a b', 'a..b', 'a~1', 'a^', 'a:b', 'a?', 'a*', 'a[', 'a\\b', 'a.lock', 'a/', 'a.', '/a', 'a//b', '.a', 'a/.b', '@', 'HEAD', 'a@{1}'])
      expect([bad, branchNameProblem(bad)]).not.toEqual([bad, null])
    for (const good of ['main', 'feature/coupon', 'fix-1.2', '쿠폰/할인', 'release/v1.0.0'])
      expect([good, branchNameProblem(good)]).toEqual([good, null])
  })
})

const refs = (over: Partial<RefList> = {}): RefList => ({
  head: { detached: false, branch: 'main', hash: 'aaa' },
  refs: [
    { full: 'refs/heads/main', name: 'main', kind: 'local', target: 'aaa', upstream: 'origin/main', upstreamRemote: 'origin' },
    { full: 'refs/heads/feature/a', name: 'feature/a', kind: 'local', target: 'bbb' },
    { full: 'refs/remotes/origin/main', name: 'origin/main', kind: 'remote', target: 'aaa' },
    { full: 'refs/remotes/origin/feature/a', name: 'origin/feature/a', kind: 'remote', target: 'bbb' },
    { full: 'refs/remotes/upstream/topic/x', name: 'upstream/topic/x', kind: 'remote', target: 'ccc' }
  ],
  remotes: ['origin', 'upstream'],
  ...over
})

describe('what the buttons mean in the current state', () => {
  it('push goes to the upstream remote; -u only when there is no upstream', () => {
    expect(preview(pushAction({ refs: refs() }))).toBe('git push --progress origin main')
    const feat = refs({ head: { detached: false, branch: 'feature/a', hash: 'bbb' } })
    expect(preview(pushAction({ refs: feat }))).toBe('git push -u --progress origin feature/a')
    expect(pushAction({ refs: refs({ head: { detached: true, hash: 'aaa' } }) })).toBeNull()
    expect(pushAction({ refs: refs({ remotes: [], head: { detached: false, branch: 'feature/a', hash: 'bbb' } }) })).toBeNull()
  })

  it('double-click switch: local → switch, remote → local of the same name (tracking if new)', () => {
    const v = { refs: refs() }
    expect(switchAction(v, { kind: 'local', name: 'main' })).toBeNull() // already there
    expect(switchAction(v, { kind: 'local', name: 'feature/a' })).toEqual({ kind: 'switch', name: 'feature/a' })
    expect(switchAction(v, { kind: 'remote', name: 'origin/feature/a' })).toEqual({ kind: 'switch', name: 'feature/a' })
    expect(switchAction(v, { kind: 'remote', name: 'upstream/topic/x' })).toEqual({
      kind: 'switch-track',
      name: 'topic/x',
      remoteRef: 'upstream/topic/x'
    })
    expect(switchAction(v, { kind: 'tag', name: 'v1' })).toBeNull()
  })

  it('repository rules: push off also blocks force push; 「실행 안 함」 reason', () => {
    const push: WriteAction = { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false }
    const force: WriteAction = { kind: 'push-force', remote: 'origin', branch: 'main' }
    expect(blockedBy(push, { push: false })).toBe('올리기 금지 저장소')
    expect(blockedBy(force, { push: false })).toBe('강제 올리기 금지 저장소')
    expect(blockedBy(force, { forcePush: false })).toBe('강제 올리기 금지 저장소')
    expect(blockedBy(push, { forcePush: false })).toBeNull()
    expect(blockedBy({ kind: 'fetch' }, { push: false })).toBeNull()
    expect(blockedBy(push, undefined)).toBeNull()
  })

  it('preview falls back to a placeholder while input is missing', () => {
    expect(preview(null, ['switch', '-c', '<이름>'])).toBe('git switch -c <이름>')
    expect(preview({ kind: 'branch-create', name: '' }, ['switch', '-c', '<이름>'])).toBe('git switch -c <이름>')
  })
})
