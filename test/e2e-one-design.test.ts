import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Through the built app (needs `npm run build:js`): 밤 → 낮 moves nothing (결정 2026-12-16). Every element on
// the screen keeps its place, its size, every computed style with the colours taken out, and its drawing
// (svg paths). TAIL_SHOTS=<dir> keeps a picture of each screen in both.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

/** In the page: one line per element — what it is, where it is, and how it looks apart from colour. */
function measure(): string[] {
  const COLOUR = /(?:rgba?|color|oklab|oklch|lab|lch|hsla?)\([^()]*\)/g
  return [...document.querySelectorAll('body, body *')].map((e) => {
    const r = e.getBoundingClientRect()
    const cs = getComputedStyle(e)
    const style: string[] = []
    for (const k of cs) if (k !== 'color-scheme' && !k.startsWith('--')) style.push(`${k}:${cs.getPropertyValue(k).replace(COLOUR, '◌')}`)
    const draw = ['d', 'r', 'cx', 'cy', 'x', 'y', 'rx', 'width', 'height', 'viewBox'].map((a) => e.getAttribute(a) ?? '').join(',')
    const at = [r.left, r.top, r.width, r.height].map((n) => n.toFixed(1)).join(' ')
    return `${e.tagName.toLowerCase()}.${e.getAttribute('class') ?? ''} | ${at} | ${draw} | ${style.join(';')}`
  })
}

/** The first things that differ, short enough to read in a failure. */
function differ(a: string[], b: string[]): string[] {
  const out = a.length === b.length ? [] : [`elements: ${a.length} → ${b.length}`]
  for (let i = 0; i < Math.min(a.length, b.length) && out.length < 12; i++) {
    if (a[i] === b[i]) continue
    const [x, y] = [a[i].split(' | '), b[i].split(' | ')]
    const other = y[3].split(';')
    const style = x[3].split(';').flatMap((s, k) => (s === other[k] ? [] : [`${s} → ${other[k]}`]))
    out.push([x[0], x[1] === y[1] ? '' : `${x[1]} → ${y[1]}`, x[2] === y[2] ? '' : 'drawing', ...style.slice(0, 4)].filter(Boolean).join('  '))
  }
  return out
}

describe.skipIf(!run)('Electron flow — 낮은 밤에서 색만', () => {
  let tmp = ''
  let app: ElectronApplication
  let page: Page
  const mode = () => page.evaluate(() => document.documentElement.dataset.mode)
  const settings = () => page.getByRole('dialog', { name: '설정' })
  /** 밤 and 낮 of the same screen, the theme switched from the status bar; both with the same thing focused. */
  const both = async (name: string, open: () => Promise<void>, close: () => Promise<void>) => {
    const seen: Record<string, string[]> = {}
    for (let i = 0; i < 2; i++) {
      await page.getByRole('button', { name: '테마', exact: true }).click()
      await open()
      await page.mouse.move(2, 2)
      await page.waitForTimeout(400)
      const m = (await mode())!
      seen[m] = await page.evaluate(measure)
      if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}-${m}.png`) })
      await close()
    }
    expect(Object.keys(seen).sort()).toEqual(['dark', 'light'])
    expect(seen.dark.length).toBeGreaterThan(100)
    expect(differ(seen.dark, seen.light)).toEqual([])
  }
  const row = (s: string) => page.getByRole('option').filter({ hasText: s })

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-one-'))
    const repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const commit = (msg: string, f: string, who: string) => {
      writeFileSync(join(repo, f), `export const t = '${msg}'\n`)
      git(repo, 'add', '.')
      git(repo, 'commit', '-q', '-m', msg, `--author=${who} <${who}@shop-web.test>`)
    }
    commit('chore: 시작', 'a.ts', 'mina')
    git(repo, 'tag', 'v1')
    git(repo, 'switch', '-q', '-c', 'feature/coupon')
    commit('feat: 쿠폰', 'b.ts', 'jun')
    commit('fix: 쿠폰 반올림', 'b.ts', 'sora')
    git(repo, 'switch', '-q', 'main')
    commit('feat: 장바구니', 'c.ts', 'mina')
    git(repo, 'merge', '-q', '--no-ff', '-m', "Merge branch 'feature/coupon'", 'feature/coupon')
    commit('docs: 안내', 'd.ts', 'mina')
    writeFileSync(join(repo, 'a.ts'), 'export const t = 2\n')
    git(repo, 'stash', 'push', '-q', '-m', '나중에')
    writeFileSync(join(repo, 'a.ts'), 'export const t = 3\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, motion: 'reduce' }))
    ;({ app, page } = await launch(profile))
    await row('docs: 안내').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('graph and the changed files', { timeout: 30000 }, async () => {
    await both('work', () => row('작업 중').click(), async () => undefined)
  })

  it('a commit and its diff', { timeout: 30000 }, async () => {
    await both(
      'commit',
      async () => {
        await row('fix: 쿠폰 반올림').click()
        await page.locator('.detail .fl li', { hasText: 'b.ts' }).click()
        await page.locator('.dslot').first().waitFor()
      },
      () => page.locator('.detail .fl li', { hasText: 'b.ts' }).click()
    )
  })

  it('설정', { timeout: 30000 }, async () => {
    await both(
      'settings',
      async () => {
        await page.getByRole('button', { name: '설정', exact: true }).click()
        await settings().getByText('일반', { exact: true }).first().click()
        await settings().locator('.rscard[aria-label="일반"]').waitFor()
      },
      async () => {
        await page.keyboard.press('Escape')
        await settings().waitFor({ state: 'detached' })
      }
    )
  })

  it('패치노트', { timeout: 30000 }, async () => {
    const notes = page.getByRole('dialog', { name: '패치노트' })
    await both(
      'notes',
      async () => {
        await page.getByRole('button', { name: '버전' }).click()
        await notes.waitFor()
        await page.waitForTimeout(1200)
      },
      async () => {
        await page.keyboard.press('Escape')
        await notes.waitFor({ state: 'detached' })
      }
    )
  })

  it('새 탭 화면', { timeout: 30000 }, async () => {
    await page.keyboard.press('Meta+t')
    await page.waitForTimeout(300)
    // Its status bar has no theme button (no repository): 설정 › 테마 does it.
    const seen: string[][] = []
    for (const name of ['밤', '낮']) {
      await page.getByRole('button', { name: '설정', exact: true }).click()
      await settings().getByText('테마', { exact: true }).first().click()
      await settings().getByRole('radio', { name }).first().click()
      await page.keyboard.press('Escape')
      await settings().waitFor({ state: 'detached' })
      await page.mouse.move(2, 2)
      await page.waitForTimeout(400)
      expect(await mode()).toBe(name === '밤' ? 'dark' : 'light')
      seen.push(await page.evaluate(measure))
      if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `newtab-${name === '밤' ? 'dark' : 'light'}.png`) })
    }
    expect(differ(seen[0], seen[1])).toEqual([])
  })
})
