// Writes in the corners: a branch started from a remote one · a branch and a tag of one name · submodule and symlink
// conflicts · a subject that starts with # · Undo of a stash with staged work · very many paths · settings on a full disk.
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Hub } from '../src/main/git/hub'
import { cleanMessage, type ConflictState } from '../src/shared/conflict'
import { diffArgs, showArgs } from '../src/shared/gitParse'
import { readStatus } from '../src/main/git/repo'
import { stashFilesAction } from '../src/renderer/src/stash'
import type { Tab } from '../src/renderer/src/store'
import { cleanup, commit, git, hook, repo, repoWithOrigin, sleep, tmp, write } from './helpers/repo'

const home = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({ app: { getPath: () => home.dir } }))

const hubs: Hub[] = []
const hubFor = () => {
  const h = new Hub({ changed: () => undefined, state: () => undefined })
  hubs.push(h)
  return h
}
afterEach(async () => {
  await Promise.all(hubs.splice(0).map((h) => h.closeAll()))
  cleanup()
})
const status = (r: string) => git(r, 'status', '--porcelain').split('\n').filter(Boolean)
const subject = (r: string, at = 'HEAD') => git(r, 'log', '-1', '--format=%s', at).trim()
const parents = (r: string) => git(r, 'log', '-1', '--format=%P').trim().split(' ')

describe('a branch started from a remote one', () => {
  const follows = (r: string, b: string) => git(r, 'for-each-ref', '--format=%(upstream:short)', `refs/heads/${b}`).trim()
  it('does not follow it: its first push makes its own', async () => {
    const { work } = repoWithOrigin()
    const hub = hubFor()
    expect((await hub.write(work, { kind: 'branch-create', name: 'feature/a', start: 'origin/main' })).ok).toBe(true)
    expect(follows(work, 'feature/a')).toBe('')
  })
  it('named like its last part only: another branch', async () => {
    const { work } = repoWithOrigin()
    git(work, 'push', '-q', 'origin', 'main:refs/heads/feature/login')
    expect((await hubFor().write(work, { kind: 'branch-create', name: 'login', start: 'origin/feature/login' })).ok).toBe(true)
    expect(follows(work, 'login')).toBe('')
  })
  it('of the same name: follows it, that is the same branch', async () => {
    const { work } = repoWithOrigin()
    git(work, 'push', '-q', 'origin', 'main:refs/heads/feature/b')
    const hub = hubFor()
    expect((await hub.write(work, { kind: 'branch-create', name: 'feature/b', start: 'origin/feature/b' })).ok).toBe(true)
    expect(follows(work, 'feature/b')).toBe('origin/feature/b')
  })
})

describe('a branch and a tag of one name', () => {
  /** main · branch v1 (one commit more) · tag v1 on main's first commit */
  function twins() {
    const { work, bare } = repoWithOrigin()
    git(work, 'tag', 'v1')
    git(work, 'switch', '-q', '-c', 'v1')
    commit(work, 'branch.ts', 'on the branch')
    const tip = git(work, 'rev-parse', 'HEAD').trim()
    git(work, 'switch', '-q', 'main')
    commit(work, 'm.ts', 'main moved')
    return { work, bare, tip, hub: hubFor() }
  }
  it('merge takes the branch, and says so in the message', async () => {
    const { work, tip, hub } = twins()
    expect((await hub.write(work, { kind: 'merge', name: 'v1', into: 'main' })).ok).toBe(true)
    expect([parents(work)[1], subject(work)]).toEqual([tip, "Merge branch 'v1'"])
  })
  it('rebase goes onto the branch · a new branch starts at it', async () => {
    const { work, tip, hub } = twins()
    expect((await hub.write(work, { kind: 'branch-create', name: 'x', start: 'v1' })).ok).toBe(true)
    expect(git(work, 'rev-parse', 'x').trim()).toBe(tip)
    git(work, 'switch', '-q', 'main')
    expect((await hub.write(work, { kind: 'rebase', onto: 'v1', branch: 'main' })).ok).toBe(true)
    expect(git(work, 'rev-parse', 'HEAD~1').trim()).toBe(tip)
  })
  it('push · force push · delete on the remote mean the branch', async () => {
    const { work, bare, tip, hub } = twins()
    git(work, 'push', '-q', 'origin', 'refs/tags/v1')
    expect((await hub.write(work, { kind: 'push', remote: 'origin', branch: 'v1', setUpstream: true })).ok).toBe(true)
    expect(git(bare, 'rev-parse', 'refs/heads/v1').trim()).toBe(tip)
    git(work, 'switch', '-q', 'v1')
    git(work, 'commit', '-q', '--amend', '-m', 'reworded')
    expect((await hub.write(work, { kind: 'push-force', remote: 'origin', branch: 'v1' })).ok).toBe(true)
    expect(subject(bare, 'refs/heads/v1')).toBe('reworded')
    expect((await hub.write(work, { kind: 'push-delete', remote: 'origin', branch: 'v1' })).ok).toBe(true)
    expect(git(bare, 'for-each-ref', '--format=%(refname)').trim().split('\n')).toEqual(['refs/heads/main', 'refs/tags/v1'])
  })
})

describe('conflicts that are not text', () => {
  const stop = async (hub: Hub, r: string): Promise<ConflictState> => {
    expect((await hub.write(r, { kind: 'merge', name: 'feat' })).failure?.kind).toBe('conflict')
    return (await hub.conflict(r))!
  }
  it('submodule: the side that was chosen is what gets committed', async () => {
    const lib = repo()
    const first = git(lib, 'rev-parse', 'HEAD').trim()
    const shas = ['mine', 'theirs'].map((n) => {
      git(lib, 'switch', '-q', '-c', n, first)
      commit(lib, 'l.ts', n)
      return git(lib, 'rev-parse', 'HEAD').trim()
    })
    const r = repo()
    git(r, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', lib, 'sub')
    const at = (sha: string, msg: string) => {
      git(join(r, 'sub'), 'checkout', '-q', sha)
      git(r, 'add', 'sub')
      git(r, 'commit', '-q', '-m', msg)
    }
    git(join(r, 'sub'), 'fetch', '-q', 'origin')
    at(first, 'base')
    git(r, 'switch', '-q', '-c', 'feat')
    at(shas[1], 'theirs')
    git(r, 'switch', '-q', 'main')
    git(join(r, 'sub'), 'checkout', '-q', first)
    at(shas[0], 'mine')
    const hub = hubFor()
    await stop(hub, r)
    const doc = await hub.mergeDoc(r, 'sub')
    expect(doc.ok && doc.value.kind).toBe('one-sided')
    expect((await hub.write(r, { kind: 'checkout-side', path: 'sub', flag: '--theirs', who: 'feat' })).ok).toBe(true)
    expect(git(r, 'ls-files', '-s', 'sub').trim()).toBe(`160000 ${shas[1]} 0\tsub`)
    expect((await hub.write(r, { kind: 'seq', op: 'merge', step: 'continue' })).ok).toBe(true)
    expect(git(r, 'rev-parse', 'HEAD:sub').trim()).toBe(shas[1])
  })

  it('symlink: chosen whole; its target file is never written', async () => {
    const r = repo()
    write(r, 'target.txt', 'precious\n')
    const link = (to: string) => {
      if (existsSync(join(r, 'link')) || lstatSync(join(r, 'link'), { throwIfNoEntry: false })) unlinkSync(join(r, 'link'))
      symlinkSync(to, join(r, 'link'))
      git(r, 'add', '-A')
      git(r, 'commit', '-q', '-m', to)
    }
    link('target.txt')
    git(r, 'switch', '-q', '-c', 'feat')
    link('README.md')
    git(r, 'switch', '-q', 'main')
    link('./target.txt')
    const hub = hubFor()
    await stop(hub, r)
    const doc = await hub.mergeDoc(r, 'link')
    expect(doc.ok && [doc.value.kind, doc.value.mine?.head, doc.value.incoming?.head]).toEqual(['one-sided', './target.txt', 'README.md'])
    expect((await hub.write(r, { kind: 'resolve-save', path: 'link', content: 'x\n' })).ok).toBe(false)
    expect(readFileSync(join(r, 'target.txt'), 'utf8')).toBe('precious\n')
    expect((await hub.write(r, { kind: 'checkout-side', path: 'link', flag: '--theirs', who: 'feat' })).ok).toBe(true)
    expect([readlinkSync(join(r, 'link')), git(r, 'ls-files', '-u')]).toEqual(['README.md', ''])
  })
})

describe('a message that starts with #', () => {
  it('only git’s own comment lines are taken out', () => {
    expect(cleanMessage('#123 fix: 결제\n\n# 제목\n본문\n\n# Conflicts:\n#\ta.ts\n')).toBe('#123 fix: 결제\n\n# 제목\n본문')
    expect(cleanMessage('x\n\n; Conflicts:\n;\ta.ts\n')).toBe('x')
    expect(cleanMessage('# This is a combination of 2 commits.\n# This is the 1st commit message:\n\n#1 one\n\n# This is the commit message #2:\n\ntwo\n')).toBe('#1 one\n\ntwo')
    expect(cleanMessage('a\n# ------------------------ >8 ------------------------\nb')).toBe('a')
  })
  for (const op of ['merge', 'rebase', 'cherry-pick'] as const) {
    it(`${op}: the subject is still there after 「계속」`, async () => {
      const r = repo()
      write(r, 'a.ts', 'base\n')
      git(r, 'add', '.')
      git(r, 'commit', '-q', '-m', 'base')
      git(r, 'switch', '-q', '-c', 'feat')
      write(r, 'a.ts', 'feat\n')
      git(r, 'commit', '-q', '-a', '--cleanup=verbatim', '-m', '#123 fix: 결제\n\n- 본문')
      git(r, 'switch', '-q', 'main')
      write(r, 'a.ts', 'main\n')
      git(r, 'commit', '-q', '-a', '-m', 'main')
      const hub = hubFor()
      if (op === 'rebase') git(r, 'switch', '-q', 'feat')
      const a = op === 'merge' ? ({ kind: 'merge', name: 'feat' } as const) : op === 'rebase' ? ({ kind: 'rebase', onto: 'main' } as const) : ({ kind: 'cherry-pick', hash: git(r, 'rev-parse', 'feat').trim(), merge: false } as const)
      expect((await hub.write(r, a)).failure?.kind).toBe('conflict')
      const c = (await hub.conflict(r))!
      const message = op === 'merge' ? '#123 fix: 결제\n\n- 본문' : c.message
      expect(message).toBe('#123 fix: 결제\n\n- 본문')
      write(r, 'a.ts', 'both\n')
      git(r, 'add', '.')
      expect((await hub.write(r, { kind: 'seq', op, step: 'continue', message })).ok).toBe(true)
      expect(git(r, 'log', '-1', '--format=%B').trim()).toBe('#123 fix: 결제\n\n- 본문')
    })
  }
})

describe('Undo of a stash', () => {
  it('what was staged is staged again, part of a file too', async () => {
    const r = repo()
    write(r, 'a.ts', '1\n2\n3\n')
    git(r, 'add', '.')
    git(r, 'commit', '-q', '-m', 'a')
    write(r, 'a.ts', 'ONE\n2\n3\n')
    git(r, 'add', '.')
    write(r, 'a.ts', 'ONE\n2\nTHREE\n')
    const was = [status(r), git(r, 'diff'), git(r, 'diff', '--cached')]
    const hub = hubFor()
    expect((await hub.write(r, { kind: 'stash-push', message: 'x' })).ok).toBe(true)
    expect((await hub.undo(r)).ok).toBe(true)
    expect([status(r), git(r, 'diff'), git(r, 'diff', '--cached')]).toEqual(was)
    expect(git(r, 'stash', 'list')).toBe('')
  })
  it('when the staged part can’t go back by itself, the work still comes back', async () => {
    const r = repo()
    write(r, 'a.ts', '1\n')
    git(r, 'add', '.')
    git(r, 'commit', '-q', '-m', 'a')
    write(r, 'a.ts', 'one\n')
    git(r, 'add', '.')
    const hub = hubFor()
    expect((await hub.write(r, { kind: 'stash-push', message: 'x' })).ok).toBe(true)
    write(r, 'b.ts', 'other\n')
    git(r, 'add', 'b.ts')
    expect((await hub.undo(r)).ok).toBe(true)
    expect([readFileSync(join(r, 'a.ts'), 'utf8'), status(r).length]).toEqual(['one\n', 2])
  })
})

it('very many paths at once: staged, unstaged, stashed, thrown away', async () => {
  const r = repo()
  const deep = `${'d'.repeat(90)}`
  mkdirSync(join(r, deep))
  const paths = Array.from({ length: 12_000 }, (_, i) => `${deep}/[f]${i}.ts`)
  for (const p of paths) writeFileSync(join(r, p), 'x')
  const hub = hubFor()
  const ok = async (a: Parameters<Hub['write']>[1]) => {
    const w = await hub.write(r, a)
    expect(w.stderr).toBe('')
    expect(w.ok).toBe(true)
  }
  const staged = () => Number(/^ (\d+) file/.exec(git(r, 'diff', '--cached', '--shortstat'))?.[1] ?? 0)
  await ok({ kind: 'stage', paths })
  expect(staged()).toBe(12_000)
  await ok({ kind: 'unstage', paths, unborn: false })
  expect(staged()).toBe(0)
  // git can't stash that many by name: it fails, and nothing is left of the try. All of them need no names.
  expect((await hub.write(r, { kind: 'stash-push', message: 'x', paths })).ok).toBe(false)
  expect(git(r, 'stash', 'list')).toBe('')
  const st = await readStatus(r)
  await ok(stashFilesAction({ status: st.ok ? st.value : undefined } as Tab, st.ok ? st.value.files : []))
  expect(status(r)).toEqual([])
  expect((await hub.write(r, { kind: 'stash-pop' })).ok).toBe(true)
  await ok({ kind: 'clean', paths })
  expect(status(r)).toEqual([])
}, 60_000)

describe('leaving while something is written', () => {
  const slow = (r: string) => {
    write(r, 'a.ts', 'a')
    git(r, 'add', '.')
    hook(join(r, '.git'), 'pre-commit', 'sleep 1')
  }
  it('a closed tab: the commit under way is finished, and the tab can be opened again meanwhile', async () => {
    const r = repo()
    slow(r)
    const hub = hubFor()
    await hub.open(r)
    const w = hub.write(r, { kind: 'commit', message: 'slow one', amend: false })
    await sleep(300)
    const closing = hub.close(r)
    await hub.open(r)
    expect((await w).ok).toBe(true)
    await closing
    expect([subject(r), hub.watcherStats(r) !== undefined, hub.undoState(r)]).toEqual(['slow one', true, expect.objectContaining({ entry: expect.anything() })])
  })
  it('quitting waits for it, but not for ever, and not for a fetch', async () => {
    const r = repo()
    slow(r)
    const hub = hubFor()
    const w = hub.write(r, { kind: 'commit', message: 'slow one', amend: false })
    await sleep(200)
    expect(hub.writing()).toBe(true)
    await hub.settle(5000)
    expect([(await w).ok, subject(r), hub.writing()]).toEqual([true, 'slow one', false])
    write(r, 'b.ts', 'b')
    git(r, 'add', '.')
    void hub.write(r, { kind: 'commit', message: 'too slow', amend: false })
    const t0 = Date.now()
    await hub.settle(200)
    expect(Date.now() - t0).toBeLessThan(800)
  })
})

it('a squash whose comments are not #: they are not kept either, #1 is', () => {
  expect(cleanMessage('; This is a combination of 2 commits.\n; This is the 1st commit message:\n\n#1 first\n\n; This is the commit message #2:\n\n#2 second\n')).toBe('#1 first\n\n#2 second')
})

it('amend: not when another commit is on top by now', async () => {
  const r = repo()
  const hub = hubFor()
  const of = git(r, 'rev-parse', 'HEAD').trim()
  commit(r, 'late.ts', 'from a terminal')
  expect((await hub.write(r, { kind: 'commit', message: 'x', amend: true, of })).failure?.kind).toBe('moved')
  expect(subject(r)).toBe('from a terminal')
  expect((await hub.write(r, { kind: 'commit', message: 'x', amend: true, of: git(r, 'rev-parse', 'HEAD').trim() })).ok).toBe(true)
})

it('a stash of nothing: Undo stays with what came before, the older stash stays put', async () => {
  const r = repo()
  const hub = hubFor()
  write(r, 'README.md', 'work\n')
  git(r, 'stash', 'push', '-q')
  expect((await hub.write(r, { kind: 'stash-push', message: '' })).notice).toBeTruthy()
  await hub.undo(r)
  expect(git(r, 'stash', 'list').trim().split('\n')).toHaveLength(1)
  expect(status(r)).toEqual([])
})

it('Undo of a branch delete: it follows its remote branch again', async () => {
  const { work } = repoWithOrigin()
  git(work, 'switch', '-q', '-c', 'other')
  const hub = hubFor()
  expect((await hub.write(work, { kind: 'branch-delete', name: 'main', force: true })).ok).toBe(true)
  expect((await hub.undo(work)).ok).toBe(true)
  expect(git(work, 'for-each-ref', '--format=%(upstream:short)', 'refs/heads/main').trim()).toBe('origin/main')
})

it('a stopped `git am` is skipped · given up as what it is', async () => {
  const r = repo()
  git(r, 'switch', '-q', '-c', 'side')
  write(r, 'README.md', 'side\n')
  git(r, 'commit', '-qam', 'from side')
  const patch = join(tmp(), 'p.patch')
  writeFileSync(patch, git(r, 'format-patch', '-1', '--stdout'))
  git(r, 'switch', '-q', 'main')
  write(r, 'README.md', 'main\n')
  git(r, 'commit', '-qam', 'on main')
  try { git(r, 'am', '-3', patch) } catch { /* stops */ }
  const hub = hubFor()
  expect(await hub.conflict(r)).toMatchObject({ op: 'am', mine: { name: 'main' } })
  expect((await hub.write(r, { kind: 'seq', op: 'am', step: 'abort' })).ok).toBe(true)
  expect([await hub.conflict(r), subject(r)]).toEqual([null, 'on main'])
})

it('the first commit shows its files whatever log.showRoot says', async () => {
  const r = repo()
  git(r, 'config', 'log.showRoot', 'false')
  const root = git(r, 'rev-list', '--max-parents=0', 'HEAD').trim()
  expect(git(r, ...showArgs(root))).toContain('README.md')
  expect(git(r, ...diffArgs({ kind: 'commit', hash: root, path: 'README.md' } as never))).toContain('+')
})

it('auto-fetch on a line that hangs gives way to a click, and comes again', async () => {
  const r = repo()
  const slow = createServer(() => undefined)
  await new Promise<void>((ok) => slow.listen(0, '127.0.0.1', ok))
  git(r, 'remote', 'add', 'origin', `http://127.0.0.1:${(slow.address() as AddressInfo).port}/x.git`)
  const states: unknown[] = []
  const hub = new Hub({ changed: () => undefined, state: (_r, s) => states.push(s) })
  hubs.push(hub)
  hub.setAutoFetch(5, () => [r])
  const at = Date.now() + 6 * 60_000
  expect(await hub.tickAutoFetch(at)).toEqual([r])
  await sleep(500)
  expect(states.at(-1)).toMatchObject({ running: null, auto: true })
  write(r, 'a.ts', 'a')
  const t0 = Date.now()
  expect((await hub.write(r, { kind: 'stage', paths: ['a.ts'] })).ok).toBe(true)
  expect(Date.now() - t0).toBeLessThan(5000)
  expect(await hub.tickAutoFetch(at + 1000)).toEqual([r])
  await sleep(300)
  expect((await hub.write(r, { kind: 'stage-all' })).ok).toBe(true)
  slow.close()
}, 30_000)

it('a commit made in a terminal while an automatic fetch runs is seen', async () => {
  const { work, bare } = repoWithOrigin()
  const slow = join(tmp(), 'slow.sh')
  writeFileSync(slow, `#!/bin/sh\nsleep 1\nexec git-upload-pack "$@"\n`, { mode: 0o755 })
  git(work, 'config', 'remote.origin.uploadpack', slow)
  git(work, 'config', 'remote.origin.url', bare)
  const why: string[] = []
  const hub = new Hub({ changed: (_r, w) => why.push(w), state: () => undefined })
  hubs.push(hub)
  await hub.open(work)
  await sleep(1500)
  why.length = 0
  hub.setAutoFetch(5, () => [work])
  await hub.tickAutoFetch(Date.now() + 6 * 60_000)
  await sleep(400)
  commit(work, 't.ts', 'from a terminal')
  await hub.queues.get(work).idle()
  await sleep(300)
  expect(why).toEqual(['external'])
}, 30_000)

it('auto-fetch: offline once, it tries again when the next one is due; a refused login stays stopped', async () => {
  const r = repo()
  const hub = hubFor()
  const min = 60_000
  hub.setAutoFetch(5, () => [r])
  git(r, 'remote', 'add', 'origin', 'http://127.0.0.1:9/x.git')
  const at = Date.now() + 6 * min
  const done = async () => { await sleep(50); await hub.queues.get(r).idle() }
  expect(await hub.tickAutoFetch(at)).toEqual([r])
  await done()
  expect(await hub.tickAutoFetch(at + min)).toEqual([])
  expect(await hub.tickAutoFetch(at + 6 * min)).toEqual([r])
  await done()
  git(r, 'remote', 'set-url', 'origin', join(tmp(), 'no-such-repository'))
  expect(await hub.tickAutoFetch(at + 12 * min)).toEqual([r])
  await done()
  expect(await hub.tickAutoFetch(at + 18 * min)).toEqual([])
}, 30_000)

it('settings: a save that failed once does not stop the later ones', async () => {
  const dir = tmp()
  home.dir = dir
  const { saveSettings } = await import('../src/main/settings')
  mkdirSync(join(dir, 'settings.json.tmp'))
  await saveSettings({ theme: 'a' }).catch(() => undefined)
  rmdirSync(join(dir, 'settings.json.tmp'))
  await saveSettings({ theme: 'b' })
  expect(JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')).theme).toBe('b')
})
