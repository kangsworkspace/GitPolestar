import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { launch, MAIN } from './helpers/electron'

// 패치노트 through the built app (needs `npm run build:js`): the version in the status bar and the app menu open it,
// and it comes by itself once after an update — not on a first run, not twice.
// TAIL_SHOTS=<dir> keeps pictures.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'
const VERSION = (JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }).version

describe.skipIf(!run)('Electron flow — 패치노트', () => {
  let tmp = ''
  let app: ElectronApplication | undefined
  let page: Page
  const sheet = () => page.getByRole('dialog', { name: '패치노트' })
  const saved = (p: string) => (JSON.parse(readFileSync(join(tmp, p, 'settings.json'), 'utf8')) as { notesSeen?: string }).notesSeen
  const start = async (profile: string, settings?: object, env: Record<string, string> = {}) => {
    mkdirSync(join(tmp, profile), { recursive: true })
    if (settings) writeFileSync(join(tmp, profile, 'settings.json'), JSON.stringify(settings))
    ;({ app, page } = await launch(join(tmp, profile), env))
    await page.locator('.sbv', { hasText: VERSION }).waitFor()
  }
  /** Long enough for it to have come, had it been going to. */
  const quiet = async () => {
    await page.waitForTimeout(700)
    expect(await sheet().count()).toBe(0)
  }

  beforeAll(() => void (tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-notes-'))))
  afterEach(async () => {
    await app?.close()
    app = undefined
  })
  afterAll(() => rmSync(tmp, { recursive: true, force: true }))

  it('a first run: nothing by itself; the version opens it, Esc · × · outside close it', { timeout: 60000 }, async () => {
    await start('first')
    await quiet()
    expect(saved('first')).toBe(VERSION)
    const version = page.getByRole('button', { name: '버전' })
    await version.click()
    await sheet().waitFor()
    const list = sheet().locator('.ntv')
    expect(await list.first().locator('h3').innerText()).toContain(VERSION)
    expect(await list.count()).toBeGreaterThan(5)
    // Only this version is the polestar.
    expect(await sheet().locator('.ntv[data-now]').count()).toBe(1)
    expect(await list.first().getAttribute('data-now')).not.toBeNull()
    // One version follows the other: no hole between the last words and the next star.
    const gaps = await sheet().locator('.ntv').evaluateAll((l) => l.slice(1).map((e, i) => e.getBoundingClientRect().top - l[i].querySelector('.ntq')!.getBoundingClientRect().bottom))
    expect(gaps.filter((g) => g < 8 || g > 60)).toEqual([])
    // The keys scroll it at once.
    await page.keyboard.press('End')
    await expect.poll(() => sheet().locator('.ntb').evaluate((e) => e.scrollTop)).toBeGreaterThan(50)
    await page.keyboard.press('Escape')
    await sheet().waitFor({ state: 'detached' })
    await version.click()
    await sheet().getByRole('button', { name: '패치노트 닫기' }).click()
    await sheet().waitFor({ state: 'detached' })
    await version.click()
    await sheet().waitFor()
    await page.mouse.click(5, 300)
    await sheet().waitFor({ state: 'detached' })
  })

  it('after an update: once by itself, then not again; the menu opens it', { timeout: 60000 }, async () => {
    await start('updated', { welcome: 'done', notesSeen: '0.1.9' })
    await sheet().waitFor()
    if (process.env.TAIL_SHOTS) {
      await page.waitForTimeout(1200)
      await page.screenshot({ path: join(process.env.TAIL_SHOTS, 'notes-updated.png') })
    }
    await expect.poll(() => saved('updated')).toBe(VERSION)
    await app!.close()
    await start('updated')
    await quiet()
    await app!.evaluate(({ Menu }) => {
      const all = Menu.getApplicationMenu()!.items.flatMap((i) => i.submenu?.items ?? [])
      all.find((i) => i.label === '패치노트')!.click()
    })
    await sheet().waitFor()
  })

  it('used before there were notes: that is an update too. In English, in English', { timeout: 60000 }, async () => {
    await start('old', { welcome: 'skipped', lang: 'en' })
    const en = page.getByRole('dialog', { name: 'Patch notes' })
    await en.waitFor()
    expect(await en.innerText()).not.toMatch(/[ㄱ-ㆎ가-힣]/)
  })

  it('「움직임 줄이기」: still, and all there. A narrow window: nothing runs out of it', { timeout: 60000 }, async () => {
    await start('still', { welcome: 'done', notesSeen: '0.1.9', motion: 'reduce', window: { width: 760, height: 480 } })
    await sheet().waitFor()
    expect(await sheet().evaluate((e) => e.getAnimations({ subtree: true }).length)).toBe(0)
    expect(await sheet().locator('.ntb').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
    const box = (await sheet().boundingBox())!
    const view = await page.evaluate(() => [innerWidth, innerHeight])
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= view[0] && box.y + box.height <= view[1]).toBe(true)
  })
})
