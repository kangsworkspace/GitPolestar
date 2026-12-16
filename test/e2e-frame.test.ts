import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, pickMenu } from './helpers/electron'

const { version: VERSION } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

// 창 틀 (12-15) through the built app (needs `npm run build:js`), throwaway repositories and profile:
//   tabs open · close · reorder · middle click · ⌘T ⌘W ⌘⇧T ⌘⇧[ ⌘⇧] · restore after a restart · overflow ⌄ ·
//   the 새 탭 screen (열기 · 복제 · 새로 만들기 · 최근) · the status bar (branch · 확대 · 버전 · 단축키) ·
//   (결정 2026-12-15) a folder that is not a repository gets a band (never silence) and can become one.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 창 틀 (탭 막대 · 새 탭 · 상태 막대)', () => {
  let tmp = ''
  let profile = ''
  const repos: string[] = []
  let plain = ''
  let app: ElectronApplication | undefined
  let page: Page

  const settings = () => JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8'))
  const menu = (action: object) => app!.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows()[0].webContents.send('menu', a), action)
  const tabNames = () => page.getByRole('tablist', { name: '탭' }).getByRole('tab').allTextContents().then((x) => x.map((t) => t.trim()))
  const selected = () => page.getByRole('tablist', { name: '탭' }).locator('[role=tab][aria-selected=true]').textContent().then((t) => t?.trim())
  const bar = () => page.getByRole('contentinfo', { name: '상태' })

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-frame-'))
    for (const name of ['shop-web', 'coupon-lab', 'mail-kit', 'r4', 'r5', 'r6', 'r7', 'r8', 'r9']) {
      const r = join(tmp, name)
      git(tmp, 'init', '-q', '-b', 'main', r)
      writeFileSync(join(r, 'a.txt'), `${name}\n`)
      git(r, 'add', '.')
      git(r, 'commit', '-q', '-m', `chore: ${name} 시작`)
      repos.push(r)
    }
    // A folder with files and no .git — and it is already in the recent list.
    plain = join(tmp, 'GitPolestar')
    mkdirSync(plain)
    writeFileSync(join(plain, 'package.json'), '{}\n')
    profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(
      join(profile, 'settings.json'),
      JSON.stringify({ openTabs: [repos[0], repos[1]], activeTab: repos[1], recent: [repos[1], plain, repos[0]], autoFetchMinutes: 0 })
    )
    ;({ app, page } = await launch(profile))
    await page.getByText('chore: coupon-lab 시작').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('tabs come back from the settings file, in order, with the active one', async () => {
    expect(await tabNames()).toEqual(['shop-web', 'coupon-lab'])
    expect(await selected()).toBe('coupon-lab')
  })

  it('status bar is always there: branch · 확대 · 테마 · 단축키 · 버전', async () => {
    await expect.poll(() => bar().textContent(), { timeout: 8000 }).toContain('main')
    expect(await bar().getByRole('button', { name: '확대' }).textContent()).toBe('100%')
    expect(await bar().getByRole('button', { name: '버전' }).textContent()).toBe(VERSION)
    await bar().getByRole('button', { name: '단축키' }).click()
    const sheet = page.getByRole('dialog', { name: '단축키' })
    await sheet.waitFor({ timeout: 5000 })
    await expect.poll(() => sheet.textContent(), { timeout: 5000 }).toContain('⌘T')
    const text = await sheet.textContent()
    for (const k of ['새 탭', '⌘T', '닫은 탭 다시 열기', '⇧⌘T', '다음 탭', '⇧⌘]', '탭 1–9', 'Fetch', '⌥⌘F']) expect(text).toContain(k)
    await page.keyboard.press('Escape')
    await expect.poll(() => sheet.count()).toBe(0)
  })

  it('확대: ⌘+ → 110% (the page really zooms) · pressing the % goes back to 100% · kept in settings', async () => {
    await menu({ type: 'zoom', dir: 1 })
    await expect.poll(() => bar().getByRole('button', { name: '확대' }).textContent()).toBe('110%')
    expect(await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(1.1)
    await expect.poll(() => settings().zoom).toBe(1.1)
    await bar().getByRole('button', { name: '확대' }).click()
    await expect.poll(() => bar().getByRole('button', { name: '확대' }).textContent()).toBe('100%')
    expect(await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(1)
  })

  it('⌘T: the 새 탭 screen = 열기 · 복제 · 새로 만들기 · 최근; the status bar keeps only 확대 · 버전', async () => {
    await menu({ type: 'new-tab' })
    await expect.poll(() => selected()).toBe('새 탭')
    const group = page.getByRole('group', { name: '저장소' })
    for (const b of ['열기', '복제', '새로 만들기']) await group.getByRole('button', { name: b, exact: true }).waitFor({ timeout: 5000 })
    expect(await bar().getByRole('button').allTextContents()).toEqual(['100%', VERSION])
    // The recent entry that is not a repository is dimmed.
    const gone = page.locator('.recent button.gone')
    await expect.poll(() => gone.count(), { timeout: 5000 }).toBe(1)
    expect(await gone.textContent()).toContain('GitPolestar')
  })

  it('새 탭 screen: a folder that is not a repository → its name · 「git init」 → a tab on main, nothing committed, its files in the commit panel', async () => {
    await page.locator('.recent button.gone').click()
    const band = page.getByRole('alert', { name: 'git 저장소 아님 · GitPolestar' })
    await band.waitFor({ timeout: 5000 })
    expect(await band.locator('.obt').textContent()).toBe('GitPolestar')
    await band.getByRole('button', { name: '다른 폴더' }).waitFor()
    expect(existsSync(join(plain, '.git'))).toBe(false)
    await band.getByRole('button', { name: 'git init' }).click()
    await expect.poll(() => selected(), { timeout: 10000 }).toBe('GitPolestar')
    expect(git(plain, 'symbolic-ref', 'HEAD')).toBe('refs/heads/main')
    expect(() => git(plain, 'rev-parse', '--verify', 'HEAD')).toThrow()
    expect(existsSync(join(plain, 'package.json'))).toBe(true)
    await page.getByLabel('커밋 요약').waitFor({ timeout: 10000 })
    await page.getByText('package.json').first().waitFor({ timeout: 5000 })
    expect(await band.count()).toBe(0)
  })

  it('repository tab: the band shows there too → 「git init」 · inside a repository → 「상위 저장소 열기」, no init', async () => {
    const other = join(tmp, 'notes')
    mkdirSync(other)
    await menu({ type: 'open-path', path: other })
    const band = page.getByRole('alert', { name: 'git 저장소 아님 · notes' })
    await band.waitFor({ timeout: 5000 })
    expect(await selected()).toBe('GitPolestar')
    expect(settings().recent).not.toContain(other)
    await band.getByRole('button', { name: 'git init' }).click()
    await expect.poll(() => selected(), { timeout: 10000 }).toBe('notes')
    expect(existsSync(join(other, '.git'))).toBe(true)
    await menu({ type: 'close-tab' })
    await expect.poll(() => selected()).toBe('GitPolestar')

    const sub = join(repos[2], 'src', 'api')
    mkdirSync(sub, { recursive: true })
    await menu({ type: 'open-path', path: sub })
    const inside = page.getByRole('alert', { name: 'mail-kit/src/api' })
    await inside.waitFor({ timeout: 5000 })
    expect(await selected()).toBe('GitPolestar')
    expect(await inside.getByRole('button', { name: 'git init' }).count()).toBe(0)
    await inside.getByRole('button', { name: '상위 저장소 열기' }).click()
    await expect.poll(() => selected(), { timeout: 10000 }).toBe('mail-kit')
    expect(existsSync(join(sub, '.git'))).toBe(false)
  })

  it('⌘W closes · ⌘⇧T opens it again · ⌘⇧[ ⌘⇧] step · the last ⌘W leaves the 새 탭 screen', async () => {
    expect(await tabNames()).toEqual(['shop-web', 'coupon-lab', 'GitPolestar', 'mail-kit'])
    await menu({ type: 'close-tab' })
    await expect.poll(() => tabNames()).toEqual(['shop-web', 'coupon-lab', 'GitPolestar'])
    await menu({ type: 'reopen-tab' })
    await expect.poll(() => tabNames()).toEqual(['shop-web', 'coupon-lab', 'GitPolestar', 'mail-kit'])
    expect(await selected()).toBe('mail-kit')
    await menu({ type: 'tab-step', dir: 1 })
    await expect.poll(() => selected()).toBe('shop-web')
    await menu({ type: 'tab-step', dir: -1 })
    await expect.poll(() => selected()).toBe('mail-kit')
    await menu({ type: 'tab', index: 1 })
    await expect.poll(() => selected()).toBe('coupon-lab')
  })

  it('middle click closes · right click 「다른 탭 닫기」 · drag reorders · the order survives a restart', async () => {
    const tab = (n: string) => page.getByRole('tablist', { name: '탭' }).getByRole('tab', { name: n })
    await tab('GitPolestar').click({ button: 'middle' })
    await expect.poll(() => tabNames()).toEqual(['shop-web', 'coupon-lab', 'mail-kit'])
    // HTML5 drag, dispatched in the page (Playwright's mouse drag is timing-dependent in Electron).
    await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('[role=tablist] [role=tab]')] as HTMLElement[]
      const by = (n: string) => tabs.find((t) => t.textContent?.trim() === n)!
      const dt = new DataTransfer()
      const fire = (el: HTMLElement, type: string) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }))
      fire(by('mail-kit'), 'dragstart')
      return new Promise<void>((r) =>
        requestAnimationFrame(() => {
          fire(by('shop-web'), 'dragover')
          fire(by('shop-web'), 'drop')
          fire(by('mail-kit'), 'dragend')
          r()
        })
      )
    })
    await expect.poll(() => tabNames(), { timeout: 5000 }).toEqual(['mail-kit', 'shop-web', 'coupon-lab'])
    await expect.poll(() => settings().openTabs.map((p: string) => p.split('/').pop())).toEqual(['mail-kit', 'shop-web', 'coupon-lab'])
    await tab('shop-web').getByRole('button', { name: 'shop-web', exact: true }).click()
    await expect.poll(() => selected()).toBe('shop-web')
    await app!.close()
    app = undefined
    ;({ app, page } = await launch(profile))
    await page.getByText('chore: shop-web 시작').first().waitFor({ timeout: 20000 })
    expect(await tabNames()).toEqual(['mail-kit', 'shop-web', 'coupon-lab'])
    expect(await selected()).toBe('shop-web')
    await pickMenu(app, '다른 탭 닫기', () => tab('shop-web').click({ button: 'right' }))
    await expect.poll(() => tabNames()).toEqual(['shop-web'])
  }, 60000)

  it('many tabs on a narrow window: they shrink, then go to ⌄ — the active one always stays', async () => {
    for (const r of repos.slice(1)) {
      await menu({ type: 'open-path', path: r })
      await expect.poll(() => selected(), { timeout: 15000 }).toBe(r.split('/').pop())
    }
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 600))
    const list = page.getByRole('button', { name: '탭 목록' })
    await list.waitFor({ timeout: 5000 })
    const shown = await tabNames()
    expect(shown.length).toBeLessThan(repos.length)
    expect(shown).toContain('r9')
    // Nothing spills over the window: the strip ends before the gear.
    const strip = await page.getByRole('tablist', { name: '탭' }).boundingBox()
    const gear = await page.getByRole('button', { name: '설정' }).boundingBox()
    expect(strip!.x + strip!.width).toBeLessThanOrEqual(gear!.x)
    // Wider again: tabs come back out of ⌄ (it measures from the start).
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 820))
    await expect.poll(() => tabNames().then((x) => x.length), { timeout: 5000 }).toBeGreaterThan(shown.length)
    await menu({ type: 'close-tab' })
    await menu({ type: 'close-tab' })
    await menu({ type: 'close-tab' })
    await expect.poll(() => list.count(), { timeout: 5000 }).toBe(0)
  }, 60000)
})

