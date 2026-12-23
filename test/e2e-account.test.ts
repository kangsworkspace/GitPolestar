import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'
import { fakeGh, type FakeGh } from './helpers/fakeGh'

// 계정 연결 (12-14) through the built app (needs `npm run build:js`). ⛔ Only the fake gh runs, and
// `git config --global` goes to a temp file (GIT_CONFIG_GLOBAL) — never this Mac's.
//   ① first run: 시작 화면 → GitHub로 시작하기 → code → profile (noreply filled) → 완료 → 복제 → tab ·
//      a second start shows no 시작 화면
//   ② 건너뛰기 → no name · email → the commit panel asks (저장하고 커밋) · sidebar PR 칸 「GitHub 로그인」 ·
//      ⌘K 「GitHub 로그인」 → code in 설정 › 계정 → avatar
//   ③ push refused for auth: HTTPS github.com remote → 「GitHub 로그인」, SSH remote → 「터미널」 only

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

const settingsOf = (profile: string) => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')) as { welcome?: string }

describe.skipIf(!run)('Electron flow — 계정 (시작 화면 · 로그인 · 이름 · 이메일)', () => {
  let tmp = ''
  let src = ''
  let bare = ''
  let gcfg = ''
  let app: ElectronApplication | undefined
  let page: Page

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-account-'))
    src = join(tmp, 'src')
    git(tmp, 'init', '-q', '-b', 'main', src)
    writeFileSync(join(src, 'pay.ts'), 'export const pay = 1\n')
    git(src, 'add', '--', 'pay.ts')
    git(src, 'commit', '-q', '-m', 'chore: 시작')
    // The 「GitHub」 repository to clone: a local bare one (gh repo list points at it).
    git(tmp, 'clone', '-q', '--bare', src, join(tmp, 'gh', 'shop-web.git'))
    bare = join(tmp, 'gh', 'shop-web.git')
    gcfg = join(tmp, 'gitconfig')
  })

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  const open = async (profile: string, gh: FakeGh, extra: Record<string, string> = {}) => {
    // A step that failed before its own close() leaves its window behind.
    await app?.close().catch(() => undefined)
    ;({ app, page } = await launch(profile, { TAIL_WELCOME: '', GIT_CONFIG_GLOBAL: gcfg, ...extra }, gh, { identity: false }))
  }
  const menu = (action: object) => app!.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows()[0].webContents.send('menu', a), action)

  it('① first run: 시작 화면 → GitHub 로그인 (code) → profile → 완료 → 복제 → tab; second start: none', async () => {
    const profile = join(tmp, 'p1')
    mkdirSync(profile)
    const gh = fakeGh()
    gh.set('auth', '1')
    gh.set('login-delay', '1.5')
    gh.set('repos.json', JSON.stringify([{ nameWithOwner: 'mina/shop-web', description: '쇼핑몰', isPrivate: true, url: `file://${join(tmp, 'gh', 'shop-web')}` }]))
    const into = join(tmp, 'clones')
    mkdirSync(into)
    await open(profile, gh, { TAIL_PICK_DIR: into })
    const start = page.getByRole('dialog', { name: '시작' })
    await start.waitFor({ timeout: 20000 })
    await start.getByRole('button', { name: 'GitHub로 시작하기' }).click()
    await expect.poll(() => start.getByTestId('login-code').textContent(), { timeout: 8000 }).toBe('ABCD-1234')
    // Done by itself → the profile, with the GitHub name and noreply address filled in.
    await expect.poll(() => start.getByRole('textbox', { name: 'git 이메일', exact: true }).inputValue(), { timeout: 10000 }).toBe('1234567+mina@users.noreply.github.com')
    expect(await start.getByRole('textbox', { name: 'git 이름', exact: true }).inputValue()).toBe('Mina Kim')
    expect(gh.calls().some((c) => c[0] === 'auth' && c[1] === 'setup-git')).toBe(true)
    await start.getByRole('button', { name: '완료' }).click()
    await expect.poll(() => (existsSync(gcfg) ? readFileSync(gcfg, 'utf8') : ''), { timeout: 5000 }).toContain('1234567+mina@users.noreply.github.com')
    // (결정 2026-12-15) 「열기」 on a folder that is not a repository used to do nothing here. Now: a band, in the dialog.
    await start.getByRole('button', { name: '열기', exact: true }).click()
    const band = start.getByRole('alert', { name: `git 저장소 아님 · ${basename(into)}` })
    await band.waitFor({ timeout: 5000 })
    await band.getByRole('button', { name: 'git init' }).waitFor()
    await band.getByRole('button', { name: '닫기' }).click()
    await start.getByRole('button', { name: '복제', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: '복제' })
    await sheet.getByRole('button', { name: /mina\/shop-web/ }).click()
    await page.getByText('chore: 시작').first().waitFor({ timeout: 20000 })
    expect(existsSync(join(into, 'shop-web', 'pay.ts'))).toBe(true)
    await expect.poll(() => start.count(), { timeout: 3000 }).toBe(0)
    expect(settingsOf(profile).welcome).toBe('done')
    // Logged in: the avatar + id sit at the tab bar's right end (창 틀 12-15).
    await page.getByRole('button', { name: '계정' }).waitFor({ timeout: 5000 })
    await app!.close()
    app = undefined
    // Second start, same profile: straight to the repository.
    await open(profile, gh)
    await page.getByText('chore: 시작').first().waitFor({ timeout: 20000 })
    // The app has asked whether to show it, and the answer was no.
    expect(await page.evaluate(() => (window as unknown as { tail: { welcomeNeeded(): Promise<boolean> } }).tail.welcomeNeeded())).toBe(false)
    await page.getByRole('button', { name: '계정' }).waitFor({ timeout: 10000 })
    expect(await page.getByRole('dialog', { name: '시작' }).count()).toBe(0)
    await app!.close()
    app = undefined
  }, 90000)

  it('①-2 첫 저장소: a folder that is not a repository → 「git init」 → its tab, and the 시작 화면 is over', async () => {
    const profile = join(tmp, 'p1b')
    mkdirSync(profile)
    const plain = join(tmp, 'notes')
    mkdirSync(plain)
    writeFileSync(join(plain, 'todo.txt'), 'x\n')
    await open(profile, fakeGh(), { TAIL_PICK_DIR: plain })
    const start = page.getByRole('dialog', { name: '시작' })
    await start.waitFor({ timeout: 20000 })
    await start.getByRole('button', { name: 'GitHub로 시작하기' }).click()
    await start.getByRole('button', { name: '완료' }).click()
    await start.getByRole('button', { name: '열기', exact: true }).click()
    await start.getByRole('alert', { name: 'git 저장소 아님 · notes' }).getByRole('button', { name: 'git init' }).click()
    await page.getByRole('tab', { name: 'notes' }).waitFor({ timeout: 10000 })
    await expect.poll(() => start.count(), { timeout: 5000 }).toBe(0)
    expect(existsSync(join(plain, '.git'))).toBe(true)
    await app!.close()
    app = undefined
  }, 60000)

  it('② 건너뛰기 → the commit panel asks for name · email; ⌘K 「GitHub 로그인」 → code in 설정 › 계정', async () => {
    const work = join(tmp, 'work2')
    git(tmp, 'clone', '-q', bare, work)
    writeFileSync(join(work, 'pay.ts'), 'export const pay = 2\n')
    git(work, 'add', '--', 'pay.ts')
    rmSync(gcfg, { force: true })
    const profile = join(tmp, 'p2')
    mkdirSync(profile)
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [work], activeTab: work, autoFetchMinutes: 0 }))
    const gh = fakeGh()
    gh.set('auth', '1')
    gh.set('login-delay', '1.5')
    await open(profile, gh)
    const start = page.getByRole('dialog', { name: '시작' })
    await start.waitFor({ timeout: 20000 })
    await start.getByRole('button', { name: '건너뛰기' }).click()
    await expect.poll(() => settingsOf(profile).welcome, { timeout: 5000 }).toBe('skipped')

    // Sidebar PR 칸: a button, not a sentence.
    await page.getByRole('region', { name: 'PR' }).getByRole('button', { name: 'GitHub 로그인' }).waitFor({ timeout: 10000 })

    // WIP row → commit panel: no name · email anywhere → two fields + 저장하고 커밋 (empty: not logged in).
    await page.getByText('작업 중').first().click()
    const ask = page.getByLabel('커밋 이름 · 이메일')
    await ask.first().waitFor({ timeout: 10000 })
    expect(await page.getByRole('textbox', { name: 'git 이메일', exact: true }).inputValue()).toBe('')
    await page.getByLabel('커밋 요약').fill('fix: 결제 2')
    // ⌘↵ asks too (0.1.11): it used to commit with a name git made up. It goes to the empty field.
    for (const box of ['커밋 요약', '커밋 본문']) {
      await page.getByLabel(box).focus()
      await page.keyboard.press('Meta+Enter')
      await page.waitForTimeout(700)
      expect(git(work, 'log', '-1', '--format=%s'), box).not.toBe('fix: 결제 2')
      expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), box).toBe('git 이름')
    }
    await page.getByRole('textbox', { name: 'git 이름', exact: true }).fill('민아')
    await page.getByRole('textbox', { name: 'git 이메일', exact: true }).fill('mina@shop-web.test')
    await page.getByRole('button', { name: '저장하고 커밋' }).click()
    await expect.poll(() => git(work, 'log', '-1', '--format=%s|%an <%ae>'), { timeout: 10000 }).toBe('fix: 결제 2|민아 <mina@shop-web.test>')
    expect(readFileSync(gcfg, 'utf8')).toContain('mina@shop-web.test')

    // ⌘K → GitHub 로그인 → 설정 › 계정 with the code → done → avatar · id · 로그아웃.
    await menu({ type: 'find' })
    await page.getByRole('dialog', { name: '찾기' }).waitFor({ timeout: 5000 })
    await page.keyboard.type('GitHub 로그인')
    await page.keyboard.press('Enter')
    const settings = page.getByRole('dialog', { name: '설정' })
    await expect.poll(() => settings.getByTestId('login-code').textContent(), { timeout: 8000 }).toBe('ABCD-1234')
    await expect.poll(() => settings.getByTestId('account-me').textContent(), { timeout: 10000 }).toContain('mina')
    await page.keyboard.press('Escape')
    // ⌘K now offers the account instead of the login, and 복제.
    await menu({ type: 'find' })
    await page.keyboard.type('git 이름')
    await expect.poll(() => page.getByRole('dialog', { name: '찾기' }).getByRole('listbox').textContent(), { timeout: 5000 }).toContain('git 이름 · 이메일')
    await page.keyboard.press('Escape')
    await app!.close()
    app = undefined
  }, 90000)

  it('③ push refused for auth: HTTPS github.com → 「GitHub 로그인」 · SSH → 「터미널」', async () => {
    // A pushurl to a local bare repo whose hook answers like GitHub refusing credentials: nothing
    // leaves the machine, while `git remote get-url origin` shows the address the user sees.
    const deny = join(tmp, 'deny.git')
    git(tmp, 'init', '-q', '--bare', deny)
    writeFileSync(join(deny, 'hooks', 'pre-receive'), "#!/bin/sh\necho \"Authentication failed for 'https://github.com/shop/shop-web.git/'\" >&2\nexit 1\n")
    chmodSync(join(deny, 'hooks', 'pre-receive'), 0o755)
    const work = join(tmp, 'work3')
    git(tmp, 'clone', '-q', bare, work)
    writeFileSync(join(work, 'pay.ts'), 'export const pay = 3\n')
    git(work, 'commit', '-q', '-am', 'fix: 결제 3')
    git(work, 'remote', 'set-url', 'origin', 'https://github.com/shop/shop-web.git')
    git(work, 'config', 'remote.origin.pushurl', deny)
    const profile = join(tmp, 'p3')
    mkdirSync(profile)
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [work], activeTab: work, autoFetchMinutes: 0, welcome: 'skipped', notesSeen: '999.0.0' }))
    const gh = fakeGh()
    await open(profile, gh)
    await page.getByText('fix: 결제 3').first().waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: '올리기 (Push)', exact: true }).click()
    const band = page.getByRole('alert')
    await band.getByRole('button', { name: 'GitHub 로그인' }).waitFor({ timeout: 15000 })
    expect(await band.getByRole('button', { name: /터미널/ }).count()).toBe(0)
    await band.getByRole('button', { name: '닫기' }).click()

    git(work, 'remote', 'set-url', 'origin', 'git@github.com:shop/shop-web.git')
    await page.getByRole('button', { name: '올리기 (Push)', exact: true }).click()
    await band.getByRole('button', { name: /터미널/ }).waitFor({ timeout: 15000 })
    expect(await band.getByRole('button', { name: 'GitHub 로그인' }).count()).toBe(0)
  }, 60000)
})
