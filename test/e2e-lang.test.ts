import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// 설정 › 일반 › 언어 through the built app (needs `npm run build:js`): the window, the menu bar, the tray and
// the Undo words change at once, the choice is saved, and an English window holds no Korean.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'
const HANGUL = /[ㄱ-ㆎ가-힣]/

describe.skipIf(!run)('Electron flow — 언어', () => {
  let tmp = ''
  let profile = ''
  let app: ElectronApplication | undefined
  let page: Page

  const settings = () => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8'))
  const bar = () =>
    app!.evaluate(({ Menu }) => {
      const out: string[] = []
      const walk = (items: Electron.MenuItem[]) => items.forEach((i) => (i.type !== 'separator' && out.push(i.label), i.submenu && walk(i.submenu.items)))
      walk(Menu.getApplicationMenu()!.items)
      return out
    })
  const tray = () => app!.evaluate(() => (globalThis as unknown as { __tailTray: { items(): { label?: string }[] } }).__tailTray.items().flatMap((i) => (i.label ? [i.label] : [])))
  /** Texts, tooltips, labels and placeholders with Korean in them. */
  const korean = () =>
    page.evaluate(() => {
      const H = /[ㄱ-ㆎ가-힣]/
      const out = new Set<string>()
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (w.nextNode()) if (H.test(w.currentNode.nodeValue ?? '')) out.add(w.currentNode.nodeValue!)
      for (const e of document.querySelectorAll('*')) for (const a of ['title', 'aria-label', 'placeholder']) if (H.test(e.getAttribute(a) ?? '')) out.add(e.getAttribute(a)!)
      return [...out]
    })

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-lang-'))
    const repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    for (const n of [1, 2]) {
      writeFileSync(join(repo, 'a.txt'), `${n}\n`)
      git(repo, 'add', '.')
      git(repo, 'commit', '-q', '-m', `feat: step ${n}`)
    }
    writeFileSync(join(repo, 'a.txt'), 'work\n')
    profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, recent: [repo], autoFetchMinutes: 0 }))
    ;({ app, page } = await launch(profile))
    await page.getByText('feat: step 2').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('follows the Mac until a language is picked', async () => {
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('ko')
    await page.getByText('작업 중 · 파일 1개').first().waitFor()
    expect(await bar()).toContain('저장소 열기…')
    // An app action, so the Undo button has words to change.
    await page.locator('.tools .tb', { hasText: '브랜치' }).click()
    await page.locator('.strip input').fill('feature/lang')
    await page.locator('.strip input').press('Enter')
    await page.locator('button[aria-label="실행 취소 (Undo)"][data-tip-note*="브랜치 만들기"]').waitFor()
  })

  it('English: window · menu bar · tray · Undo change at once, and the choice is saved', async () => {
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', { type: 'settings' }))
    await page.getByRole('dialog').getByRole('button', { name: '일반' }).click()
    await page.getByRole('radiogroup', { name: '언어' }).getByRole('radio', { name: 'English' }).click()
    await page.getByRole('radiogroup', { name: 'Language' }).waitFor()
    expect(await korean()).toEqual(['한국어'])
    await page.keyboard.press('Escape')
    await page.getByText('Uncommitted · 1 file').first().waitFor()
    await page.locator('button[aria-label="Undo"][data-tip-note*="create branch"]').waitFor()
    expect(await korean()).toEqual([])
    expect((await bar()).filter((l) => HANGUL.test(l))).toEqual([])
    expect(await bar()).toEqual(expect.arrayContaining(['Open Repository…', 'Theme', 'Dark', 'Light', 'Match macOS']))
    expect((await tray()).slice(-3)).toEqual(['Fetch', 'Open GitPolestar', 'Quit'])
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('en')
    expect(settings().lang).toBe('en')
  })

  it('starts in the saved language, and 「Match macOS」 goes back to the Mac', async () => {
    await app!.close()
    ;({ app, page } = await launch(profile))
    await page.getByText('Uncommitted · 1 file').first().waitFor({ timeout: 20000 })
    expect(await bar()).toContain('Open Repository…')
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('menu', { type: 'settings' }))
    await page.getByRole('dialog').getByRole('button', { name: 'General' }).click()
    await page.getByRole('radiogroup', { name: 'Language' }).getByRole('radio', { name: 'Match macOS' }).click()
    await page.getByRole('radiogroup', { name: '언어' }).waitFor()
    expect(await bar()).toContain('저장소 열기…')
    expect(settings().lang).toBeUndefined()
  })
})
