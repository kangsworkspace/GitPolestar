import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// The files change while the window is only looked at (needs `npm run build:js`): the list and the open
// diff follow without a click, nothing lands in the command line, and a hidden window does not look.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 뒤에 있어도 바뀐 파일을 따라간다', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page
  const put = (f: string, text: string) => writeFileSync(join(repo, f), text)
  const strip = () => page.locator('.wstrip')
  const line = () => page.locator('.cmdl').allTextContents()
  /** The window as it is when covered (hidden) or beside another app (visible). */
  const seen = (v: 'visible' | 'hidden') =>
    page.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
      document.dispatchEvent(new Event('visibilitychange'))
    }, v)

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-follow-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    put('cart.ts', 'one\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: start')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0 }))
    ;({ app, page } = await launch(profile))
    await page.getByText('chore: start').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('a file edited elsewhere shows up; then a second one; then none', async () => {
    const before = await line()
    expect(before).toHaveLength(1)
    put('cart.ts', 'two\n')
    await expect.poll(() => strip().textContent().catch(() => ''), { timeout: 10000 }).toContain('바뀐 파일 1개')
    put('pay.ts', 'new\n')
    await expect.poll(() => strip().textContent().catch(() => ''), { timeout: 10000 }).toContain('바뀐 파일 2개')
    expect(await line()).toEqual(before)
    rmSync(join(repo, 'pay.ts'))
    put('cart.ts', 'one\n')
    await expect.poll(() => strip().count(), { timeout: 10000 }).toBe(0)
  })

  it('the open diff follows the file; unchanged, picked lines stay picked', async () => {
    put('cart.ts', 'three\n')
    await strip().click({ timeout: 10000 })
    await page.locator('.cpanel li', { hasText: 'cart.ts' }).click()
    const diff = page.locator('.detail .dft')
    await expect.poll(() => diff.textContent().catch(() => ''), { timeout: 10000 }).toContain('three')
    put('cart.ts', 'four\n')
    await expect.poll(() => diff.textContent().catch(() => ''), { timeout: 10000 }).toContain('four')
    await diff.locator('.dl', { hasText: 'four' }).click()
    await expect.poll(() => diff.locator('.pick').count()).toBeGreaterThan(0)
    await diff.evaluate((el) => ((el.firstElementChild as HTMLElement).dataset.same = '1'))
    await page.waitForTimeout(4000)
    expect(await diff.locator('.pick').count()).toBeGreaterThan(0)
    expect(await diff.locator('[data-same]').count()).toBe(1)
  })

  it('a line written above the picked one: the pick stays on its own line, and only that one is thrown away', async () => {
    const diff = page.locator('.detail .dft')
    const picked = () => diff.locator('.pick .tx').allTextContents()
    put('cart.ts', 'one\ndebug\n')
    await expect.poll(() => diff.textContent().catch(() => ''), { timeout: 10000 }).toContain('debug')
    await page.waitForTimeout(300)
    await diff.locator('.dl', { hasText: 'debug' }).click()
    await expect.poll(picked).toEqual(['debug'])
    put('cart.ts', 'one\nIMPORTANT\ndebug\n')
    await expect.poll(() => diff.textContent(), { timeout: 10000 }).toContain('IMPORTANT')
    expect(await picked()).toEqual(['debug'])
    await page.getByRole('button', { name: /줄 버리기/ }).click()
    await page.getByRole('alertdialog').locator('button.danger').click()
    await expect.poll(() => readFileSync(join(repo, 'cart.ts'), 'utf8'), { timeout: 10000 }).toBe('one\nIMPORTANT\n')
  })

  it('hidden: it waits; seen again: at once', async () => {
    await seen('hidden')
    // One look may already be on its way.
    await page.waitForTimeout(500)
    put('late.ts', 'x\n')
    await page.waitForTimeout(4500)
    expect(await strip().textContent()).toContain('바뀐 파일 1개')
    await seen('visible')
    await expect.poll(() => strip().textContent(), { timeout: 2500 }).toContain('바뀐 파일 2개')
  })
})
