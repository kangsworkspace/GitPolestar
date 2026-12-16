import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Through the built app (needs `npm run build:js`): every column of the commit list has its own edge, and
// a narrow one shows who did it as a circle instead of cutting. TAIL_SHOTS=<dir> keeps screenshots.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 가운데 칸 너비', () => {
  let tmp = ''
  let profile = ''
  let app: ElectronApplication
  let page: Page
  const cell = { '브랜치 · 태그': '.refs', 그래프: '.gwrap', 작성자: '.au', 날짜: '.when' } as const
  type Col = keyof typeof cell
  const grip = (c: Col) => page.getByRole('separator', { name: `${c} 칸 너비` })
  const width = async (c: Col) => Math.round((await page.locator(`.row ${cell[c]}`).last().boundingBox())!.width)
  const widths = async () => Object.fromEntries(await Promise.all((Object.keys(cell) as Col[]).map(async (c) => [c, await width(c)])))
  const drag = async (c: Col, dx: number) => {
    const b = (await grip(c).boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 5 })
    await page.waitForTimeout(60)
    await page.mouse.up()
  }
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-cols-'))
    const repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const who = ['mina', 'jun', 'sora', 'theo']
    const commit = (msg: string, i: number) => {
      writeFileSync(join(repo, `f${i}.ts`), `export const n = ${i}\n`)
      git(repo, 'add', '.')
      git(repo, '-c', `user.name=${who[i % 4]}`, 'commit', '-q', '-m', msg, `--author=${who[i % 4]} <${who[i % 4]}@shop-web.test>`)
    }
    commit('chore: 시작', 0)
    for (let i = 1; i <= 4; i++) {
      git(repo, 'switch', '-q', '-c', `feature/part-${i}`, 'main')
      commit(`feat: 부분 ${i}`, i)
    }
    git(repo, 'switch', '-q', 'main')
    commit('feat: 장바구니', 5)
    profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) }))
    ;({ app, page } = await launch(profile))
    await page.getByRole('option').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('이름표 and 그래프 are two columns: each edge moves only its own', async () => {
    await shot('cols-default')
    const before = await widths()
    await drag('브랜치 · 태그', 40)
    expect(await widths()).toEqual({ ...before, '브랜치 · 태그': before['브랜치 · 태그'] + 40 })
    await drag('그래프', 24)
    expect(await widths()).toEqual({ ...before, '브랜치 · 태그': before['브랜치 · 태그'] + 40, 그래프: before.그래프 + 24 })
  })

  it('작성자 and 날짜 too; their edge is on the left', async () => {
    const before = await widths()
    await drag('작성자', -30)
    await drag('날짜', -20)
    expect(await widths()).toEqual({ ...before, 작성자: before.작성자 + 30, 날짜: before.날짜 + 20 })
    expect(await page.locator('.row .au').last().innerText()).toContain('mina')
  })

  it('widths are kept in the settings file', async () => {
    await expect.poll(() => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).layout?.cols?.author).toBe(await width('작성자'))
  })

  it('a narrow 작성자 column shows the circle alone, with the name on hover', async () => {
    await drag('작성자', 400)
    const au = page.locator('.row .au').last()
    expect((await au.innerText()).trim()).toBe('M')
    expect(await au.locator('.face').count()).toBe(1)
    expect(await au.getAttribute('title')).toContain('mina')
  })

  it('a narrow 그래프 column: commits past the edge become circles of who made them', async () => {
    expect(await page.locator('.gwrap .face').count()).toBe(0)
    await drag('그래프', -400)
    await expect.poll(() => page.locator('.gwrap .face').count()).toBeGreaterThan(0)
    const inside = await page.locator('.gwrap:has(.face)').first().evaluate((w) => {
      const a = w.getBoundingClientRect(), b = w.querySelector('.face')!.getBoundingClientRect()
      return b.left >= a.left - 1 && b.right <= a.right + 1
    })
    expect(inside).toBe(true)
    await shot('cols-narrow')
  })

  it('double click on an edge puts that column back', async () => {
    const before = await widths()
    for (const c of ['그래프', '작성자', '브랜치 · 태그', '날짜'] as Col[]) await grip(c).dblclick()
    const after = await widths()
    expect(after.그래프).toBeGreaterThan(before.그래프)
    expect(after.작성자).toBeGreaterThan(before.작성자)
    expect(await page.locator('.gwrap .face').count()).toBe(0)
  })

  it('a narrow window keeps the circle (the column is not dropped)', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1040, 700))
    await expect.poll(() => page.locator('.row .au').last().innerText()).toBe('M')
    const seen = await page.locator('.lscroll').evaluate((l) => {
      const edge = l.getBoundingClientRect().right + 1
      return ['.au', '.when'].map((c) => [...l.querySelectorAll(c)].every((x) => x.getBoundingClientRect().right <= edge))
    })
    expect(seen).toEqual([true, true])
    await shot('cols-window')
  })
})
