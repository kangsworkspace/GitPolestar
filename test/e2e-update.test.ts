import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import type { UpdateEvent } from '../src/shared/update'
import { git, launch, MAIN } from './helpers/electron'

// 자동 업데이트 in the window (needs `npm run build:js`). The server is a stand-in (TAIL_FAKE_UPDATE): no network.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'
type Fake = { __tailUpdate?: { checks: number; restarts: number; tell(e: UpdateEvent): void } }

describe.skipIf(!run)('Electron flow — 자동 업데이트', () => {
  let tmp = ''
  let app: ElectronApplication | undefined
  let page: Page

  const open = async (env: Record<string, string>): Promise<void> => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-update-'))
    const repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'feat: step 1')
    mkdirSync(join(tmp, 'profile'))
    writeFileSync(join(tmp, 'profile/settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, recent: [repo], autoFetchMinutes: 0, autoUpdate: false }))
    ;({ app, page } = await launch(join(tmp, 'profile'), env))
    await page.getByText('feat: step 1').first().waitFor({ timeout: 20000 })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', { type: 'settings' }))
    await page.getByRole('dialog').getByRole('button', { name: '일반' }).click()
  }
  const tell = (e: UpdateEvent) => app!.evaluate((_a, x) => (globalThis as Fake).__tailUpdate!.tell(x), e)
  const count = (k: 'checks' | 'restarts') => app!.evaluate((_a, x) => (globalThis as Fake).__tailUpdate?.[x] ?? 0, k)
  const saved = () => JSON.parse(readFileSync(join(tmp, 'profile/settings.json'), 'utf8')).autoUpdate

  afterEach(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  }, 30000)

  it('지금 확인 → 최신 · 실패 · 받는 중 → 재시작 단추, and the switch is saved', async () => {
    await open({ TAIL_FAKE_UPDATE: '1' })
    const sheet = page.getByRole('dialog')
    const restart = page.getByRole('banner').getByRole('button', { name: '재시작해서 업데이트' })
    const ask = () => sheet.getByRole('button', { name: '지금 확인' }).click()
    expect(await restart.count()).toBe(0)

    await ask()
    await expect.poll(() => count('checks')).toBe(1)
    expect(await sheet.getByRole('button', { name: '확인 중' }).isDisabled()).toBe(true)
    await tell({ type: 'none' })
    await sheet.getByText('최신 버전').waitFor()
    await ask()
    await expect.poll(() => count('checks')).toBe(2)
    await tell({ type: 'failed' })
    await sheet.getByText('확인 실패').waitFor()
    await ask()
    await expect.poll(() => count('checks')).toBe(3)
    await tell({ type: 'available', version: '9.9.9' })
    await sheet.getByText('받는 중 · 9.9.9').waitFor()
    expect(await restart.count()).toBe(0)
    await tell({ type: 'staged' })
    await restart.waitFor()

    const auto = sheet.getByRole('checkbox', { name: '자동 업데이트' })
    expect(await auto.isChecked()).toBe(false)
    await auto.check()
    await expect.poll(saved).toBe(undefined)
    await auto.uncheck()
    await expect.poll(saved).toBe(false)

    await page.keyboard.press('Escape')
    expect(await count('restarts')).toBe(0)
    await restart.click()
    await expect.poll(() => count('restarts')).toBe(1)
  }, 60000)

  it('a development run shows nothing about updates', async () => {
    await open({})
    await page.getByRole('radiogroup', { name: '언어' }).waitFor()
    expect(await page.evaluate(() => window.tail.update())).toEqual({ phase: 'off' })
    expect(await page.getByText('자동 업데이트').count()).toBe(0)
    expect(await page.getByText('지금 확인').count()).toBe(0)
  }, 60000)
})
