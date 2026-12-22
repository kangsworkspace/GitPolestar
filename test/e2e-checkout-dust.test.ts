import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, pickMenu } from './helpers/electron'

// Through the built app (needs `npm run build:js`): double click anywhere on a commit row checks it out ·
// Discard shows what it will do on hover, asks, and only then the row turns to star dust.
// TAIL_SHOTS=<dir> also keeps screenshots, TAIL_THEME=<id> the theme.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 줄 두 번 누르기 · Discard 별가루', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page
  const branch = () => git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')
  const row = (text: string) => page.getByRole('option').filter({ hasText: text })
  const message = (text: string) => row(text).locator('.mt')
  const file = (name: string) => page.locator('.cpanel li', { hasText: name })
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-dust-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const add = (f: string, text: string, msg: string) => {
      writeFileSync(join(repo, f), text)
      git(repo, 'add', '.')
      git(repo, 'commit', '-q', '-m', msg)
    }
    add('cart.ts', 'export const a = 1\n', 'chore: 시작')
    add('pay.ts', 'export const p = 1\n', 'feat: 결제')
    git(repo, 'switch', '-q', '-c', 'feature/mail')
    add('mail.ts', 'export const m = 1\n', 'feat: 메일')
    git(repo, 'switch', '-q', 'main')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(
      join(profile, 'settings.json'),
      JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, motion: 'on', ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) })
    )
    ;({ app, page } = await launch(profile))
    await message('feat: 메일').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('one click only selects; two on the message check the branch out', async () => {
    await message('feat: 메일').click()
    await page.waitForTimeout(700)
    expect(branch()).toBe('main')
    await message('feat: 메일').dblclick()
    await expect.poll(branch, { timeout: 10000 }).toBe('feature/mail')
    await expect.poll(() => row('feat: 메일').locator('.chip.head').count(), { timeout: 10000 }).toBe(1)
  })

  it('a commit without a branch asks: 「이 커밋으로 전환」 from the menu', async () => {
    await pickMenu(app, '이 커밋으로 전환', () => message('chore: 시작').dblclick())
    await expect.poll(branch, { timeout: 10000 }).toBe('HEAD')
    await expect.poll(() => row('chore: 시작').locator('.chip.head').count(), { timeout: 10000 }).toBe(1)
    await message('feat: 결제').dblclick()
    await expect.poll(branch, { timeout: 10000 }).toBe('main')
  })

  it('Discard: hover fades the row with a little dust; leaving puts it back', async () => {
    writeFileSync(join(repo, 'cart.ts'), 'export const a = 2\n')
    writeFileSync(join(repo, 'pay.ts'), 'export const p = 2\n')
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await page.getByText('작업 중').first().click()
    const li = file('cart.ts')
    await li.hover()
    const look = () => li.evaluate((e) => [Number(getComputedStyle(e.querySelector('.pth')!).opacity), getComputedStyle(e.querySelector('.specks')!).visibility])
    expect(await look()).toEqual([1, 'hidden'])
    await li.getByRole('button', { name: 'cart.ts 버리기 (Discard)' }).hover()
    await expect.poll(async () => (await look())[0]).toBeLessThan(0.6)
    expect((await look())[1]).toBe('visible')
    await shot('discard-hover')
    await li.getByRole('button', { name: 'cart.ts 담기 (Stage)' }).hover()
    await expect.poll(look).toEqual([1, 'hidden'])
  })

  it('it asks first — cancelled, nothing flies and the file is as it was', async () => {
    await file('cart.ts').hover()
    await file('cart.ts').getByRole('button', { name: 'cart.ts 버리기 (Discard)' }).click()
    const ask = page.getByRole('alertdialog', { name: '확인' })
    await ask.waitFor({ timeout: 5000 })
    // Which file it is about stays visible while it asks.
    await page.mouse.move(5, 5)
    await expect.poll(() => file('cart.ts').evaluate((e) => Number(getComputedStyle(e.querySelector('.pth')!).opacity))).toBeLessThan(0.6)
    await ask.getByRole('button', { name: '취소' }).click()
    await ask.waitFor({ state: 'detached' })
    expect(await page.locator('.dust').count()).toBe(0)
    expect(readFileSync(join(repo, 'cart.ts'), 'utf8')).toContain('a = 2')
  })

  const discard = async (name: string) => {
    await file(name).hover()
    const at = { ...(await file(name).boundingBox())!, name: (await file(name).locator('.pth b').boundingBox())!.x }
    await file(name).getByRole('button', { name: `${name} 버리기 (Discard)` }).click()
    await page.getByRole('alertdialog', { name: '확인' }).locator('button.danger').click()
    return at
  }

  it('confirmed: the row turns to dust where it was, then it is gone', async () => {
    const at = await discard('cart.ts')
    const dust = page.locator('.dust')
    await dust.waitFor({ timeout: 5000 })
    const box = (await dust.boundingBox())!
    expect(Math.abs(box.x - at.x)).toBeLessThan(2)
    // The words stay where they were (it trembles by 2 at most).
    expect(Math.abs((await dust.locator('.pth b').boundingBox())!.x - at.name)).toBeLessThan(4)
    // It trembles first and is wiped after; stars leave behind the wipe.
    expect(await dust.locator('.was').evaluate((e) => getComputedStyle(e).animationName)).toBe('dust-shake, dust-was')
    expect(await dust.locator('.sp').count()).toBe(30)
    await page.waitForTimeout(250)
    await shot('discard-dust')
    await expect.poll(() => readFileSync(join(repo, 'cart.ts'), 'utf8')).toContain('a = 1')
    await dust.waitFor({ state: 'detached', timeout: 3000 })
  })

  it('the last file too — although the whole panel goes away with it', async () => {
    await discard('pay.ts')
    await page.locator('.dust').waitFor({ timeout: 5000 })
    await expect.poll(() => page.locator('.wstrip').count(), { timeout: 10000 }).toBe(0)
    expect(git(repo, 'status', '--porcelain')).toBe('')
  })

  it('「줄이기」: no dust', async () => {
    writeFileSync(join(repo, 'cart.ts'), 'export const a = 3\n')
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await page.getByRole('button', { name: /바뀐 파일 1개/ }).click()
    await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'))
    await discard('cart.ts')
    await expect.poll(() => git(repo, 'status', '--porcelain'), { timeout: 10000 }).toBe('')
    expect(await page.locator('.dust').count()).toBe(0)
  })
})
