import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Locator, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// The commit part of the right panel says what it is (커밋 · 요약 · 본문), and the small x · + ·
// buttons are round, with their drawing in the middle. Needs `npm run build:js`.
// TAIL_SHOTS=<dir> also keeps screenshots.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 커밋 칸 제목 · x · + 버튼', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication | undefined
  let page: Page
  const panel = () => page.getByRole('complementary', { name: '커밋 패널' })
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }
  /** Round, and the icon's centre is the button's centre. */
  const expectRound = async (b: Locator) => {
    const m = await b.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const i = el.querySelector('svg')!.getBoundingClientRect()
      return {
        w: r.width,
        h: r.height,
        radius: getComputedStyle(el).borderTopLeftRadius,
        dx: Math.abs(r.x + r.width / 2 - (i.x + i.width / 2)),
        dy: Math.abs(r.y + r.height / 2 - (i.y + i.height / 2))
      }
    })
    expect(m.w).toBeCloseTo(m.h, 1)
    expect(m.w).toBeGreaterThanOrEqual(18)
    expect(m.radius).toBe('50%')
    expect(m.dx).toBeLessThan(0.6)
    expect(m.dy).toBeLessThan(0.6)
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-cpanel-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    writeFileSync(join(repo, 'cart.ts'), 'export const a = 1\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: 시작')
    writeFileSync(join(repo, 'cart.ts'), 'export const a = 2\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0 }))
    ;({ app, page } = await launch(profile))
    await page.getByText('작업 중').first().click({ timeout: 20000 })
    await panel().waitFor({ timeout: 10000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('has a 「커밋」 title and small 「요약」 · 「본문」 titles, with nothing staged yet', async () => {
    await shot('panel')
    await panel().getByText('커밋', { exact: true }).waitFor({ timeout: 3000 })
    const sum = panel().locator('label', { hasText: /^요약$/ })
    const body = panel().locator('label', { hasText: /^본문$/ })
    expect([await sum.count(), await body.count()]).toEqual([1, 1])
    // A title belongs to its box: clicking it puts the cursor there.
    await sum.click()
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('INPUT')
    await body.click()
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA')
  })

  it('does not say it twice: the boxes have no placeholder', async () => {
    expect(await panel().getByRole('textbox').evaluateAll((els) => els.map((e) => e.getAttribute('placeholder')))).toEqual([null, null])
  })

  it('round buttons: file row · tab × · new tab +', async () => {
    const row = panel().locator('li', { hasText: 'cart.ts' })
    await row.hover()
    await expectRound(row.getByRole('button', { name: 'cart.ts 담기 (Stage)' }))
    await expectRound(row.getByRole('button', { name: 'cart.ts 버리기 (Discard)' }))
    await row.getByRole('button', { name: 'cart.ts 담기 (Stage)' }).hover()
    await shot('row')
    const tabs = page.getByRole('tablist', { name: '탭' })
    await tabs.getByRole('tab').first().hover()
    await expectRound(tabs.getByRole('button', { name: /shop-web/ }).last())
    await shot('tab')
    await expectRound(page.getByRole('button', { name: '새 탭', exact: true }).last())
  })

  it('round close button on a sheet', async () => {
    await page.getByRole('button', { name: '설정', exact: true }).click()
    const x = page.getByRole('button', { name: '설정 닫기' })
    await x.waitFor({ timeout: 5000 })
    await expectRound(x)
    await shot('settings')
    await x.click()
  })
})
