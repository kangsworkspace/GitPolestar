import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// 바깥에서 한 작업: commits, merges, branches made outside the app — in a terminal, by an agent — used to
// show up only as the finished graph. Now a small window tells them one after another, repository by
// repository. Needs `npm run build:js`. TAIL_SHOTS=<dir> also keeps screenshots.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 바깥에서 한 작업을 하나씩 보여 주는 창', () => {
  let tmp = ''
  let web = ''
  let api = ''
  let profile = ''
  let app: ElectronApplication | undefined
  let page: Page
  const win = () => page.getByRole('log', { name: '바깥에서 한 작업' })
  const rows = (repo?: string) => win().locator(`${repo ? `[data-repo="${repo}"] ` : ''}li`)
  const kinds = (repo?: string) => rows(repo).evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')))
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }
  const commit = (repo: string, file: string, msg: string) => {
    writeFileSync(join(repo, file), `${msg}\n`)
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', msg)
  }
  const make = (name: string) => {
    const repo = join(tmp, name)
    git(tmp, 'init', '-q', '-b', 'main', repo)
    commit(repo, 'README.md', 'chore: 시작')
    return repo
  }
  /** No window came, though there was time for one (the watcher's wait + the window's own). */
  const stayedAway = async () => {
    await page.waitForTimeout(4000)
    return win().count()
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-replay-'))
    web = make('shop-web')
    api = make('shop-api')
    profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [web, api], activeTab: web, autoFetchMinutes: 0 }))
    ;({ app, page } = await launch(profile))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1320, 820))
    await page.getByText('chore: 시작').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('opening a repository tells nothing: there was no 「before」', async () => {
    expect(await stayedAway()).toBe(0)
  })

  it('a commit made in a terminal → the window, with the repository, the branch and the summary', async () => {
    commit(web, 'cart.ts', 'feat: 장바구니 합계')
    await win().waitFor({ timeout: 10000 })
    await rows('shop-web').first().waitFor({ timeout: 5000 })
    expect(await kinds()).toEqual(['commit'])
    const text = await rows().first().innerText()
    expect(text).toContain('커밋')
    expect(text).toContain('main')
    expect(text).toContain('feat: 장바구니 합계')
    // It takes no focus and blocks nothing: the graph behind it still answers.
    expect(await win().evaluate((el) => el.contains(document.activeElement))).toBe(false)
    await shot('replay-one')
  })

  it('× closes it', async () => {
    await win().getByRole('button', { name: '닫기' }).click()
    await win().waitFor({ state: 'detached', timeout: 3000 })
  })

  it('work in two repositories → one window, repository by repository, row after row; 「건너뛰기」 shows the rest at once', async () => {
    git(web, 'checkout', '-q', '-b', 'feature/pay')
    for (let i = 1; i <= 3; i++) commit(web, `pay${i}.ts`, `feat: 결제 ${i}`)
    git(web, 'checkout', '-q', 'main')
    git(web, 'merge', '-q', '--no-ff', '-m', 'Merge feature/pay', 'feature/pay')
    git(web, 'tag', 'v1.0.0')
    commit(api, 'orders.ts', 'feat: 주문 API')
    await win().waitFor({ timeout: 10000 })
    // Rows come one at a time: the count in the title bar is behind the total at first.
    const count = () => win().locator('header .n').innerText()
    await expect.poll(count, { timeout: 3000 }).toMatch(/^[1-3]\/\d+$/)
    await shot('replay-playing')
    await win().getByRole('button', { name: '건너뛰기' }).click()
    await expect.poll(async () => (await kinds('shop-web')).length, { timeout: 3000 }).toBeGreaterThan(3)
    await expect.poll(() => kinds('shop-api'), { timeout: 8000 }).toEqual(['commit'])
    // The side branch first — made, then its commits — then the merge that took it in, then the tag.
    expect(await kinds('shop-web')).toEqual(['branch', 'commit', 'commit', 'commit', 'merge', 'tag'])
    expect(await rows('shop-web').nth(1).innerText()).toContain('feature/pay')
    expect(await rows('shop-web').nth(4).innerText()).toContain('main')
    // Repositories in the order of their tabs.
    expect(await win().locator('[data-repo]').evaluateAll((els) => els.map((e) => e.getAttribute('data-repo')))).toEqual(['shop-web', 'shop-api'])
    await shot('replay-two-repos')
    await page.keyboard.press('Escape')
    await win().waitFor({ state: 'detached', timeout: 3000 })
  })

  it('what is done in the app is not told again', async () => {
    writeFileSync(join(web, 'cart.ts'), 'in the app\n')
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await page.getByText('작업 중').first().click({ timeout: 10000 })
    const panel = page.getByRole('complementary', { name: '커밋 패널' })
    await panel.locator('[data-file="u:cart.ts"]').waitFor({ timeout: 10000 })
    await panel.getByRole('button', { name: /모두 담기/ }).click()
    await panel.getByRole('textbox', { name: '커밋 요약' }).fill('fix: 앱에서 한 커밋')
    await panel.getByRole('button', { name: /^커밋 · 파일 1개/ }).click()
    await page.getByText('fix: 앱에서 한 커밋').first().waitFor({ timeout: 10000 })
    expect(await stayedAway()).toBe(0)
  })

  it('설정 › 일반 「바깥 작업 재생」 is on by default; turned off, the window stays away', async () => {
    await page.getByRole('button', { name: '설정', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: '설정' })
    await sheet.getByRole('button', { name: '일반' }).click()
    const box = sheet.getByRole('checkbox', { name: '바깥 작업 재생' })
    await shot('replay-setting')
    expect(await box.isChecked()).toBe(true)
    await box.uncheck()
    await expect.poll(() => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).replay, { timeout: 3000 }).toBe(false)
    await page.getByRole('button', { name: '설정 닫기' }).click()
    commit(web, 'quiet.ts', 'feat: 조용히')
    await page.getByText('feat: 조용히').first().waitFor({ timeout: 10000 })
    expect(await stayedAway()).toBe(0)
  })
})
