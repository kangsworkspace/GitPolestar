import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, menuLabels, pickMenu } from './helpers/electron'

// A branch that is open in another folder (git worktree), through the built app (needs `npm run build:js`):
// it is marked in the sidebar, and going to it opens that folder as a tab — git would refuse the switch.
// TAIL_SHOTS=<dir> also keeps screenshots, TAIL_THEME=<id> the theme.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 다른 폴더에 열린 브랜치', () => {
  let tmp = ''
  let repo = ''
  let side = ''
  let app: ElectronApplication
  let page: Page
  const branch = (name: string) => page.locator('section.sg[data-group="local"] .si', { hasText: name })
  const tabs = () => page.getByRole('tablist', { name: '탭' }).getByRole('tab')
  const active = () => page.locator('[role=tab][aria-selected="true"]').textContent()

  beforeAll(async () => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'tail-e2e-wt-')))
    repo = join(tmp, 'shop-web')
    side = join(tmp, 'shop-coupon')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    writeFileSync(join(repo, 'cart.ts'), 'one\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: start')
    git(repo, 'branch', 'plain')
    git(repo, 'worktree', 'add', '-q', '-b', 'feature/coupon', side)
    // Uncommitted work here: a switch would ask about it, opening a folder must not.
    writeFileSync(join(repo, 'cart.ts'), 'two\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) }))
    ;({ app, page } = await launch(profile))
    await branch('feature/coupon').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('only that branch is marked, and it says where', async () => {
    expect(await page.locator('.wtree').count()).toBe(1)
    expect(await branch('feature/coupon').locator('.wtree').count()).toBe(1)
    expect(await branch('feature/coupon').getAttribute('title')).toContain('shop-coupon · 두 번 눌러 열기')
    expect(await branch('plain').getAttribute('title')).toContain('두 번 눌러 전환')
    await page.locator('.wtree').hover()
    const card = page.getByRole('tooltip')
    await card.waitFor({ timeout: 5000 })
    expect(await card.innerText()).toMatch(/다른 폴더에서 열림[^]*shop-coupon/)
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, 'worktree.png') })
    await page.mouse.move(700, 600)
  })

  it('right click: open it; what git refuses is off', async () => {
    const m = await menuLabels(app, () => branch('feature/coupon').click({ button: 'right' }))
    expect(m.lines[0]).toBe('폴더 열기 · shop-coupon')
    expect(m.lines).toContain('(x) 삭제 — 다른 폴더에서 사용 중')
    expect((await menuLabels(app, () => branch('plain').click({ button: 'right' }))).lines).toContain('삭제…')
  })

  it('double click opens the folder as a tab; from there the first one is marked', async () => {
    await branch('feature/coupon').dblclick()
    await expect.poll(() => tabs().count(), { timeout: 10000 }).toBe(2)
    await expect.poll(active, { timeout: 10000 }).toContain('shop-coupon')
    expect(await page.getByRole('alertdialog').count()).toBe(0)
    expect(git(repo, 'branch', '--show-current')).toBe('main')
    await expect.poll(() => branch('main').locator('.wtree').count(), { timeout: 10000 }).toBe(1)
    // Back the same way: the tab that is already there.
    await pickMenu(app, '폴더 열기 · shop-web', () => branch('main').click({ button: 'right' }))
    await expect.poll(active, { timeout: 10000 }).toContain('shop-web')
    expect(await tabs().count()).toBe(2)
  })

  it('one added in a terminal on an old branch shows up by itself', async () => {
    git(repo, 'worktree', 'add', '-q', join(tmp, 'shop-plain'), 'plain')
    await expect.poll(() => branch('plain').locator('.wtree').count(), { timeout: 15000 }).toBe(1)
  })
})
