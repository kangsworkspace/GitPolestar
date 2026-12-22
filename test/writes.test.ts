// Write commands through the Hub (queue + runner + classification) on mktemp -d repositories.
// Remotes are local bare repositories; the auth case uses a local HTTP server that answers 401.
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { Hub } from '../src/main/git/hub'
import { readLog, readRefs, readStatus } from '../src/main/git/repo'
import { onCommand } from '../src/main/git/runGit'
import type { CommandRecord, RepoRules, RepoState } from '../src/shared/types'
import { cleanup, commit, git, hook, repo, repoWithOrigin, sleep, tmp, write } from './helpers/repo'

afterAll(cleanup)

let changed: string[]
let states: RepoState[]
let rules: Record<string, RepoRules>
let hub: Hub
beforeEach(() => {
  changed = []
  states = []
  rules = {}
  hub = new Hub(
    { changed: (root, reason) => changed.push(`${root}:${reason}`), state: (_r, s) => states.push(s) },
    async (root) => rules[root],
    { slowMs: 150 }
  )
})

const subjects = async (r: string) => {
  const l = await readLog(r, 0, 100)
  if (!l.ok) throw new Error(l.error)
  return l.value.commits.map((c) => c.subject)
}

describe('stage · unstage · commit · amend', () => {
  it('stages a file, commits through a temp message file, then amends', async () => {
    const r = repo()
    write(r, 'order.ts', 'x\n')
    write(r, '새 파일.txt', 'y\n')
    expect((await hub.write(r, { kind: 'stage', paths: ['order.ts'] })).ok).toBe(true)
    let st = await readStatus(r)
    expect(st.ok && st.value.files.map((f) => `${f.x}${f.y} ${f.path}`)).toEqual(['A. order.ts', '?? 새 파일.txt'])

    const msg = `feat: 주문 "따옴표" 'quote' $HOME \`x\`\n\n본문 줄`
    const c = await hub.write(r, { kind: 'commit', message: msg, amend: false })
    expect(c.ok).toBe(true)
    expect(c.args).toEqual(['commit', '-F', '<메시지 파일>'])
    expect(git(r, 'log', '-1', '--format=%B').trim()).toBe(msg)
    expect(await subjects(r)).toEqual([`feat: 주문 "따옴표" 'quote' $HOME \`x\``, 'init'])

    await hub.write(r, { kind: 'stage-all' })
    const a = await hub.write(r, { kind: 'commit', message: 'feat: 주문 + 새 파일', amend: true })
    expect(a.ok).toBe(true)
    expect(await subjects(r)).toEqual(['feat: 주문 + 새 파일', 'init'])
    st = await readStatus(r)
    expect(st.ok && st.value.files).toEqual([])
    // One reload per write, and only 「self」.
    expect(changed).toEqual(Array(4).fill(`${r}:self`))
  })

  it('unstage (also on a repository with no commits yet) and unstage-all', async () => {
    const r = repo()
    write(r, 'a.ts', '1')
    write(r, 'b.ts', '2')
    await hub.write(r, { kind: 'stage-all' })
    await hub.write(r, { kind: 'unstage', paths: ['a.ts'], unborn: false })
    let st = await readStatus(r)
    expect(st.ok && st.value.files.map((f) => `${f.x}${f.y} ${f.path}`)).toEqual(['A. b.ts', '?? a.ts'])
    await hub.write(r, { kind: 'unstage-all', unborn: false })
    st = await readStatus(r)
    expect(st.ok && st.value.files.every((f) => f.x === '?')).toBe(true)

    const empty = tmp()
    git(empty, 'init', '-q', '-b', 'main')
    write(empty, 'first.ts', '1')
    await hub.write(empty, { kind: 'stage', paths: ['first.ts'] })
    expect((await hub.write(empty, { kind: 'unstage', paths: ['first.ts'], unborn: true })).ok).toBe(true)
    st = await readStatus(empty)
    expect(st.ok && st.value.files).toEqual([{ x: '?', y: '?', path: 'first.ts', kind: 'untracked' }])
  })

  it('nothing staged → 「nothing」; a failing pre-commit hook → 「hook」 with its output', async () => {
    const r = repo()
    const nothing = await hub.write(r, { kind: 'commit', message: 'x', amend: false })
    expect(nothing.failure?.kind).toBe('nothing')
    hook(join(r, '.git'), 'pre-commit', 'echo "lint: 3 problems" >&2; exit 1')
    write(r, 'a.ts', '1')
    await hub.write(r, { kind: 'stage-all' })
    const h = await hub.write(r, { kind: 'commit', message: 'x', amend: false })
    expect(h.failure?.kind).toBe('hook')
    expect(h.stderr).toContain('lint: 3 problems')
    expect(h.line).toBe('lint: 3 problems')
  })
})

describe('branches · switch · stash', () => {
  it('create, switch, rename, delete (-d refuses unmerged, -D after confirmation)', async () => {
    const r = repo()
    expect((await hub.write(r, { kind: 'branch-create', name: 'feature/coupon' })).ok).toBe(true)
    commit(r, 'coupon.ts', 'feat: 쿠폰')
    expect((await hub.write(r, { kind: 'switch', name: 'main' })).ok).toBe(true)
    expect((await readRefs(r)).ok && (await readRefs(r) as { value: { head: { branch: string } } }).value.head.branch).toBe('main')
    expect((await hub.write(r, { kind: 'branch-rename', from: 'feature/coupon', to: 'feature/쿠폰' })).ok).toBe(true)
    const d = await hub.write(r, { kind: 'branch-delete', name: 'feature/쿠폰', force: false })
    expect(d.failure?.kind).toBe('not-merged')
    expect((await hub.write(r, { kind: 'branch-delete', name: 'feature/쿠폰', force: true })).ok).toBe(true)
    const refs = await readRefs(r)
    expect(refs.ok && refs.value.refs.map((x) => x.name)).toEqual(['main'])
    const exists = await hub.write(r, { kind: 'branch-create', name: 'main' })
    expect(exists.failure?.kind).toBe('exists')
  })

  it('switching over conflicting local changes stops with 「dirty」', async () => {
    const r = repo()
    git(r, 'switch', '-q', '-c', 'other')
    commit(r, 'README.md', 'other line')
    git(r, 'switch', '-q', 'main')
    write(r, 'README.md', 'local edit\n')
    const s = await hub.write(r, { kind: 'switch', name: 'other' })
    expect(s.failure?.kind).toBe('dirty')
  })

  it('stash push (with untracked) → listed with base and message → pop; drop; nothing to pop', async () => {
    const r = repo()
    const base = git(r, 'rev-parse', 'HEAD').trim()
    write(r, 'README.md', 'edit\n')
    write(r, 'new.ts', 'n\n')
    expect((await hub.write(r, { kind: 'stash-push', message: '환불 계산 실험' })).ok).toBe(true)
    let refs = await readRefs(r)
    if (!refs.ok) throw new Error(refs.error)
    expect(refs.value.stashes).toEqual([
      expect.objectContaining({ ref: 'stash@{0}', base, message: '환불 계산 실험', branch: 'main' })
    ])
    expect((await readStatus(r)).ok && ((await readStatus(r)) as { value: { files: unknown[] } }).value.files).toEqual([])
    const none = await hub.write(r, { kind: 'stash-push', message: '' })
    expect(none.ok).toBe(true)
    expect(none.notice).toMatch(/No local changes/)

    expect((await hub.write(r, { kind: 'stash-pop' })).ok).toBe(true)
    const st = await readStatus(r)
    expect(st.ok && st.value.files.map((f) => f.path)).toEqual(['README.md', 'new.ts'])

    await hub.write(r, { kind: 'stash-push', message: 'drop me' })
    expect((await hub.write(r, { kind: 'stash-drop', ref: 'stash@{0}' })).ok).toBe(true)
    refs = await readRefs(r)
    expect(refs.ok && refs.value.stashes).toEqual([])
    expect((await hub.write(r, { kind: 'stash-pop' })).failure?.kind).toBe('nothing')
  })
})

describe('fetch · pull · push against a local bare origin', () => {
  it('push -u a new branch, then a rejected push is 「behind」; pull ff-only fixes it', async () => {
    const { work, bare } = repoWithOrigin()
    // Someone else pushes to main.
    const other = tmp()
    git(other, 'clone', '-q', bare, '.')
    commit(other, 'deploy.yml', 'chore: 배포')
    git(other, 'push', '-q', 'origin', 'main')

    git(work, 'switch', '-q', '-c', 'feature/a')
    commit(work, 'a.ts', 'feat: a')
    const p = await hub.write(work, { kind: 'push', remote: 'origin', branch: 'feature/a', setUpstream: true })
    expect(p.ok).toBe(true)
    expect(git(work, 'rev-parse', '--abbrev-ref', 'feature/a@{upstream}').trim()).toBe('origin/feature/a')

    git(work, 'switch', '-q', 'main')
    commit(work, 'b.ts', 'feat: b')
    const rej = await hub.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })
    expect(rej.failure?.kind).toBe('behind')
    expect(rej.line).toMatch(/failed to push/)

    // Diverged: ff-only pull refuses, merge pull works.
    const ff = await hub.write(work, { kind: 'pull', mode: 'ff-only' })
    expect(ff.failure?.kind).toBe('diverged')
    expect((await hub.write(work, { kind: 'pull', mode: 'merge' })).ok).toBe(true)
    expect((await hub.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })).ok).toBe(true)
    expect((await hub.write(work, { kind: 'fetch' })).ok).toBe(true)
  })

  it('a server hook that says 「protected branch」 → 「protected」; other server refusals → 「remote-rejected」', async () => {
    const { work, bare } = repoWithOrigin()
    hook(bare, 'pre-receive', 'echo "error: GH006: Protected branch update failed for refs/heads/main." >&2; exit 1')
    commit(work, 'x.ts', 'x')
    const p = await hub.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })
    expect(p.failure?.kind).toBe('protected')
    hook(bare, 'pre-receive', 'echo "no thanks" >&2; exit 1')
    expect((await hub.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })).failure?.kind).toBe(
      'remote-rejected'
    )
  })

  it('force push is --force-with-lease and overwrites the remote branch', async () => {
    const { work } = repoWithOrigin()
    commit(work, 'x.ts', 'x')
    git(work, 'push', '-q')
    git(work, 'reset', '-q', '--hard', 'HEAD~1')
    commit(work, 'y.ts', 'y')
    expect((await hub.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })).failure?.kind).toBe('behind')
    expect((await hub.write(work, { kind: 'push-force', remote: 'origin', branch: 'main' })).ok).toBe(true)
    expect(git(work, 'rev-parse', 'origin/main').trim()).toBe(git(work, 'rev-parse', 'HEAD').trim())
  })

  it('force push: a commit of someone else that was only fetched is not thrown away', async () => {
    const { work, bare } = repoWithOrigin()
    commit(work, 'mine.ts', 'mine')
    git(work, 'push', '-q')
    const mate = join(tmp(), 'mate')
    git(work, 'clone', '-q', bare, mate)
    commit(mate, 'mate.ts', 'TEAMMATE')
    git(mate, 'push', '-q')
    git(work, 'commit', '-q', '--amend', '-m', 'mine, reworded')
    // What the automatic fetch does: from here the lease alone knows their commit and lets it be overwritten.
    git(work, 'fetch', '-q')
    const force = { kind: 'push-force', remote: 'origin', branch: 'main' } as const
    expect((await hub.write(work, force)).failure?.kind).toBe('unseen')
    expect(git(bare, 'log', '--format=%s', 'main')).toContain('TEAMMATE')
    // Taken in first, it goes — with their commit.
    git(work, 'pull', '-q', '--rebase')
    commit(work, 'more.ts', 'mine, once more')
    const ok = await hub.write(work, force)
    expect(ok.ok, ok.stderr).toBe(true)
    expect(git(bare, 'log', '--format=%s', 'main')).toContain('TEAMMATE')
  })

  describe('authentication', () => {
    let server: Server
    let url = ''
    afterAll(() => server?.close())

    it('a remote that wants a login fails fast as 「auth」 — git never prompts', async () => {
      server = createServer((_req, res) => {
        res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="shop-web"' })
        res.end('auth required')
      })
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
      const addr = server.address()
      url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/shop-web.git`
      const r = repo()
      git(r, 'remote', 'add', 'origin', url)
      const t0 = Date.now()
      const f = await hub.write(r, { kind: 'fetch' })
      expect(Date.now() - t0).toBeLessThan(5000)
      expect(f.failure?.kind).toBe('auth')
      expect(f.failure?.hint).toMatch(/묻거나 저장하지 않음/)
      expect(f.stderr).toMatch(/terminal prompts disabled|Authentication failed/)
      const p = await hub.write(r, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: true })
      expect(p.failure?.kind).toBe('auth')
    })
  })
})

describe('rules · cancel · slow', () => {
  it('a push-forbidden repository runs nothing and the command line says 「실행 안 함」', async () => {
    const { work, bare } = repoWithOrigin()
    rules[work] = { push: false }
    commit(work, 'x.ts', 'x')
    const recs: CommandRecord[] = []
    const off = onCommand((r) => recs.push(r))
    const p = await hub.write(work, { kind: 'push', remote: 'origin', branch: 'main', setUpstream: false })
    const f = await hub.write(work, { kind: 'push-force', remote: 'origin', branch: 'main' })
    off()
    expect(p.failure?.kind).toBe('blocked')
    expect(f.failure?.kind).toBe('blocked')
    expect(recs.map((r) => [r.blocked, r.args.slice(0, 2)])).toEqual([
      ['올리기 금지 저장소', ['push', '--progress']],
      ['강제 올리기 금지 저장소', ['push', '--force-with-lease']]
    ])
    expect(git(bare, 'rev-parse', 'main').trim()).not.toBe(git(work, 'rev-parse', 'HEAD').trim())
    expect(changed).toEqual([]) // nothing ran, nothing to reload
  })

  it('a write waiting for input is reported slow, and 「중단」 kills it (and its hook)', async () => {
    const r = repo()
    hook(join(r, '.git'), 'pre-commit', 'sleep 20')
    write(r, 'a.ts', '1')
    await hub.write(r, { kind: 'stage-all' })
    const t0 = Date.now()
    const pending = hub.write(r, { kind: 'commit', message: 'x', amend: false })
    await sleep(400)
    expect(states.some((s) => s.running === '커밋' && s.slow)).toBe(true)
    hub.cancel(r)
    const res = await pending
    expect(Date.now() - t0).toBeLessThan(5000)
    expect(res.code).toBeNull()
    expect(res.failure?.kind).toBe('canceled')
    expect(states[states.length - 1]).toMatchObject({ running: null, waiting: 0, slow: false })
    // No commit was made and the repository is usable again.
    expect(await subjects(r)).toEqual(['init'])
    hook(join(r, '.git'), 'pre-commit', 'exit 0')
    expect((await hub.write(r, { kind: 'commit', message: 'after', amend: false })).ok).toBe(true)
  })

  it('writes to one repository queue up; the second starts after the first ends', async () => {
    const r = repo()
    hook(join(r, '.git'), 'pre-commit', 'sleep 0.3')
    write(r, 'a.ts', '1')
    git(r, 'add', '-A')
    const order: string[] = []
    const off = onCommand((rec) => rec.write && order.push(`${rec.args[0]}${rec.running ? '+' : '-'}`))
    const a = hub.write(r, { kind: 'commit', message: 'a', amend: false })
    const b = hub.write(r, { kind: 'branch-create', name: 'next' })
    await Promise.all([a, b])
    off()
    expect(order).toEqual(['commit+', 'commit-', 'switch+', 'switch-'])
    expect(states.some((s) => s.running === '커밋' && s.waiting === 1)).toBe(true)
  })

  it('invalid input never reaches git', async () => {
    const r = repo()
    const recs: CommandRecord[] = []
    const off = onCommand((x) => recs.push(x))
    const res = await hub.write(r, { kind: 'branch-create', name: '--orphan' })
    off()
    expect(res.ok).toBe(false)
    expect(res.failure?.title).toMatch(/브랜치 이름/)
    expect(recs).toEqual([])
  })
})
