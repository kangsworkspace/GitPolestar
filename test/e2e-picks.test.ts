import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, menuLabels, pickMenu } from './helpers/electron'

// 바뀐 파일, several at once (needs `npm run build:js`): right click on picked rows stages · unstages ·
// discards them all, one question for the lot; Space does it from the keyboard and the focus moves on.
// TAIL_SHOTS=<dir> also keeps screenshots, TAIL_THEME=<id> the theme.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 고른 파일 한꺼번에', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page
  const put = (f: string, text: string) => writeFileSync(join(repo, f), text)
  const status = () => git(repo, 'status', '--porcelain').split('\n').map((l) => l.trim()).filter(Boolean)
  const row = (kind: 'u' | 's', f: string) => page.locator(`.cpanel li[data-file="${kind}:${f}"]`)
  const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.file ?? null)
  const picks = () => page.locator('.cpanel li.pick').count()
  const shot = async (name: string) => {
    if (!process.env.TAIL_SHOTS) return
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-picks-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    for (const f of ['cart.ts', 'mail.ts', 'pay.ts']) put(f, `${f} 1\n`)
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: start')
    for (const f of ['cart.ts', 'mail.ts', 'pay.ts']) put(f, `${f} 2\n`)
    // Another working folder of the same project: the same names, changed too.
    git(tmp, 'clone', '-q', repo, 'shop-two')
    for (const f of ['cart.ts', 'mail.ts', 'pay.ts']) writeFileSync(join(tmp, 'shop-two', f), 'two\n')
    put('zmemo.ts', 'memo\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo, join(tmp, 'shop-two')], activeTab: repo, autoFetchMinutes: 0, ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) }))
    ;({ app, page } = await launch(profile))
    await page.locator('.wstrip').click({ timeout: 20000 })
    await row('u', 'cart.ts').waitFor({ timeout: 10000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('stage: the menu counts them, and all of them go', async () => {
    await row('u', 'cart.ts').click({ modifiers: ['Meta'] })
    await row('u', 'pay.ts').click({ modifiers: ['Meta'] })
    expect(await picks()).toBe(2)
    const m = await menuLabels(app, () => row('u', 'pay.ts').click({ button: 'right' }))
    expect(m.lines).toEqual(['담기 (Stage) · 파일 2개', '버리기 (Discard) · 파일 2개…', '임시 보관 (Stash) · 파일 2개'])
    await pickMenu(app, '담기 (Stage) · 파일 2개', () => row('u', 'pay.ts').click({ button: 'right' }))
    await expect.poll(status, { timeout: 10000 }).toEqual(['M  cart.ts', 'M mail.ts', 'M  pay.ts', '?? zmemo.ts'])
    await row('s', 'pay.ts').waitFor({ timeout: 10000 })
    expect(await picks()).toBe(0)
  })

  it('unstage: the other way', async () => {
    await row('s', 'cart.ts').click({ modifiers: ['Meta'] })
    await row('s', 'pay.ts').click({ modifiers: ['Shift'] })
    await pickMenu(app, '빼기 (Unstage) · 파일 2개', () => row('s', 'cart.ts').click({ button: 'right' }))
    await expect.poll(status, { timeout: 10000 }).toEqual(['M cart.ts', 'M mail.ts', 'M pay.ts', '?? zmemo.ts'])
  })

  it('Space stages the row in focus and goes on to the next; again and again', async () => {
    await row('u', 'cart.ts').waitFor({ timeout: 10000 })
    await row('u', 'cart.ts').focus()
    await page.keyboard.press('Space')
    await row('s', 'cart.ts').waitFor({ timeout: 10000 })
    await expect.poll(focused, { timeout: 5000 }).toBe('u:mail.ts')
    await page.keyboard.press('Space')
    await row('s', 'mail.ts').waitFor({ timeout: 10000 })
    await expect.poll(focused, { timeout: 5000 }).toBe('u:pay.ts')
    expect(status()).toEqual(['M  cart.ts', 'M  mail.ts', 'M pay.ts', '?? zmemo.ts'])
    // The diff did not open: Space is not Enter.
    expect(await page.locator('.cpanel .dft').count()).toBe(0)
  })

  it('Space on a picked row takes all the picked ones', async () => {
    await row('s', 'cart.ts').click({ modifiers: ['Meta'] })
    await row('s', 'mail.ts').click({ modifiers: ['Meta'] })
    await page.keyboard.press('Space')
    await expect.poll(status, { timeout: 10000 }).toEqual(['M cart.ts', 'M mail.ts', 'M pay.ts', '?? zmemo.ts'])
    await row('u', 'mail.ts').waitFor({ timeout: 10000 })
  })

  it('discard: one question for changed and new files together, 취소 keeps everything', async () => {
    await row('u', 'mail.ts').click({ modifiers: ['Meta'] })
    await row('u', 'zmemo.ts').click({ modifiers: ['Shift'] })
    expect(await picks()).toBe(3)
    const menu = '버리기 (Discard) · 파일 3개…'
    await pickMenu(app, menu, () => row('u', 'pay.ts').click({ button: 'right' }))
    const ask = page.getByRole('alertdialog')
    await ask.waitFor({ timeout: 5000 })
    expect(await ask.locator('.tx').textContent()).toBe('버리기 · 파일 3개 — 파일 2개 · 되돌릴 수 없음 · 새 파일 1개 · 휴지통으로 안 감')
    expect(await ask.locator('.cmdp').textContent()).toContain('git clean -f -q -- zmemo.ts')
    // Every row it is about shows it, not only the first command's.
    expect(await page.locator('.cpanel li.going').count()).toBe(3)
    await shot('discard-three')
    await ask.getByRole('button', { name: '취소' }).click()
    expect(status()).toHaveLength(4)
    await pickMenu(app, menu, () => row('u', 'pay.ts').click({ button: 'right' }))
    await page.evaluate(() => (document.documentElement.dataset.motion = 'on'))
    await ask.getByRole('button', { name: '버리기 · 파일 3개' }).click()
    // Two git commands, one farewell: the rows of the first are still flying when the second's join them.
    await expect.poll(() => page.locator('.dust').count(), { timeout: 5000, interval: 40 }).toBe(3)
    await expect.poll(status, { timeout: 10000 }).toEqual(['M cart.ts'])
    expect(existsSync(join(repo, 'zmemo.ts'))).toBe(false)
    await expect.poll(() => ask.count()).toBe(0)
  })

  it('RM: a file renamed, staged and edited again does not stop the others', async () => {
    git(repo, 'mv', 'mail.ts', 'post.ts')
    put('post.ts', 'mail.ts 1\nmore\n')
    await row('u', 'post.ts').waitFor({ timeout: 10000 })
    await row('u', 'post.ts').click({ modifiers: ['Meta'] })
    await row('u', 'cart.ts').click({ modifiers: ['Meta'] })
    await page.keyboard.press('Space')
    await expect.poll(() => git(repo, 'diff', '--name-only'), { timeout: 10000 }).toBe('')
    expect(await page.locator('.strip.err').count()).toBe(0)
  })

  it('what is picked in one tab is not picked in the next one', async () => {
    const tab = (n: string) => page.locator('.rtabs').getByText(n, { exact: true })
    await tab('shop-two').click()
    await page.locator('.wstrip').click({ timeout: 10000 })
    await row('u', 'cart.ts').waitFor({ timeout: 10000 })
    await tab('shop-web').click()
    put('cart.ts', 'again\n')
    put('pay.ts', 'again\n')
    await row('u', 'pay.ts').waitFor({ timeout: 10000 })
    await row('u', 'cart.ts').click({ modifiers: ['Meta'] })
    await row('u', 'pay.ts').click({ modifiers: ['Meta'] })
    await expect.poll(picks).toBe(2)
    await tab('shop-two').click()
    await row('u', 'mail.ts').waitFor({ timeout: 10000 })
    expect(await picks()).toBe(0)
  })
})
