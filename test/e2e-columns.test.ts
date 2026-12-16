import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Through the built app (needs `npm run build:js`): 이름표 · 그래프 · 메시지, each with its own edge, and who
// made a commit as a circle on the graph. TAIL_SHOTS=<dir> keeps screenshots.

/** Longer than the old fixed limit of a label (150 px) */
const LONG = 'feature/checkout-with-saved-address-and-coupon'

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 가운데 칸 너비', () => {
  let tmp = ''
  let profile = ''
  let app: ElectronApplication
  let page: Page
  const cell = { '브랜치 · 태그': '.refs', 그래프: '.gwrap' } as const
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
      if (i === 1) commit('docs: 안내', 9) // the same person
    }
    git(repo, 'switch', '-q', 'main')
    commit('feat: 장바구니', 5)
    git(repo, 'branch', LONG, 'feature/part-2')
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

  it('that is all there is besides the message: who and when are not columns', async () => {
    expect((await page.locator('.lhead .hn').allInnerTexts()).map((x) => x.trim())).toEqual(['브랜치 · 태그', '그래프', '메시지'])
    const b = await page.locator('.row').last().evaluate((r) => [r.getBoundingClientRect().right, r.querySelector('.msg')!.getBoundingClientRect().right])
    expect(b[1]).toBeCloseTo(b[0], 0)
  })

  it('a wider 브랜치 · 태그 column shows the whole name; a narrow one cuts it', async () => {
    const cut = () => page.locator('.row .chip .nm', { hasText: LONG }).evaluate((n) => n.scrollWidth > n.clientWidth)
    expect(await cut()).toBe(true)
    await drag('브랜치 · 태그', 320)
    await expect.poll(cut).toBe(false)
    await shot('cols-long-name')
    await drag('브랜치 · 태그', -320)
    await expect.poll(cut).toBe(true)
  })

  it('widths are kept in the settings file', async () => {
    await expect.poll(() => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).layout?.cols?.ref).toBe(await width('브랜치 · 태그'))
  })

  const row = (subject: string) => page.locator('.row', { hasText: subject })
  const opacity = (subject: string) => row(subject).locator('.face').evaluate((f) => Number(getComputedStyle(f).opacity))

  it('who made it sits on the dot: where a line begins or the person changes', async () => {
    for (const [subject, initial] of [['docs: 안내', 'J'], ['feat: 부분 2', 'S'], ['chore: 시작', 'M']]) {
      expect(await row(subject).locator('.face').innerText()).toBe(initial)
      expect(await opacity(subject)).toBe(1)
    }
    // on the lane, not beside it
    const off = await row('feat: 부분 1').evaluate((r) => {
      const f = r.querySelector('.face')!.getBoundingClientRect(), d = r.querySelector('.dots')!.getBoundingClientRect()
      return Math.abs(f.left + f.width / 2 - (d.left + d.width / 2))
    })
    expect(off).toBeLessThan(1)
    expect(await row('feat: 장바구니').locator('.face').count()).toBe(0) // the polestar stays a star
    expect(await row('feat: 부분 1').locator('.gwrap').getAttribute('title')).toMatch(/^jun · /)
  })

  it('the same person further down is a dot until the row is pointed at or selected', async () => {
    expect(await opacity('feat: 부분 1')).toBe(0)
    await row('feat: 부분 1').hover()
    await expect.poll(() => opacity('feat: 부분 1')).toBe(1)
    await row('feat: 장바구니').hover()
    await expect.poll(() => opacity('feat: 부분 1')).toBe(0)
    await row('feat: 부분 1').click()
    await row('feat: 장바구니').hover()
    await expect.poll(() => opacity('feat: 부분 1')).toBe(1)
    await shot('cols-faces')
  })

  it('a narrow 그래프 column: who made the commits past the edge stays at the edge', async () => {
    const seen = () => page.locator('.row .face:not(.shy)').count()
    const before = await seen()
    await drag('그래프', -400)
    await expect.poll(seen).toBeGreaterThanOrEqual(before)
    const inside = await page.locator('.gwrap:has(.face)').evaluateAll((all) =>
      all.every((w) => {
        const a = w.getBoundingClientRect(), b = w.querySelector('.face')!.getBoundingClientRect()
        return b.left >= a.left - 1 && b.right <= a.right + 1
      })
    )
    expect(inside).toBe(true)
    await shot('cols-narrow')
  })

  it('double click on an edge puts that column back', async () => {
    const before = await widths()
    for (const c of ['그래프', '브랜치 · 태그'] as Col[]) await grip(c).dblclick()
    const after = await widths()
    expect(after.그래프).toBeGreaterThan(before.그래프)
    expect(after['브랜치 · 태그']).toBeLessThan(before['브랜치 · 태그'])
  })

  it('a narrow window keeps all three in sight', async () => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1040, 700))
    await expect.poll(() => page.locator('.lscroll').evaluate((l) => l.scrollWidth <= l.clientWidth)).toBe(true)
    await shot('cols-window')
  })
})
