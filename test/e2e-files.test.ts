import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Through the built app (needs `npm run build:js`): a path in a file row gives way from the middle —
// the folders are cut first (「…/」, touching), then leave; the name stays. In a commit's files and in 작업 중.

const DEEP = 'apps/api/src/modules/orders/last-path-example.txt'
const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 바뀐 파일 줄의 경로', () => {
  let tmp = ''
  let app: ElectronApplication
  let page: Page

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-files-'))
    const repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const write = (p: string, s: string): void => {
      mkdirSync(dirname(join(repo, p)), { recursive: true })
      writeFileSync(join(repo, p), s)
    }
    write(DEEP, 'one\n')
    write('README.md', 'shop\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'feat: orders')
    write(DEEP, 'two\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0 }))
    ;({ app, page } = await launch(profile))
    await page.getByRole('option').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  /** The row of DEEP, its list made `w` wide (0 = as it is): what of the path is in sight. */
  const at = (w: number) =>
    page
      .locator('.fl li', { hasText: 'last-path-example.txt' })
      .first()
      .evaluate(async (li, w) => {
        const ul = li.parentElement as HTMLElement
        const row = li as HTMLElement
        ul.style.width = w ? `${w}px` : ''
        // the row fits its path after it is told its new width
        for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r))
        const p = li.querySelector('.pth.fp') as HTMLElement
        const box = p.getBoundingClientRect()
        const seen = (e: Element | null): boolean => {
          if (!e) return false
          const r = e.getBoundingClientRect()
          return r.width > 0 && r.top < box.bottom - 1 && r.bottom > box.top + 1
        }
        const pd = p.querySelector('.pd') as HTMLElement
        const dir = p.querySelector('.pdh') as HTMLElement
        const drawn = pd.classList.contains('cut') ? `${dir.textContent}${getComputedStyle(dir, '::after').content.replace(/"/g, '')}/` : pd.textContent
        const name = p.querySelector('b') as HTMLElement
        return {
          text: p.textContent,
          title: row.title,
          // what the row needs beside the path, and the name at its full width
          rest: Math.ceil(row.getBoundingClientRect().width - box.width),
          nameW: Math.ceil(name.scrollWidth),
          dir: !seen(dir) ? 'gone' : pd.classList.contains('cut') ? 'cut' : 'whole',
          drawn,
          // 「…/」 touches: nothing of the folders is clipped, and the name starts where they end
          tight: pd.scrollWidth <= pd.clientWidth && Math.abs(name.getBoundingClientRect().left - pd.getBoundingClientRect().right) < 0.5,
          name: !seen(name) ? 'gone' : name.scrollWidth > name.clientWidth ? 'cut' : 'whole',
          bold: Number(getComputedStyle(name).fontWeight) >= 700,
          ink: getComputedStyle(name).color === getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || getComputedStyle(name).color !== getComputedStyle(dir).color,
          oneLine: box.height < 2 * parseFloat(getComputedStyle(p).fontSize)
        }
      }, w)

  const widths = async (): Promise<void> => {
    const wide = await at(900)
    expect(wide).toMatchObject({ text: DEEP, title: DEEP, dir: 'whole', name: 'whole', bold: true, ink: true, oneLine: true })
    // not enough for the folders: they lose their end, the name is whole
    const fit = wide.rest + wide.nameW
    const cut = await at(fit + 110)
    expect(cut).toMatchObject({ text: DEEP, title: DEEP, dir: 'cut', name: 'whole', tight: true, oneLine: true })
    expect(cut.drawn).toMatch(/^apps\/.{3,}…\/$/)
    // not even a few letters of them fit beside the name: the name alone
    expect(await at(fit + 12)).toMatchObject({ dir: 'gone', name: 'whole', oneLine: true })
    // less than the name: only now the name is cut
    expect(await at(fit - 40)).toMatchObject({ dir: 'gone', name: 'cut', oneLine: true })
    await at(0)
  }

  it('작업 중: folders are cut, then leave; the name stays', async () => {
    await page.getByRole('option').first().click()
    await page.locator('.fl li', { hasText: 'last-path-example.txt' }).first().waitFor({ timeout: 10000 })
    await widths()
    // the heading over the list: its label gives way, the count and 「모두 담기」 never sit on each other
    const head = page.locator('.cpanel .dsec').first()
    for (const w of [0, 200, 150]) {
      const boxes = await head.evaluate((h, w) => {
        ;(h as HTMLElement).style.width = w ? `${w}px` : ''
        const edge = h.getBoundingClientRect()
        return { right: edge.right, kids: [...h.children].map((c) => c.getBoundingClientRect()).map((r) => [r.left, r.right]) }
      }, w)
      boxes.kids.forEach(([, right], i) => {
        if (i + 1 < boxes.kids.length) expect(right).toBeLessThanOrEqual(boxes.kids[i + 1][0] + 0.5)
        expect(right).toBeLessThanOrEqual(boxes.right + 0.5)
      })
    }
    await head.evaluate((h) => ((h as HTMLElement).style.width = ''))
  })

  it('a commit: the same row', async () => {
    await page.getByRole('option', { name: /feat: orders/ }).click()
    await page.locator('.fl li .fn').first().waitFor({ timeout: 10000 })
    await widths()
    // a file without folders is its name
    expect(await page.locator('.fl li', { hasText: 'README.md' }).locator('.pd').count()).toBe(0)
    // a row is a little taller than before and does not touch the next
    const gap = await page.locator('.fl').first().evaluate((ul) => {
      const [a, b] = [...ul.children].map((c) => c.getBoundingClientRect())
      return [Math.round(a.height), Math.round(b.top - a.bottom)]
    })
    expect(gap).toEqual([30, 2])
  })
})
