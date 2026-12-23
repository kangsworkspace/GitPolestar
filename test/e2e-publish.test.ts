import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'
import { fakeGh, type FakeGh } from './helpers/fakeGh'

// 「GitHub에 올리기」 (결정 2026-12-15) through the built app (needs `npm run build:js`).
// ⛔ Only the fake gh runs: `repo create` there makes a bare repository in a temp folder.
//   ① git init'd folder: button in Push's place → 먼저 커밋 → commit → sheet (비공개) → confirm → Push is back
//   ② 공개: name exists → back to the name · 공개 in bold · noreply --local · global file untouched
//   ③ 주소로 잇기   ④ not logged in → 「GitHub 로그인」 in both places

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'
const NAME = 'GitHub에 올리기'

describe.skipIf(!run)('Electron flow — GitHub에 올리기', () => {
  let tmp = ''
  let gcfg = ''
  let app: ElectronApplication | undefined
  let page: Page
  let n = 0

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-publish-'))
    gcfg = join(tmp, 'gitconfig')
    writeFileSync(gcfg, '[user]\n\tname = mina\n\temail = mina@shop-web.test\n')
  })
  afterEach(async () => {
    await app?.close().catch(() => undefined)
    app = undefined
  })
  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  const start = async (work: string, gh: FakeGh) => {
    const profile = join(tmp, `p${++n}`)
    mkdirSync(profile)
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [work], activeTab: work, autoFetchMinutes: 0, welcome: 'skipped', notesSeen: '999.0.0' }))
    ;({ app, page } = await launch(profile, { GIT_CONFIG_GLOBAL: gcfg }, gh, { identity: false }))
  }
  const make = (name: string, commit = true) => {
    const d = join(tmp, name)
    git(tmp, 'init', '-q', '-b', 'main', d)
    writeFileSync(join(d, 'pay.ts'), 'export const pay = 1\n')
    if (commit) {
      git(d, 'add', '--', 'pay.ts')
      git(d, 'commit', '-q', '-m', 'chore: 시작')
    }
    return d
  }
  const tool = () => page.locator('.tools').getByRole('button', { name: NAME })
  const sheet = () => page.getByRole('dialog', { name: NAME })
  const created = (gh: FakeGh) => gh.calls().filter((c) => c[0] === 'repo' && c[1] === 'create')

  it('① no commit → 먼저 커밋; after it, 비공개 by default, one confirm, then Push is back', async () => {
    const work = make('shop web', false)
    const gh = fakeGh()
    await start(work, gh)
    await tool().click({ timeout: 20000 })
    const first = page.getByRole('alertdialog', { name: '커밋 필요' })
    await first.waitFor({ timeout: 5000 })
    expect(await sheet().count()).toBe(0)
    await first.getByRole('button', { name: '커밋하기' }).click()
    await page.getByLabel('커밋 요약').waitFor({ timeout: 5000 })
    git(work, 'add', '--', 'pay.ts')
    git(work, 'commit', '-q', '-m', 'chore: 시작')
    await page.getByText('chore: 시작').first().waitFor({ timeout: 15000 })

    await tool().click()
    await sheet().waitFor({ timeout: 5000 })
    expect(await sheet().getByLabel('저장소 이름').inputValue()).toBe('shop-web')
    expect(await sheet().getByRole('radio', { name: '비공개' }).getAttribute('aria-checked')).toBe('true')
    expect(await sheet().getByRole('checkbox').count()).toBe(0)
    await sheet().getByLabel('저장소 설명').fill('쇼핑몰')
    await sheet().getByRole('button', { name: '올리기…' }).click()
    const ask = sheet().getByRole('alertdialog', { name: '올리기 확인' })
    await expect.poll(() => ask.textContent()).toContain('gh repo create mina/shop-web --private')
    expect(created(gh)).toEqual([])
    await ask.getByRole('button', { name: '올리기' }).click()
    await expect.poll(() => sheet().count(), { timeout: 15000 }).toBe(0)
    expect(created(gh)).toHaveLength(1)
    expect(created(gh)[0]).toContain('--private')
    expect(git(join(gh.dir, 'remotes/mina/shop-web.git'), 'log', '--format=%s', 'main')).toBe('chore: 시작')
    await page.locator('.tools').getByRole('button', { name: '올리기 (Push)', exact: true }).waitFor({ timeout: 10000 })
    expect(await page.getByRole('button', { name: NAME }).count()).toBe(0)
  }, 90000)

  it('② 공개 · an organization · the name exists → back to it · noreply for this repository only', async () => {
    const work = make('pay-kit')
    const gh = fakeGh()
    gh.set('orgs.json', '[{"login":"shop"}]')
    git(tmp, 'init', '-q', '--bare', join(gh.dir, 'remotes/shop/pay-kit.git'))
    await start(work, gh)
    const global = readFileSync(gcfg, 'utf8')
    // The status bar has the same button.
    await page.getByRole('contentinfo').getByRole('button', { name: NAME }).click({ timeout: 20000 })
    await sheet().waitFor({ timeout: 5000 })
    await expect.poll(() => sheet().getByLabel('올릴 곳').textContent(), { timeout: 5000 }).toContain('shop')
    await sheet().getByLabel('올릴 곳').selectOption('shop')
    await sheet().getByRole('radio', { name: '공개', exact: true }).click()
    const box = sheet().getByRole('checkbox', { name: /noreply/ })
    await box.waitFor({ timeout: 5000 })
    expect(await box.isChecked()).toBe(true)
    expect(await sheet().getByTestId('publish-emails').textContent()).toContain('mina@shop-web.test')
    await sheet().getByRole('button', { name: '올리기…' }).click()
    const ask = sheet().getByRole('alertdialog', { name: '올리기 확인' })
    expect(await ask.getByTestId('publish-vis').locator('b').textContent()).toBe('공개')
    await ask.getByRole('button', { name: '올리기' }).click()
    await sheet().getByRole('alert').filter({ hasText: '이미 있는 이름' }).waitFor({ timeout: 10000 })
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label')), { timeout: 5000 }).toBe('저장소 이름')
    await sheet().getByLabel('저장소 이름').fill('pay-kit-2')
    expect(await sheet().getByRole('alert').count()).toBe(0)
    await sheet().getByRole('button', { name: '올리기…' }).click()
    await ask.getByRole('button', { name: '올리기' }).click()
    await expect.poll(() => sheet().count(), { timeout: 15000 }).toBe(0)
    expect(git(work, 'config', '--local', 'user.email')).toBe('1234567+mina@users.noreply.github.com')
    expect(readFileSync(gcfg, 'utf8')).toBe(global)
  }, 90000)

  it('③ 주소로 잇기: an empty repository by its address', async () => {
    const work = make('mail-kit')
    const bare = join(tmp, 'mail-kit.git')
    git(tmp, 'init', '-q', '--bare', '-b', 'main', bare)
    const gh = fakeGh()
    await start(work, gh)
    await tool().click({ timeout: 20000 })
    await sheet().getByRole('button', { name: '주소로 연결' }).click()
    await sheet().getByLabel('원격 주소').fill(`file://${bare}`)
    await sheet().getByRole('button', { name: '연결…' }).click()
    await sheet().getByRole('alertdialog', { name: '연결 확인' }).getByRole('button', { name: '연결' }).click()
    await expect.poll(() => sheet().count(), { timeout: 15000 }).toBe(0)
    expect(git(bare, 'rev-parse', 'main')).toBe(git(work, 'rev-parse', 'main'))
    expect(created(gh)).toEqual([])
  }, 60000)

  it('④ not logged in: the button is 「GitHub 로그인」 (설정 › 계정)', async () => {
    const work = make('admin-kit')
    const gh = fakeGh()
    gh.set('auth', '1')
    await start(work, gh)
    const login = page.locator('.tools').getByRole('button', { name: 'GitHub 로그인' })
    await login.waitFor({ timeout: 20000 })
    expect(await page.getByRole('button', { name: NAME }).count()).toBe(0)
    await login.click()
    await page.getByRole('dialog', { name: '설정' }).getByTestId('login-code').waitFor({ timeout: 10000 })
    expect(created(gh)).toEqual([])
  }, 60000)
})
