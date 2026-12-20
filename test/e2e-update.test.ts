import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import type { UpdateEvent } from '../src/shared/update'
import { git, launch, MAIN } from './helpers/electron'

// 자동 업데이트 in the window (needs `npm run build:js`). The server is a stand-in (TAIL_FAKE_UPDATE): no network.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'
type Fake = { __tailUpdate?: { checks: number; auto: boolean; downloads: number; restarts: number; tell(e: UpdateEvent): void } }

describe.skipIf(!run)('Electron flow — 자동 업데이트', () => {
  let tmp = ''
  let app: ElectronApplication | undefined
  let page: Page

  const open = async (env: Record<string, string>, more: Record<string, unknown> = { autoUpdate: false }): Promise<void> => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-update-'))
    const repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'feat: step 1')
    mkdirSync(join(tmp, 'profile'))
    writeFileSync(join(tmp, 'profile/settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, recent: [repo], autoFetchMinutes: 0, ...more }))
    ;({ app, page } = await launch(join(tmp, 'profile'), env))
    await page.getByText('feat: step 1').first().waitFor({ timeout: 20000 })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', { type: 'settings' }))
    await page.getByRole('dialog').getByRole('button', { name: '일반' }).click()
  }
  const tell = (e: UpdateEvent) => app!.evaluate((_a, x) => (globalThis as Fake).__tailUpdate!.tell(x), e)
  const fake = (k: 'auto') => app!.evaluate((_a, x) => (globalThis as Fake).__tailUpdate?.[x], k)
  const count = (k: 'checks' | 'downloads' | 'restarts') => app!.evaluate((_a, x) => (globalThis as Fake).__tailUpdate?.[x] ?? 0, k)
  const saved = () => JSON.parse(readFileSync(join(tmp, 'profile/settings.json'), 'utf8')).autoUpdate

  afterEach(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  }, 30000)

  it('지금 확인 → 최신 · 실패 → 「새 버전 · 업데이트」 → 진행 막대 · 취소 · 실패 → 「재시작해서 업데이트」', async () => {
    await open({ TAIL_FAKE_UPDATE: '1' })
    const sheet = page.getByRole('dialog')
    const top = page.getByRole('banner')
    const restart = top.getByRole('button', { name: '재시작해서 업데이트' })
    const get = top.getByRole('button', { name: '새 버전 9.9.9 · 업데이트' })
    const bar = top.getByRole('progressbar', { name: '받는 중 · 9.9.9' })
    const ask = () => sheet.getByRole('button', { name: '지금 확인' }).click()
    const settings = async (): Promise<void> => {
      await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', { type: 'settings' }))
      await sheet.getByRole('button', { name: '일반' }).click()
    }
    expect(await top.locator('.upd, .updp').count()).toBe(0)

    await ask()
    await expect.poll(() => count('checks')).toBe(1)
    // 자동 업데이트 is off unless it was turned on: the look is told not to download.
    expect(await fake('auto')).toBe(false)
    expect(await sheet.getByRole('button', { name: '확인 중' }).isDisabled()).toBe(true)
    await tell({ type: 'none' })
    await sheet.getByText('최신 버전').waitFor()
    await ask()
    await expect.poll(() => count('checks')).toBe(2)
    await tell({ type: 'failed' })
    await sheet.getByText('확인 실패').waitFor()
    // A failure is a line in 설정 only.
    expect(await top.locator('.upd, .updp').count()).toBe(0)

    // Found: the button, here and at the top of the window. Nothing is downloaded.
    await ask()
    await tell({ type: 'available', version: '9.9.9', download: false })
    await sheet.getByRole('button', { name: '새 버전 9.9.9 · 업데이트' }).waitFor()
    await page.keyboard.press('Escape')
    await get.waitFor()
    expect(await count('downloads')).toBe(0)

    // Pressed: the bar where the button was, and × stops it.
    await get.click()
    await expect.poll(() => count('downloads')).toBe(1)
    await bar.waitFor()
    expect(await get.count()).toBe(0)
    expect(await bar.getAttribute('aria-valuenow')).toBe('0')
    await tell({ type: 'progress', percent: 50, transferred: 56_000_000, total: 112_000_000 })
    await top.getByText('50% · 56 / 112 MB').waitFor()
    expect(await bar.getAttribute('aria-valuenow')).toBe('50')
    const [track, fill] = await bar.evaluate((el) => [el.getBoundingClientRect().width, el.firstElementChild!.getBoundingClientRect().width])
    expect(Math.abs(fill / track - 0.5)).toBeLessThan(0.02)
    await top.getByRole('button', { name: '받기 취소' }).click()
    await get.waitFor()
    expect(await bar.count()).toBe(0)

    // A download that fails: the button again, the word only in 설정.
    await get.click()
    await bar.waitFor()
    await tell({ type: 'failed' })
    await get.waitFor()
    expect(await page.getByText('받기 실패').count()).toBe(0)
    await settings()
    await sheet.getByText('받기 실패').waitFor()

    // The same bar in 설정; ready only once macOS accepted it.
    await sheet.getByRole('button', { name: '새 버전 9.9.9 · 업데이트' }).click()
    await sheet.getByRole('progressbar').waitFor()
    expect(await sheet.getByText('받기 실패').count()).toBe(0)
    expect(await restart.count()).toBe(0)
    await tell({ type: 'staged' })
    await restart.waitFor()
    await sheet.getByRole('button', { name: '재시작해서 업데이트' }).waitFor()
    expect(await count('downloads')).toBe(3)

    await page.keyboard.press('Escape')
    expect(await count('restarts')).toBe(0)
    await restart.click()
    await expect.poll(() => count('restarts')).toBe(1)
  }, 60000)

  it('자동 업데이트: off until turned on; on = found is downloaded without a press, off again stops it', async () => {
    await open({ TAIL_FAKE_UPDATE: '1' }, {})
    const sheet = page.getByRole('dialog')
    const top = page.getByRole('banner')
    const auto = sheet.getByRole('checkbox', { name: '자동 업데이트' })
    // No value saved (someone coming from 0.1.7): off.
    expect(await auto.isChecked()).toBe(false)
    await auto.check()
    await expect.poll(saved).toBe(true)
    // Turning it on looks at once, and that look may download.
    await expect.poll(() => count('checks')).toBe(1)
    expect(await fake('auto')).toBe(true)
    await tell({ type: 'available', version: '9.9.9', download: true })
    await top.getByRole('progressbar').waitFor()
    await sheet.getByRole('progressbar').waitFor()
    expect(await count('downloads')).toBe(0)
    await auto.uncheck()
    await expect.poll(saved).toBe(false)
    await top.getByRole('button', { name: '새 버전 9.9.9 · 업데이트' }).waitFor()
  }, 60000)

  it('a development run shows nothing about updates', async () => {
    await open({})
    await page.getByRole('radiogroup', { name: '언어' }).waitFor()
    expect(await page.evaluate(() => window.tail.update())).toEqual({ phase: 'off' })
    expect(await page.getByText('자동 업데이트').count()).toBe(0)
    expect(await page.getByText('지금 확인').count()).toBe(0)
  }, 60000)
})
