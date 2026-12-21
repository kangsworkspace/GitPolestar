import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// M4c through the built app (needs `npm run build:js`), in a throwaway repo:
//   feature/refund and main changed the same line → the 「부딪힐 것 같아요」 band shows before
//   anything is merged · 파일 보기 lists the file and its lines · the repository is untouched ·
//   닫기 hides it · 설정 › 움직임 「줄이기」 sets html[data-motion="reduce"] and is saved.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 충돌 미리 알림 · 움직임 (Playwright)', () => {
  let tmp = ''
  let repo = ''
  let profile = ''
  let app: ElectronApplication
  let page: Page

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-pd-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const add = (file: string, text: string, msg: string) => {
      writeFileSync(join(repo, file), text)
      git(repo, 'add', '--', file)
      git(repo, 'commit', '-q', '-m', msg)
    }
    add('pay.ts', 'export const pay = 1\nexport const fee = 0\n', 'chore: 시작')
    git(repo, 'switch', '-q', '-c', 'feature/refund')
    add('pay.ts', 'export const pay = 2\nexport const fee = 0\n', 'feat: 환불')
    git(repo, 'switch', '-q', 'main')
    add('pay.ts', 'export const pay = 3\nexport const fee = 0\n', 'fix: 결제')
    git(repo, 'switch', '-q', 'feature/refund')

    profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo }))
    ;({ app, page } = await launch(profile))
    await page.getByText('feat: 환불').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('shows the band before anything is merged, and leaves the repository as it was', async () => {
    const objects = git(repo, 'count-objects', '-v')
    const band = page.locator('.pdband')
    await band.waitFor({ timeout: 15000 })
    expect(await band.textContent()).toContain('충돌 예상 · feature/refund ↔ main · 파일 1개')
    // The label of main carries the two leaning stars.
    await expect.poll(() => page.locator('.chip .clashmark').count(), { timeout: 5000 }).toBeGreaterThan(0)
    await band.getByRole('button', { name: '파일 보기' }).click()
    const list = band.getByRole('list', { name: '충돌 예상 파일' })
    expect(await list.textContent()).toContain('pay.ts')
    expect(await list.textContent()).toContain('줄 1')
    expect(git(repo, 'count-objects', '-v')).toBe(objects)
    expect(git(repo, 'status', '--porcelain')).toBe('')
    expect(existsSync(join(repo, '.git', 'MERGE_HEAD'))).toBe(false)
  })

  it('「닫기」 hides it while the two stay the same', async () => {
    await page.locator('.pdband').getByRole('button', { name: '닫기' }).click()
    await expect.poll(() => page.locator('.pdband').count(), { timeout: 5000 }).toBe(0)
  })

  it('설정 › 움직임 「줄이기」: nothing moves, and it is saved', async () => {
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toMatch(/^(on|reduce)$/)
    // ⌘, is a native menu accelerator: send what the menu sends.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', { type: 'settings' }))
    const sheet = page.getByRole('dialog', { name: '설정' })
    await sheet.waitFor({ timeout: 5000 })
    await sheet.getByRole('button', { name: '애니메이션' }).click()
    await sheet.getByRole('radio', { name: '줄임' }).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.motion), { timeout: 3000 }).toBe('reduce')
    // 18 motions to look at.
    expect(await sheet.locator('.mvc').count()).toBe(20)
    await expect.poll(() => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).motion, { timeout: 3000 }).toBe('reduce')
    await sheet.getByRole('radio', { name: '켜기' }).click()
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.motion), { timeout: 3000 }).toBe('on')
  })
})
