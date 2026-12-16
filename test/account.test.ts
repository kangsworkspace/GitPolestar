// 계정 연결 (12-14) — ⛔ only the fake gh (scripts/fake-gh/gh) and fake brew (scripts/fake-brew/brew)
// run here; `git config --global` goes to a temp file (GIT_CONFIG_GLOBAL), never this Mac's.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  cloneFolder,
  cloneUrl,
  identityMissing,
  identityProblem,
  LOGIN_ARGS,
  loginFixes,
  noreplyEmail,
  parseIdentity,
  parseLogin,
  parseRepoList,
  parseUser,
  SETUP_GIT_ARGS,
  suggestIdentity,
  type LoginEvent
} from '../src/shared/account'
import { classifyFailure } from '../src/shared/gitErrors'
import { formatCommand } from '../src/shared/gitParse'
import { accountState, cancelLogin, cloneRepo, initRepo, installGh, login, logout, readIdentity, remoteUrl, repoList, writeIdentity } from '../src/main/account'
import { findBrew } from '../src/main/gh'
import { cleanup, commit, git, repo, tmp } from './helpers/repo'
import { FAKE_BREW, FAKE_GH, fakeGh, type FakeGh } from './helpers/fakeGh'

afterAll(cleanup)

// What gh 2.x prints for `auth login --web` without a terminal (internal/authflow/flow.go ·
// pkg/cmd/auth/shared/login_flow.go), with the colours NO_COLOR would normally strip.
const GH_OUT =
  '\x1b[0;33m!\x1b[0m First copy your one-time code: \x1b[1mB3F1-9C2D\x1b[0m\n' +
  'Open this URL to continue in your web browser: https://github.com/login/device\n' +
  '✓ Authentication complete.\n- gh config set -h github.com git_protocol https\n✓ Configured git protocol\n✓ Logged in as \x1b[1mmina\x1b[0m\n'

describe('pure', () => {
  it('reads the code · URL · login from gh, and notices when gh wants to ask', () => {
    expect(parseLogin('')).toEqual({})
    expect(parseLogin(GH_OUT.split('\n')[0])).toEqual({ code: 'B3F1-9C2D', url: 'https://github.com/login/device' })
    expect(parseLogin(GH_OUT)).toEqual({ code: 'B3F1-9C2D', url: 'https://github.com/login/device', login: 'mina' })
    // gh --clipboard wording
    expect(parseLogin('! One-time code (ZZ99-AB12) copied to clipboard').code).toBe('ZZ99-AB12')
    expect(parseLogin('? Where do you use GitHub?  [Use arrows to move]').prompt).toBe(true)
    expect(parseLogin('--web or --with-token required when not running interactively').prompt).toBe(true)
    expect(parseLogin('unknown flag: --git-protocol').prompt).toBe(true)
    expect(formatCommand(LOGIN_ARGS, 'gh')).toBe('gh auth login --web --git-protocol https --hostname github.com')
    expect(formatCommand(SETUP_GIT_ARGS, 'gh')).toBe('gh auth setup-git --hostname github.com')
  })

  it('GitHub user → noreply email · suggested fields', () => {
    const u = parseUser('{"login":"mina","id":1234567,"name":"Mina Kim","avatar_url":"https://avatars.githubusercontent.com/u/1234567?v=4"}')
    expect(u).toEqual({ login: 'mina', id: 1234567, name: 'Mina Kim', avatar: 'https://avatars.githubusercontent.com/u/1234567?v=4' })
    expect(parseUser('{"login":"alex","id":7,"name":null,"avatar_url":"https://evil.test/a.png"}')).toEqual({ login: 'alex', id: 7 })
    expect(() => parseUser('{"login":"x"}')).toThrow()
    expect(noreplyEmail(u)).toBe('1234567+mina@users.noreply.github.com')
    // Empty → GitHub's; set values win; no GitHub → empty.
    expect(suggestIdentity({}, u)).toEqual({ name: 'Mina Kim', email: '1234567+mina@users.noreply.github.com' })
    expect(suggestIdentity({}, { login: 'alex', id: 7 })).toEqual({ name: 'alex', email: '7+alex@users.noreply.github.com' })
    expect(suggestIdentity({ name: '민아', email: 'mina@shop-web.test' }, u)).toEqual({ name: '민아', email: 'mina@shop-web.test' })
    expect(suggestIdentity({ name: '민아' }, u)).toEqual({ name: '민아', email: '1234567+mina@users.noreply.github.com' })
    expect(suggestIdentity(undefined)).toEqual({ name: '', email: '' })
    expect(identityProblem('', 'a@b')).toMatch(/이름/)
    expect(identityProblem('mina', 'mina')).toMatch(/이메일/)
    expect(identityProblem('mina', 'mina@shop-web.test')).toBeNull()
  })

  it('identity: scopes, the last value wins, the environment beats config, missing = no name or no email', () => {
    const out = 'global\tuser.name mina\nglobal\tuser.email mina@shop-web.test\nlocal\tuser.email mina@work.test\n'
    const id = parseIdentity(out)
    expect(id).toMatchObject({ name: 'mina', email: 'mina@work.test', nameFrom: 'global', emailFrom: 'local' })
    expect(id.global).toEqual({ name: 'mina', email: 'mina@shop-web.test' })
    expect(id.local).toEqual({ email: 'mina@work.test' })
    expect(identityMissing(id)).toBe(false)
    expect(identityMissing(parseIdentity(''))).toBe(true)
    expect(identityMissing(parseIdentity('global\tuser.name mina\n'))).toBe(true)
    expect(identityMissing(undefined)).toBe(false)
    const env = parseIdentity('', { GIT_AUTHOR_NAME: 'ci', GIT_COMMITTER_NAME: 'ci', GIT_AUTHOR_EMAIL: 'ci@x', GIT_COMMITTER_EMAIL: 'ci@x' })
    expect(env).toMatchObject({ name: 'ci', email: 'ci@x', nameFrom: 'env', emailFrom: 'env' })
    // Only the author half set (or empty strings): git would still look at config.
    expect(identityMissing(parseIdentity('', { GIT_AUTHOR_NAME: 'ci', GIT_AUTHOR_EMAIL: 'ci@x' }))).toBe(true)
    expect(identityMissing(parseIdentity('', { GIT_AUTHOR_NAME: '', GIT_COMMITTER_NAME: '' }))).toBe(true)
  })

  it('「GitHub 로그인」 fixes HTTPS github.com remotes only — SSH keeps 터미널', () => {
    expect(loginFixes('https://github.com/shop/shop-web.git')).toBe(true)
    expect(loginFixes('https://mina@github.com/shop/shop-web')).toBe(true)
    expect(loginFixes('git@github.com:shop/shop-web.git')).toBe(false)
    expect(loginFixes('ssh://git@github.com/shop/shop-web.git')).toBe(false)
    expect(loginFixes('https://gitlab.com/shop/shop-web.git')).toBe(false)
    expect(loginFixes('https://github.company.test/shop/shop-web.git')).toBe(false)
    expect(loginFixes(undefined)).toBe(false)
  })

  it('repo list → clone folder · URL', () => {
    const rs = parseRepoList(
      JSON.stringify([
        { nameWithOwner: 'mina/shop-web', description: '쇼핑몰', isPrivate: true, url: 'https://github.com/mina/shop-web', updatedAt: '2026-12-13T00:00:00Z' },
        { nameWithOwner: 'mina/dots', description: '', isPrivate: false, url: 'https://github.com/mina/dots' },
        { nope: 1 }
      ])
    )
    expect(rs.map((r) => [r.name, r.private, r.description])).toEqual([
      ['mina/shop-web', true, '쇼핑몰'],
      ['mina/dots', false, undefined]
    ])
    expect(cloneFolder(rs[0])).toBe('shop-web')
    expect(cloneUrl(rs[0])).toBe('https://github.com/mina/shop-web.git')
    expect(cloneUrl({ url: 'file:///x/a.git' })).toBe('file:///x/a.git')
    expect(() => parseRepoList('{}')).toThrow()
  })

  it('git refusing a commit for want of a name is its own failure, not 「훅」', () => {
    const f = classifyFailure('Author identity unknown\n\n*** Please tell me who you are.\n\nfatal: unable to auto-detect email address', '', 'commit')
    expect(f.kind).toBe('identity')
    expect(classifyFailure('fatal: empty ident name (for <>) not allowed', '', 'commit').kind).toBe('identity')
  })
})

describe('main/account with the fake gh · brew', () => {
  let gh: FakeGh
  const saved = { ...process.env }
  const KEYS = ['FAKE_GH_DIR', 'TAIL_GH', 'PATH', 'TAIL_BREW', 'FAKE_BREW_GH', 'FAKE_BREW_LOG', 'GIT_CONFIG_GLOBAL', 'TAIL_PROFILE_DIR']
  beforeEach(() => {
    gh = fakeGh()
    Object.assign(process.env, gh.env)
    gh.set('login-delay', '0.3')
  })
  afterEach(() => {
    cancelLogin()
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })

  it('login: code first, then done; setup-git runs; the account reads as logged in', async () => {
    gh.set('auth', '1')
    expect(await accountState()).toEqual({ kind: 'login' })
    const events: LoginEvent[] = []
    const end = await login(undefined, (e) => events.push(e))
    expect(events.map((e) => e.phase)).toEqual(['starting', 'code', 'done'])
    expect(events[1]).toEqual({ phase: 'code', code: 'ABCD-1234', url: 'https://github.com/login/device' })
    expect(end).toEqual({ phase: 'done', login: 'mina' })
    expect(gh.calls()).toContainEqual(LOGIN_ARGS)
    expect(gh.calls()).toContainEqual(SETUP_GIT_ARGS)
    const st = await accountState()
    // The fake's picture is not on GitHub's picture host: not loaded (CSP), the first letter shows.
    expect(st).toEqual({ kind: 'ok', user: { login: 'mina', id: 1234567, name: 'Mina Kim' } })
    expect(await logout()).toEqual({ ok: true, value: undefined })
    expect(await accountState()).toEqual({ kind: 'login' })
  })

  it('login fails after the code (expired): fail with gh line, no setup-git', async () => {
    gh.set('auth', '1')
    gh.set('login-fail', 'error: authorization expired, please try again')
    const events: LoginEvent[] = []
    const end = await login(undefined, (e) => events.push(e))
    expect(events.map((e) => e.phase)).toEqual(['starting', 'code', 'fail'])
    expect(end).toEqual({ phase: 'fail', line: 'error: authorization expired, please try again' })
    expect(gh.calls().some((c) => c[1] === 'setup-git')).toBe(false)
  })

  it('gh wants to ask (old gh): fail marked prompt → the window offers 터미널', async () => {
    gh.set('auth', '1')
    gh.set('login-prompt', '1')
    const end = await login(undefined, () => undefined)
    expect(end.phase).toBe('fail')
    expect(end.phase === 'fail' && end.prompt).toBe(true)
  })

  it('cancel while waiting for the browser: canceled, not logged in', async () => {
    gh.set('auth', '1')
    gh.set('login-delay', '5')
    const events: LoginEvent[] = []
    const p = login(undefined, (e) => {
      events.push(e)
      if (e.phase === 'code') setTimeout(cancelLogin, 50)
    })
    expect(await p).toEqual({ phase: 'canceled' })
    expect(await accountState()).toEqual({ kind: 'login' })
  })

  it('no gh: brew there → 「gh 설치」 runs the fake brew and gh appears; no brew → link', async () => {
    const dir = tmp('tail-brew-')
    const ghPath = join(dir, 'gh')
    process.env.TAIL_GH = ghPath // not there yet
    process.env.TAIL_BREW = 'none'
    expect(await accountState()).toEqual({ kind: 'missing', brew: false })
    process.env.TAIL_BREW = FAKE_BREW
    process.env.FAKE_BREW_GH = ghPath
    process.env.FAKE_BREW_LOG = join(dir, 'brew.log')
    expect(await accountState()).toEqual({ kind: 'missing', brew: true })
    gh.set('auth', '1')
    expect(await installGh()).toEqual({ ok: true, value: undefined })
    expect(readFileSync(join(dir, 'brew.log'), 'utf8').trim()).toBe('install gh')
    expect(existsSync(ghPath)).toBe(true)
    expect(await accountState()).toEqual({ kind: 'login' })
  })

  it('tests never find the real brew (a test profile without TAIL_BREW)', () => {
    expect(findBrew({ TAIL_PROFILE_DIR: '/tmp/p', PATH: '/opt/homebrew/bin' })).toBeNull()
    expect(findBrew({ TAIL_BREW: 'none' })).toBeNull()
    expect(findBrew({ TAIL_BREW: FAKE_BREW })).toBe(FAKE_BREW)
  })

  it('git name · email: read global + --local, write global into the temp config only', async () => {
    const cfg = join(tmp('tail-gcfg-'), 'gitconfig')
    process.env.GIT_CONFIG_GLOBAL = cfg
    const env = { ...process.env }
    for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL']) delete process.env[k]
    try {
      const r = repo()
      expect(identityMissing(await readIdentity(r))).toBe(true)
      const w = await writeIdentity('Mina Kim', '1234567+mina@users.noreply.github.com', r)
      expect(w.ok && w.value.global).toEqual({ name: 'Mina Kim', email: '1234567+mina@users.noreply.github.com' })
      expect(readFileSync(cfg, 'utf8')).toContain('1234567+mina@users.noreply.github.com')
      git(r, 'config', '--local', 'user.email', 'mina@work.test')
      const id = await readIdentity(r)
      expect(id).toMatchObject({ email: 'mina@work.test', emailFrom: 'local', local: { email: 'mina@work.test' } })
      // A commit through git now carries the saved name.
      commit(r, 'a.txt', 'first')
      expect(git(r, 'log', '-1', '--format=%an <%ae>').trim()).toBe('Mina Kim <mina@work.test>')
    } finally {
      Object.assign(process.env, env)
    }
  })

  it('repo list → clone a (local bare) repository · new repository only in an empty folder', async () => {
    const src = repo()
    commit(src, 'hello.txt', 'hello')
    const bareParent = tmp('tail-bare-')
    git(bareParent, 'clone', '-q', '--bare', src, 'shop-web.git')
    gh.set('repos.json', JSON.stringify([{ nameWithOwner: 'mina/shop-web', isPrivate: true, url: `file://${join(bareParent, 'shop-web')}` }]))
    const list = await repoList()
    expect(list.ok && list.value.map((x) => x.name)).toEqual(['mina/shop-web'])
    const into = tmp('tail-clone-')
    const r = list.ok ? list.value[0] : null
    const c = await cloneRepo(into, cloneUrl(r!), cloneFolder(r!))
    expect(c).toEqual({ ok: true, value: join(into, 'shop-web') })
    expect(readFileSync(join(into, 'shop-web', 'hello.txt'), 'utf8')).toContain('hello')
    expect(await remoteUrl(join(into, 'shop-web'), 'origin')).toBe(`file://${join(bareParent, 'shop-web.git')}`)
    // Same place again: refused, nothing overwritten.
    expect((await cloneRepo(into, cloneUrl(r!), cloneFolder(r!))).ok).toBe(false)

    const empty = join(tmp('tail-new-'), 'fresh')
    mkdirSync(empty)
    writeFileSync(join(empty, '.DS_Store'), '')
    expect(await initRepo(empty)).toEqual({ ok: true, value: empty })
    expect(existsSync(join(empty, '.git'))).toBe(true)
    const full = tmp('tail-full-')
    writeFileSync(join(full, 'notes.txt'), 'x')
    expect(await initRepo(full)).toEqual({ ok: false, error: '비어 있지 않은 폴더', code: 'not-empty' })
    expect(existsSync(join(full, '.git'))).toBe(false)
  })

  it('the fake is what runs', () => {
    expect(process.env.TAIL_GH).toBe(FAKE_GH)
  })
})
