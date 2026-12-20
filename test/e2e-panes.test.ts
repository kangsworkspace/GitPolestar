import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// The two side panes (needs `npm run build:js`): the 「바뀐 파일」 strip on top of the right one, and the
// left one folded to icons + numbers. TAIL_SHOTS=<dir> also keeps screenshots, TAIL_THEME=<id> the theme.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 바뀐 파일 띠 · 왼쪽 영역 줄이기', () => {
  let tmp = ''
  let repo = ''
  let profile = ''
  let app: ElectronApplication | undefined
  let page: Page
  const strip = () => page.locator('.wstrip')
  const side = () => page.getByRole('navigation', { name: '브랜치 · 태그' })
  const width = () => side().evaluate((e) => e.getBoundingClientRect().width)
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }
  const dragSplitter = async (dx: number) => {
    const b = (await page.getByRole('separator', { name: '사이드바 너비' }).boundingBox())!
    await page.mouse.move(b.x, b.y + 200)
    await page.mouse.down()
    await page.mouse.move(b.x + dx / 2, b.y + 200, { steps: 4 })
    await page.mouse.move(b.x + dx, b.y + 200, { steps: 4 })
    await page.waitForTimeout(80)
    await page.mouse.up()
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-panes-'))
    repo = join(tmp, 'shop-web')
    const origin = join(tmp, 'origin.git')
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin)
    git(tmp, 'init', '-q', '-b', 'main', repo)
    for (const f of ['cart.ts', 'pay.ts']) writeFileSync(join(repo, f), 'export const a = 1\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: 시작')
    git(repo, 'branch', 'feature/refund')
    git(repo, 'remote', 'add', 'origin', origin)
    git(repo, 'push', '-q', '-u', 'origin', 'main')
    for (const f of ['cart.ts', 'pay.ts']) writeFileSync(join(repo, f), 'export const a = 2\n')
    writeFileSync(join(repo, 'new.ts'), 'export const n = 1\n')
    profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(
      join(profile, 'settings.json'),
      JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, motion: 'on', ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) })
    )
    ;({ app, page } = await launch(profile))
    await page.getByText('chore: 시작').first().click({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('a strip in the blue of the pole star tops the right pane while a commit is shown', async () => {
    await strip().waitFor({ timeout: 5000 })
    expect(await strip().textContent()).toContain('바뀐 파일 3개')
    expect((await strip().textContent())!.replace(/\s/g, '')).toContain('M2N1')
    const m = await strip().evaluate((e) => {
      const probe = document.createElement('i')
      probe.style.color = 'var(--pole-band)'
      document.body.append(probe)
      const acc = getComputedStyle(probe).color
      probe.remove()
      const r = e.getBoundingClientRect()
      const p = e.parentElement!.getBoundingClientRect()
      return { bg: getComputedStyle(e).backgroundColor, acc, top: r.top - p.top, side: p.width - r.width, right: innerWidth - r.right }
    })
    expect(m.bg).toBe(m.acc)
    expect([m.top, m.side, m.right]).toEqual([0, 0, 0])
    await shot('strip-commit')
  })

  it('a star flies over it — and not with 「줄이기」', async () => {
    const anim = () => page.locator('.wstrip .comet').evaluate((e) => getComputedStyle(e).animationName)
    expect(await anim()).toBe('strip-fly')
    await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'))
    expect(await anim()).toBe('none')
    await page.evaluate(() => (document.documentElement.dataset.motion = 'on'))
  })

  it('pressing it opens the commit panel, where it stays as the title', async () => {
    await page.getByRole('button', { name: /바뀐 파일 3개/ }).click()
    await page.getByRole('complementary', { name: '커밋 패널' }).waitFor({ timeout: 5000 })
    expect(await strip().count()).toBe(1)
    // Said once: the list under it is 「stage 전」, the pair of 「stage 됨」.
    expect(await page.locator('.rpane').getByText('바뀐 파일').count()).toBe(1)
    // Nothing left to press: it is where it leads.
    expect(await strip().evaluate((e) => e.tagName)).toBe('DIV')
    await page.waitForTimeout(700)
    await shot('strip-work')
  })

  it('dragged narrow, the left pane is icons and numbers only', async () => {
    const before = await width()
    await dragSplitter(-160)
    await expect.poll(width).toBeLessThan(60)
    const items = side().getByRole('button')
    expect(await items.evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label'), e.textContent, e.querySelectorAll('svg').length]))).toEqual([
      ['로컬 2', '2', 1],
      ['원격 1', '1', 1],
      ['임시 보관 (Stash) 0', '0', 1],
      ['PR 0', '0', 1]
    ])
    expect(await side().getByRole('textbox').count()).toBe(0)
    await expect.poll(() => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).layout).toMatchObject({ rail: true })
    await shot('rail')
    // An icon opens the pane again, as wide as it was before the drag.
    await side().getByRole('button', { name: '원격 1' }).click()
    await expect.poll(width).toBe(before)
    await side().getByText('main', { exact: true }).first().waitFor({ timeout: 3000 })
  })

  it('double click on the edge folds and unfolds', async () => {
    const edge = page.getByRole('separator', { name: '사이드바 너비' })
    const w = await width()
    await edge.dblclick()
    await expect.poll(width).toBeLessThan(60)
    await edge.dblclick()
    await expect.poll(width).toBe(w)
  })

  it('no changes, no strip', async () => {
    git(repo, 'checkout', '-q', '--', '.')
    rmSync(join(repo, 'new.ts'))
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await expect.poll(() => strip().count(), { timeout: 10000 }).toBe(0)
  })
})
