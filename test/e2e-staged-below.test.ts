import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// With many changed files, a staged file used to drop below the fold: the whole right panel was one
// scroll. Now the two lists scroll by themselves and the commit part stays at the bottom, so what is
// staged is always in sight. Needs `npm run build:js`. TAIL_SHOTS=<dir> also keeps screenshots.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 담은 파일은 아래 목록으로, 늘 보이는 자리에', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication | undefined
  let page: Page
  const names = ['cart.ts', 'checkout.ts', 'src/api/orders.ts', 'src/api/users.ts', 'src/ui/Button.tsx', 'src/ui/Card.tsx', 'src/ui/List.tsx', 'src/ui/Modal.tsx', 'src/store/cart.ts', 'src/store/user.ts', 'README.md', 'package.json', 'docs/guide.md', 'docs/api.md', 'test/cart.test.ts', 'test/user.test.ts']
  const panel = () => page.getByRole('complementary', { name: '커밋 패널' })
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }
  /** Is it there, and wholly inside the panel's own box — seen without scrolling the panel? */
  const inSight = (sel: string) =>
    panel().evaluate((p, sel) => {
      const el = p.querySelector(sel)
      if (!el) return 'missing'
      const a = p.getBoundingClientRect()
      const b = el.getBoundingClientRect()
      return b.height > 0 && b.top >= a.top - 0.5 && b.bottom <= a.bottom + 0.5 ? 'in sight' : 'out of sight'
    }, sel)
  const head = (g: 'u' | 's') => panel().locator(`[data-group="${g}"] > .dsec`)
  const scrolls = (sel: string) => panel().evaluate((p, sel) => { const el = p.querySelector(sel)!; return el.scrollHeight - el.clientHeight }, sel)
  const panelScroll = () => panel().evaluate((p) => p.scrollHeight - p.clientHeight)

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-staged-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    for (const n of names) {
      mkdirSync(dirname(join(repo, n)), { recursive: true })
      writeFileSync(join(repo, n), 'a\n')
    }
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: 시작')
    for (const n of names) writeFileSync(join(repo, n), 'b\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0 }))
    ;({ app, page } = await launch(profile))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1320, 820))
    await page.getByText('작업 중').first().click({ timeout: 20000 })
    await panel().waitFor({ timeout: 10000 })
    await panel().locator('[data-file="u:cart.ts"]').waitFor({ timeout: 10000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('sixteen files, nothing staged: both headings and the commit part are in sight, the panel itself does not scroll', async () => {
    await shot('1-none')
    expect(await inSight('[data-group="u"] > .dsec')).toBe('in sight')
    expect(await inSight('[data-group="s"] > .dsec')).toBe('in sight')
    expect(await inSight('#commit-summary')).toBe('in sight')
    expect(await panelScroll()).toBeLessThanOrEqual(1)
    // The long list is the one that scrolls.
    expect(await scrolls('[data-group="u"] > .fl')).toBeGreaterThan(20)
    // Where a staged file will land is already there: a heading with 0, and nothing to take out yet.
    expect((await head('s').innerText()).replace(/\s+/g, ' ')).toMatch(/^담김 (\(Staged\) )?0$/)
    expect(await head('s').getByRole('button').count()).toBe(0)
  })

  it('staging a file: it leaves the upper list and is in sight in the lower one', async () => {
    const row = panel().locator('[data-file="u:cart.ts"]')
    await row.scrollIntoViewIfNeeded()
    await row.hover()
    await row.getByRole('button', { name: 'cart.ts 담기 (Stage)' }).click()
    await panel().locator('[data-group="s"] [data-file="s:cart.ts"]').waitFor({ timeout: 10000 })
    // Let the row finish sliding before measuring.
    await page.waitForTimeout(400)
    await shot('2-one-staged')
    expect(await panel().locator('[data-file="u:cart.ts"]').count()).toBe(0)
    expect(await inSight('[data-file="s:cart.ts"]')).toBe('in sight')
    expect((await head('u').innerText()).replace(/\s+/g, ' ')).toContain(' 15')
    expect((await head('s').innerText()).replace(/\s+/g, ' ')).toContain(' 1')
    await panel().getByRole('button', { name: '커밋 · 파일 1개' }).waitFor({ timeout: 5000 })
    expect(await inSight('button.pri')).toBe('in sight')
    expect(await panelScroll()).toBeLessThanOrEqual(1)
  })

  it('scrolling the upper list moves nothing else', async () => {
    const top = () => head('s').evaluate((h) => h.getBoundingClientRect().top)
    const before = await top()
    await panel().locator('[data-group="u"] > .fl').evaluate((ul) => ul.scrollTo(0, ul.scrollHeight))
    expect(await top()).toBe(before)
    expect(await inSight('[data-file="s:cart.ts"]')).toBe('in sight')
    expect(await inSight('[data-file="u:test/user.test.ts"]')).toBe('in sight')
  })

  it('everything staged: the upper heading stays with 0, the lower list scrolls by itself', async () => {
    await panel().getByRole('button', { name: /모두 담기/ }).click()
    await panel().locator('[data-file="s:test/user.test.ts"]').waitFor({ timeout: 10000 })
    await page.waitForTimeout(400)
    await shot('3-all-staged')
    expect(await inSight('[data-group="u"] > .dsec')).toBe('in sight')
    expect((await head('u').innerText()).replace(/\s+/g, ' ')).toMatch(/ 0$/)
    expect(await head('u').getByRole('button').count()).toBe(0)
    expect(await scrolls('[data-group="s"] > .fl')).toBeGreaterThan(20)
    expect(await inSight('button.pri')).toBe('in sight')
    expect(await panelScroll()).toBeLessThanOrEqual(1)
  })

  it('a short window: neither list is squeezed away, and the panel scrolls to the commit part', async () => {
    await panel().getByRole('button', { name: /모두 빼기/ }).click()
    await panel().locator('[data-file="u:test/user.test.ts"]').waitFor({ timeout: 10000 })
    await panel().locator('[data-file="u:cart.ts"]').hover()
    await panel().getByRole('button', { name: 'cart.ts 담기 (Stage)' }).click()
    await panel().locator('[data-file="s:cart.ts"]').waitFor({ timeout: 10000 })
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1320, 520))
    await page.waitForTimeout(300)
    await shot('4-short')
    const rows = await panel().evaluate((p) => {
      const h = (sel: string) => p.querySelector(sel)!.clientHeight
      return { row: p.querySelector('.fl li')!.getBoundingClientRect().height, u: h('[data-group="u"] > .fl'), s: h('[data-group="s"] > .fl') }
    })
    // At least three rows of the long list and the one staged row keep their room.
    expect(rows.u).toBeGreaterThanOrEqual(rows.row * 3 - 1)
    expect(rows.s).toBeGreaterThanOrEqual(rows.row - 1)
    await panel().locator('button.pri').scrollIntoViewIfNeeded()
    expect(await inSight('button.pri')).toBe('in sight')
  })

  it('a short list stays still under the pointer: the dust of 「버리기」 does not give it a scrollbar', async () => {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1320, 820))
    await panel().getByRole('button', { name: /모두 담기/ }).click()
    await panel().locator('[data-file="s:test/user.test.ts"]').waitFor({ timeout: 10000 })
    for (const f of ['cart.ts', 'checkout.ts']) {
      const row = panel().locator(`[data-file="s:${f}"]`)
      await row.scrollIntoViewIfNeeded()
      await row.hover()
      await row.getByRole('button', { name: `${f} 빼기 (Unstage)` }).click()
      await panel().locator(`[data-file="u:${f}"]`).waitFor({ timeout: 10000 })
    }
    await page.waitForTimeout(400)
    const last = panel().locator('[data-file="u:checkout.ts"]')
    const look = () => last.evaluate((li) => [li.parentElement!.scrollHeight - li.parentElement!.clientHeight, Math.round(li.getBoundingClientRect().width)])
    const still = await look()
    expect(still[0]).toBe(0)
    await last.hover()
    await last.getByRole('button', { name: 'checkout.ts 버리기 (Discard)' }).hover()
    // The dust trembles all the while: look more than once.
    for (let i = 0; i < 8; i++) {
      expect(await look()).toEqual(still)
      await page.waitForTimeout(60)
    }
    await shot('5-discard-hover')
  })
})
