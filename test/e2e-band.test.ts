import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Push rejected after an amend, at every window width and in both languages (needs `npm run build:js`):
// 「rejected · n old commits」 is whole on screen — not cut, not under a button — and no button leaves the band.
// The same window shows paths under the home folder as 「~/…」.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — push 거절 띠 · ~ 경로', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication | undefined
  let page: Page

  beforeAll(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'tail-e2e-band-')))
    repo = join(tmp, 'work', 'shop-web')
    git(tmp, 'init', '-q', '--bare', join(tmp, 'origin.git'))
    git(tmp, 'init', '-q', '-b', 'feature/refund-request', repo)
    writeFileSync(join(repo, 'a.txt'), '1\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'feat: refund')
    git(repo, 'remote', 'add', 'origin', join(tmp, 'origin.git'))
    git(repo, 'push', '-q', '-u', 'origin', 'feature/refund-request')
    git(repo, 'commit', '-q', '--amend', '-m', 'feat: refund (fixed)')
  })

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  for (const [lang, core, force] of [
    ['ko', '올리기 거절됨 · 옛 커밋 1개', '강제 올리기 (Force push)…'],
    ['en', 'Push rejected · 1 old commit', 'Force push…']
  ] as const)
    it(`${lang}: the count stays whole from 1320 down to 760`, async () => {
      await app?.close().catch(() => undefined)
      const profile = join(tmp, `profile-${lang}`)
      mkdirSync(profile)
      writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, recent: [repo], autoFetchMinutes: 0 }))
      ;({ app, page } = await launch(profile, { TAIL_LANG: lang, TAIL_HOME: tmp }))
      await page.getByText('feat: refund (fixed)').first().waitFor({ timeout: 20000 })
      expect(await page.getByRole('tab', { name: 'shop-web' }).getAttribute('title')).toBe('~/work/shop-web')

      await page.getByRole('button', { name: lang === 'ko' ? '올리기 (Push)' : 'Push', exact: true }).click()
      const band = page.getByRole('alert')
      await band.getByRole('button', { name: force }).waitFor({ timeout: 15000 })
      const seen = band.locator('.core')
      expect(await seen.textContent()).toBe(core)
      for (const w of [1320, 1100, 1000, 900, 820, 760]) {
        await app.evaluate(({ BrowserWindow }, n) => BrowserWindow.getAllWindows()[0].setSize(n, 700), w)
        await expect.poll(() => page.evaluate(() => outerWidth), { timeout: 5000 }).toBe(w)
        const bad = await band.evaluate((b) => {
          const box = (e: Element) => e.getBoundingClientRect()
          const out: string[] = []
          const all = box(b)
          const c = b.querySelector('.core')!
          if (c.scrollWidth > c.clientWidth + 1) out.push('core is cut')
          // Cut by the parent (overflow) or pushed outside: what is painted at its right end must be itself.
          const r = box(c)
          const hit = document.elementFromPoint(r.right - 2, r.bottom - 4)
          if (hit !== c) out.push(`core's end shows ${hit?.className}`)
          for (const e of b.querySelectorAll('button')) if (box(e).right > all.right + 1 || box(e).left < all.left) out.push(`button out: ${e.textContent}`)
          return out
        })
        expect([w, bad]).toEqual([w, []])
        if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `band-${lang}-${w}.png`) })
      }

      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', { type: 'new-tab' }))
      const row = page.locator('.recent button').first()
      await row.waitFor({ timeout: 5000 })
      expect(await row.locator('.p').textContent()).toBe('~/work/shop-web')
      expect(await row.getAttribute('title')).toBe('~/work/shop-web')
    }, 60000)
})
