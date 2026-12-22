import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, menuLabels } from './helpers/electron'

// 꺼내기 (needs `npm run build:js`): the button shows no count and takes nothing out by itself — it opens the
// stashes, the newest chosen; a second press takes out that one. ↑ ↓ Enter Esc, right click, 움직임 줄이기.
// TAIL_SHOTS=<dir> also keeps screenshots, TAIL_THEME=<id> the theme.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 꺼내기 목록', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page
  const list = () => git(repo, 'stash', 'list').split('\n').filter(Boolean).map((l) => l.replace(/^stash@\{\d+\}: On main: /, ''))
  const pop = () => page.locator('.tools').getByRole('button', { name: '꺼내기 (Pop)', exact: true })
  const menu = () => page.getByRole('menu', { name: '꺼내기 (Pop)' })
  const card = () => page.getByRole('tooltip')
  const ask = () => page.locator('.popask')
  const on = () => page.locator('.popi.on .nm').textContent().catch(() => null)
  const focused = () => page.evaluate(() => document.activeElement?.querySelector('.nm')?.textContent ?? null)
  const shot = async (name: string, wait = 0) => {
    if (!process.env.TAIL_SHOTS) return
    await page.waitForTimeout(wait)
    await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-pop-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const files = ['cart', 'pay', 'mail', 'coupon']
    for (const f of files) writeFileSync(join(repo, `${f}.ts`), `${f} 1\n`)
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: start')
    for (const f of files) {
      writeFileSync(join(repo, `${f}.ts`), `${f} 2\n`)
      if (f === 'pay') writeFileSync(join(repo, 'pay new.ts'), 'new\n')
      git(repo, 'stash', 'push', '-q', '-u', '-m', `${f} try`)
    }
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, motion: 'on', ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) }))
    ;({ app, page } = await launch(profile))
    await page.locator('.tools [data-op="pop"][aria-disabled="false"]').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('no number on the button; pressing it opens the list and takes nothing out', async () => {
    expect(await pop().locator('.bd').count()).toBe(0)
    await pop().click()
    await menu().waitFor({ timeout: 5000 })
    expect(await menu().locator('.nm').allTextContents()).toEqual(['coupon try', 'mail try', 'pay try', 'cart try'])
    await expect.poll(focused).toBe('coupon try')
    expect(await pop().getAttribute('aria-expanded')).toBe('true')
    await shot('pop-open', 900)
    const [b, m] = [await pop().boundingBox(), await menu().boundingBox()]
    expect(m!.y).toBeGreaterThanOrEqual(b!.y + b!.height - 1)
    expect(m!.x).toBeLessThan(b!.x + b!.width / 2)
    expect(m!.x + m!.width).toBeGreaterThan(b!.x + b!.width / 2)
    expect(list()).toHaveLength(4)
  })

  it('each row says which branch, when, and how many files', async () => {
    await expect.poll(() => menu().locator('.mono').allTextContents()).toEqual([1, 1, 2, 1].map((n) => expect.stringMatching(new RegExp(`^main · 오늘 \\d\\d:\\d\\d · 파일 ${n}개$`))))
  })

  it('resting on a row → the card beside the list: its files and the lines that changed, not in 기록', async () => {
    const row = menu().locator('.popi').nth(2)
    await row.hover()
    await card().waitFor({ timeout: 5000 })
    const text = await card().innerText()
    for (const x of ['pay try', 'pay.ts', 'pay new.ts', 'pay 1', 'pay 2']) expect(text).toContain(x)
    const [c, m] = [await card().boundingBox(), await menu().boundingBox()]
    expect(c!.x >= m!.x + m!.width || c!.x + c!.width <= m!.x).toBe(true)
    await shot('pop-peek', 250)
    // The next row answers too, though the focus moved with the pointer.
    await menu().locator('.popi').nth(1).hover()
    await expect.poll(() => card().innerText().catch(() => ''), { timeout: 5000 }).toContain('mail 2')
    // The × says what it does, and the command line which command.
    await menu().locator('.popx').hover()
    await expect.poll(() => card().innerText().catch(() => ''), { timeout: 5000 }).toContain('필요 없는 임시 보관을 지운다')
    expect(await page.locator('.cmdl').textContent()).toContain('git stash drop stash@{1}')
    await shot('pop-x-tip', 250)
    await page.mouse.move(700, 700)
    await expect.poll(() => card().count()).toBe(0)
    await page.keyboard.press('Home')
    await expect.poll(focused).toBe('coupon try')
    // Resting on a row with the keys shows it as well.
    await card().waitFor({ timeout: 5000 })
    expect(await card().innerText()).toContain('coupon 2')
  })

  it('↓ ↑ End go along, the star with them; Esc closes, back on the button, nothing done', async () => {
    const star = () => page.locator('.popcur .t1').evaluate((e) => e.getBoundingClientRect().top)
    const dates = () => page.locator('.popi .mono').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().right)))
    const [from, still] = [await star(), await dates()]
    expect(new Set(still).size).toBe(1)
    await page.keyboard.press('ArrowDown')
    await expect.poll(focused).toBe('mail try')
    // Choosing another row does not push its date aside.
    expect(await dates()).toEqual(still)
    await expect.poll(async () => (await star()) - from, { timeout: 3000 }).toBeGreaterThan(20)
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await expect.poll(focused).toBe('cart try')
    await page.keyboard.press('Escape')
    await expect.poll(() => menu().count()).toBe(0)
    await expect.poll(() => pop().evaluate((e) => e === document.activeElement)).toBe(true)
    expect(list()).toHaveLength(4)
  })

  it('the Enter that opened it, held down, takes nothing out; a new one does', async () => {
    await page.keyboard.down('Enter')
    await menu().waitFor({ timeout: 5000 })
    await expect.poll(focused).toBe('coupon try')
    await page.keyboard.down('Enter')
    await page.keyboard.down('Enter')
    await page.waitForTimeout(400)
    expect(list()).toHaveLength(4)
    await page.keyboard.up('Enter')
    await page.keyboard.press('ArrowDown')
    await expect.poll(on).toBe('mail try')
    await page.keyboard.press('Enter')
    await page.locator('.popf.f1').waitFor({ state: 'attached', timeout: 5000 })
    await expect.poll(list, { timeout: 10000 }).toEqual(['coupon try', 'pay try', 'cart try'])
    // The flight is over by itself.
    await expect.poll(() => page.locator('.popfly').count(), { timeout: 5000 }).toBe(0)
    expect(await menu().count()).toBe(0)
  })

  it('a click on a row takes that one; right click has the rest', async () => {
    await pop().click()
    const m = await menuLabels(app, () => menu().getByRole('menuitem', { name: /cart try/ }).click({ button: 'right' }))
    expect(m.lines.join('\n')).toMatch(/꺼내기/)
    await expect.poll(() => menu().count()).toBe(0)
    await pop().click()
    await menu().getByRole('menuitem', { name: /cart try/ }).click()
    await expect.poll(list, { timeout: 10000 }).toEqual(['coupon try', 'pay try'])
  })

  it('지우기: one press asks in the row, Esc or another row takes it back, and pressing the row then pops nothing', async () => {
    await pop().click()
    await menu().waitFor({ timeout: 5000 })
    expect(await menu().getByRole('menuitem', { name: '버리기 (Drop)' }).count()).toBe(1)
    await menu().getByRole('menuitem', { name: '버리기 (Drop)' }).click()
    await ask().waitFor({ timeout: 5000 })
    expect(await page.locator('.cmdl').textContent()).toContain('git stash drop stash@{0}')
    await shot('pop-ask', 300)
    await page.keyboard.press('Escape')
    await expect.poll(() => ask().count()).toBe(0)
    expect(await menu().count()).toBe(1)
    await expect.poll(focused).toBe('coupon try')
    await page.keyboard.press('Delete')
    await ask().waitFor({ timeout: 5000 })
    await page.keyboard.press('ArrowDown')
    await expect.poll(() => ask().count()).toBe(0)
    await expect.poll(focused).toBe('pay try')
    await page.keyboard.press('Delete')
    await ask().waitFor({ timeout: 5000 })
    await page.locator('.popi.on .nm').click()
    await expect.poll(() => ask().count()).toBe(0)
    expect(list()).toEqual(['coupon try', 'pay try'])
  })

  it('the second press drops it: dust, the list stays with the next one chosen, and Undo brings it back', async () => {
    const before = git(repo, 'status', '--porcelain')
    await page.keyboard.press('Delete')
    await ask().waitFor({ timeout: 5000 })
    await page.keyboard.press('Enter')
    await page.locator('.dust').waitFor({ state: 'attached', timeout: 5000 })
    await expect.poll(list, { timeout: 10000 }).toEqual(['coupon try'])
    await expect.poll(() => menu().locator('.nm').allTextContents()).toEqual(['coupon try'])
    await expect.poll(focused).toBe('coupon try')
    expect(git(repo, 'status', '--porcelain')).toBe(before)
    await page.keyboard.press('Escape')
    await expect.poll(() => menu().count()).toBe(0)
    await page.locator('.tools').getByRole('button', { name: '실행 취소 (Undo)', exact: true }).click()
    await page.locator('.strip .btn.pri, .strip .btn.danger').first().click()
    await expect.poll(list, { timeout: 10000 }).toEqual(['pay try', 'coupon try'])
  })

  it('Enter pressed twice at 「버리기」: one is dropped, and the next one is not taken out', async () => {
    const before = git(repo, 'status', '--porcelain')
    // Right after its own Undo the app takes what happens in .git for its own.
    await page.waitForTimeout(1500)
    git(repo, 'stash', 'store', '-m', 'On main: twice', git(repo, 'commit-tree', 'stash@{0}^{tree}', '-p', 'stash@{0}^1', '-p', 'stash@{0}^2', '-m', 'On main: twice'))
    await expect.poll(() => list().length).toBe(3)
    await page.locator('[data-group="stash"] .nm', { hasText: 'twice' }).waitFor({ timeout: 10000 })
    await pop().click()
    await menu().waitFor({ timeout: 5000 })
    await expect.poll(focused).toBe('twice')
    await page.keyboard.press('Delete')
    await ask().waitFor({ timeout: 5000 })
    await page.keyboard.press('Enter')
    await page.waitForTimeout(60)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    await page.keyboard.press('Enter')
    await expect.poll(() => menu().locator('.nm').count()).toBe(2)
    await page.waitForTimeout(800)
    expect(list()).toEqual(['pay try', 'coupon try'])
    expect(git(repo, 'status', '--porcelain')).toBe(before)
    await page.keyboard.press('Escape')
    await expect.poll(() => menu().count()).toBe(0)
  })

  it('a new tab puts it away: back here it is closed', async () => {
    await pop().click()
    await menu().waitFor({ timeout: 5000 })
    await page.evaluate(() => (document.querySelector('.tbar [aria-label^="새 탭"]') as HTMLElement).click())
    await expect.poll(() => menu().count()).toBe(0)
    await page.locator('.tbar').getByText('shop-web', { exact: true }).click()
    await pop().waitFor({ timeout: 5000 })
    await page.waitForTimeout(500)
    expect(await menu().count()).toBe(0)
  })

  it('pressing beside it closes it', async () => {
    await pop().click()
    await menu().waitFor({ timeout: 5000 })
    await page.mouse.click(700, 600)
    await expect.poll(() => menu().count()).toBe(0)
    expect(list()).toHaveLength(2)
  })

  it('움직임 줄이기: the same list, still, and no flight', async () => {
    // The star of the one taken out just before is still on its way.
    await expect.poll(() => page.locator('.popfly').count(), { timeout: 5000 }).toBe(0)
    await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'))
    await pop().click()
    await menu().waitFor({ timeout: 5000 })
    expect(await menu().evaluate((el) => [el, ...el.querySelectorAll('*')].flatMap((e) => e.getAnimations()).length)).toBe(0)
    await expect.poll(focused).toBe('pay try')
    await page.keyboard.press('Enter')
    await expect.poll(list, { timeout: 10000 }).toEqual(['coupon try'])
    // git is done before the app would let the star go: look for a while, not once.
    for (let i = 0; i < 15; i++) {
      expect(await page.locator('.popfly').count()).toBe(0)
      await page.waitForTimeout(80)
    }
  })

  it('움직임 줄이기: dropping the last one closes the list, no dust', async () => {
    await pop().click()
    await expect.poll(focused).toBe('coupon try')
    await page.keyboard.press('Backspace')
    await ask().getByRole('button', { name: '버리기 (Drop)' }).click()
    await expect.poll(list, { timeout: 10000 }).toEqual([])
    await expect.poll(() => menu().count()).toBe(0)
    expect(await page.locator('.dust').count()).toBe(0)
  })
})
