import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  createArgs,
  exposedEmails,
  nameProblem,
  nameTaken,
  offerNoreply,
  parseOrgs,
  remoteAddArgs,
  suggestName,
  urlProblem,
  type PublishDraft
} from '../src/shared/publish'
import { Hub } from '../src/main/git/hub'
import { connect, publish, publishInfo } from '../src/main/publish'
import { onCommand } from '../src/main/git/runGit'
import type { CommandRecord, RepoState } from '../src/shared/types'
import { fakeGh, type FakeGh } from './helpers/fakeGh'
import { cleanup, commit, git, hook, repo, tmp } from './helpers/repo'

// 「GitHub에 올리기」 (결정 2026-12-15). ⛔ Fake gh only: `repo create` makes a local bare repository.

const draft = (over: Partial<PublishDraft> = {}): PublishDraft => ({ owner: 'mina', name: 'shop-web', description: '', visibility: 'private', ...over })

describe('올리기 — 순수 함수', () => {
  it('argv: private unless 공개 was picked; the description stays one argument', () => {
    expect(createArgs(draft())).toEqual(['repo', 'create', 'mina/shop-web', '--private', '--source', '.', '--remote', 'origin', '--push'])
    expect(createArgs(draft({ visibility: 'public', description: ' --쇼핑몰\n둘째 줄 ' }))).toEqual([
      'repo', 'create', 'mina/shop-web', '--public', '--source', '.', '--remote', 'origin', '--push', '--description=--쇼핑몰 둘째 줄'
    ])
    expect(createArgs(draft({ owner: '' }))[2]).toBe('shop-web')
    expect(createArgs({ ...draft(), visibility: undefined as never })[3]).toBe('--private')
    expect(() => createArgs(draft({ name: '--public' }))).toThrow()
    expect(() => createArgs(draft({ owner: '--x' }))).toThrow()
  })

  it('names: what GitHub takes; a folder name is turned into one', () => {
    for (const ok of ['shop-web', 'a.b_c', 'A1']) expect(nameProblem(ok), ok).toBeNull()
    for (const bad of ['', ' ', '쇼핑몰', 'a b', 'a/b', '.', '..', 'x.git', '-x', 'a'.repeat(101)]) expect(nameProblem(bad), bad).not.toBeNull()
    expect(suggestName('shop web')).toBe('shop-web')
    expect(suggestName('쇼핑몰 web.git')).toBe('web')
    expect(suggestName('쇼핑몰')).toBe('')
  })

  it('주소로 잇기: an address git can push to, never one with a login in it', () => {
    expect(urlProblem('https://github.com/shop/shop-web.git')).toBeNull()
    expect(urlProblem('git@github.com:shop/shop-web.git')).toBeNull()
    expect(urlProblem('https://mina:pw@github.com/shop/shop-web.git')).toBe('주소에 비밀번호 · 토큰 있음')
    for (const bad of ['', 'shop-web', '--upload-pack=x', 'ext::sh -c x']) expect(urlProblem(bad), bad).not.toBeNull()
    expect(() => remoteAddArgs('--x')).toThrow()
  })

  it('noreply: offered for 공개 only, and not when it would change nothing', () => {
    const u = { login: 'mina', id: 7 }
    const me = 'mina@shop-web.test'
    expect(offerNoreply({ visibility: 'public' }, me, 'global', u)).toBe('7+mina@users.noreply.github.com')
    expect(offerNoreply({ visibility: 'private' }, me, 'global', u)).toBeNull()
    expect(offerNoreply({ visibility: 'public' }, '7+mina@users.noreply.github.com', 'global', u)).toBeNull()
    expect(offerNoreply({ visibility: 'public' }, me, 'env', u)).toBeNull()
    expect(offerNoreply({ visibility: 'public' }, me, 'global', undefined)).toBeNull()
  })

  it('orgs · addresses in commits · 「이미 있는 이름」', () => {
    expect(parseOrgs('[{"login":"shop"},{"login":"--x y"},{"id":1}]')).toEqual(['shop'])
    expect(() => parseOrgs('{}')).toThrow()
    expect(exposedEmails(['a@x.test', 'b@x.test', 'a@x.test', '7+mina@users.noreply.github.com', 'noreply@github.com', ''].join('\n'))).toEqual(['a@x.test', 'b@x.test'])
    expect(nameTaken('GraphQL: Name already exists on this account (createRepository)')).toBe(true)
    expect(nameTaken('HTTP 401')).toBe(false)
  })
})

describe('올리기 — 가짜 gh · 임시 저장소', () => {
  let gh: FakeGh
  let hub: Hub
  let last: RepoState | undefined
  let seen: CommandRecord[]
  let off: () => void
  let env: NodeJS.ProcessEnv

  beforeEach(() => {
    env = { ...process.env }
    gh = fakeGh()
    Object.assign(process.env, gh.env)
    hub = new Hub({ changed: () => undefined, state: (_root, st) => (last = st) }, async () => undefined)
    seen = []
    off = onCommand((r) => seen.push(r))
  })
  afterEach(() => {
    off()
    for (const k of ['FAKE_GH_DIR', 'TAIL_GH', 'PATH']) process.env[k] = env[k]
    if (!env.FAKE_GH_DIR) delete process.env.FAKE_GH_DIR
    if (!env.TAIL_GH) delete process.env.TAIL_GH
    cleanup()
  })

  const bare = (name: string) => join(gh.dir, 'remotes', `${name}.git`)
  const creates = () => gh.calls().filter((c) => c[0] === 'repo' && c[1] === 'create')

  it('makes the repository, adds origin, pushes with upstream — and shows that gh command', async () => {
    const d = repo()
    const r = await publish(hub, d, draft())
    expect(r).toEqual({ ok: true, url: 'https://github.test/mina/shop-web' })
    expect(creates()).toEqual([createArgs(draft())])
    expect(git(bare('mina/shop-web'), 'rev-parse', 'main')).toBe(git(d, 'rev-parse', 'main'))
    expect(git(d, 'rev-parse', '--abbrev-ref', 'main@{upstream}').trim()).toBe('origin/main')
    const rec = seen.filter((s) => s.tool === 'gh' && s.args[1] === 'create')
    expect(rec.map((s) => [s.running ?? false, s.code])).toEqual([[true, null], [false, 0]])
    expect(last?.undo).toEqual({ off: '올리기 · 이미 원격에' })
  })

  it('noreply goes into this repository only', async () => {
    const d = repo()
    await publish(hub, d, draft({ visibility: 'public', localEmail: '7+mina@users.noreply.github.com' }))
    expect(git(d, 'config', '--local', 'user.email').trim()).toBe('7+mina@users.noreply.github.com')
    expect(() => git(d, 'config', '--global', 'user.email')).toThrow()
    const e = repo()
    await publish(hub, e, draft({ name: 'other' }))
    expect(() => git(e, 'config', '--local', 'user.email')).toThrow()
  })

  it('no commit · a remote already there · not logged in · push 금지 → nothing is created', async () => {
    const empty = tmp()
    git(empty, 'init', '-q', '-b', 'main')
    expect(await publish(hub, empty, draft())).toMatchObject({ ok: false, why: 'commit' })
    const d = repo()
    expect(await publish(hub, d, draft(), { push: false })).toMatchObject({ ok: false })
    expect(seen.some((s) => s.blocked && s.tool === 'gh')).toBe(true)
    gh.set('auth', '1')
    expect(await publish(hub, d, draft())).toMatchObject({ ok: false, why: 'login' })
    gh.set('auth', '0')
    git(d, 'remote', 'add', 'upstream', tmp())
    expect(await publish(hub, d, draft())).toMatchObject({ ok: false, error: '원격 있음' })
    expect(creates()).toEqual([])
  })

  it('name exists → taken, no origin; then another name works', async () => {
    const d = repo()
    git(gh.dir, 'init', '-q', '--bare', bare('mina/shop-web'))
    expect(await publish(hub, d, draft())).toMatchObject({ ok: false, why: 'taken', error: '이미 있는 이름' })
    expect(git(d, 'remote').trim()).toBe('')
    expect(await publish(hub, d, draft({ name: 'shop-web-2' }))).toMatchObject({ ok: true })
  })

  it('created but the push failed → origin stays, why = remote', async () => {
    const d = repo()
    gh.set('push-fail', 'fatal: unable to access: Could not resolve host: github.com')
    expect(await publish(hub, d, draft())).toMatchObject({ ok: false, why: 'remote' })
    expect(git(d, 'remote').trim()).toBe('origin')
  })

  it('주소로 잇기: remote add + push -u; a bad address leaves no origin; a filled repository keeps it', async () => {
    const d = repo()
    expect(await connect(hub, d, `file://${join(tmp(), 'nope.git')}`)).toMatchObject({ ok: false })
    expect(git(d, 'remote').trim()).toBe('')
    const b = tmp()
    git(b, 'init', '-q', '--bare', '-b', 'main')
    expect(await connect(hub, d, `file://${b}`)).toEqual({ ok: true })
    expect(git(b, 'rev-parse', 'main')).toBe(git(d, 'rev-parse', 'main'))
    expect(git(d, 'rev-parse', '--abbrev-ref', 'main@{upstream}').trim()).toBe('origin/main')
    const other = tmp()
    git(other, 'init', '-q', '-b', 'main')
    commit(other, 'b.txt', 'another root')
    expect(await connect(hub, other, `file://${b}`)).toMatchObject({ ok: false, why: 'remote' })
    expect(git(other, 'remote').trim()).toBe('origin')
  })

  it('주소로 잇기: a refused login takes the address out again (auth)', async () => {
    const d = repo()
    const b = tmp()
    git(b, 'init', '-q', '--bare')
    hook(b, 'pre-receive', "echo \"Authentication failed for 'https://github.com/x.git/'\" >&2; exit 1")
    expect(await connect(hub, d, `file://${b}`)).toMatchObject({ ok: false, why: 'auth' })
    expect(git(d, 'remote').trim()).toBe('')
  })

  it('중단 before anything is made → canceled, no origin', async () => {
    const d = repo()
    gh.set('create-delay', '20')
    const p = publish(hub, d, draft())
    await expect.poll(() => creates().length, { timeout: 8000 }).toBe(1)
    hub.cancel(d)
    expect(await p).toMatchObject({ ok: false, why: 'canceled' })
    expect(existsSync(bare('mina/shop-web'))).toBe(false)
    expect(git(d, 'remote').trim()).toBe('')
  })

  it('publishInfo: orgs · addresses · commits; unreadable orgs = none', async () => {
    const d = repo()
    gh.set('orgs.json', '[{"login":"shop"}]')
    expect(await publishInfo(d)).toEqual({ orgs: ['shop'], emails: ['mina@shop-web.test'], commits: 1 })
    gh.set('orgs.json', 'oops')
    expect((await publishInfo(d)).orgs).toEqual([])
  })
})
