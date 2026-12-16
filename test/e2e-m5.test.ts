import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// M5 through the built app (needs `npm run build:js`), in a throwaway repo:
//   ⌘K finds a commit by message and a file, keyboard only · a narrow window moves buttons into
//   「…」 instead of cutting 「터미널」 off · dragging a label onto the current branch's label:
//   the target shakes when they'd collide, the menu offers Merge (default) / Rebase, Merge merges ·
//   the menu bar menu · 설정 › 일반 shows the git it runs.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — M5 (⌘K · 툴바 넘침 · 끌어 놓기 · 메뉴 막대 · 설정)', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-m5-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const add = (file: string, text: string, msg: string) => {
      writeFileSync(join(repo, file), text)
      git(repo, 'add', '--', file)
      git(repo, 'commit', '-q', '-m', msg)
    }
    add('pay.ts', 'export const pay = 1\n', 'chore: 시작')
    git(repo, 'switch', '-q', '-c', 'feature/mail')
    add('mail.ts', 'export const mail = 1\n', 'feat: 메일')
    git(repo, 'switch', '-q', 'main')
    git(repo, 'switch', '-q', '-c', 'feature/refund')
    add('pay.ts', 'export const pay = 2\n', 'feat: 환불')
    git(repo, 'switch', '-q', 'main')
    add('pay.ts', 'export const pay = 3\n', 'fix: 결제')
    git(repo, 'switch', '-q', 'feature/refund')

    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo }))
    ;({ app, page } = await launch(profile))
    await page.getByText('feat: 환불').first().waitFor({ timeout: 20000 })
    // feature/refund and main both change pay.ts: the 충돌 예상 band comes, a little later, and pushes the
    // graph down. Wait for it so no test aims at a label that is about to move.
    await page.getByText(/충돌 예상/).first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  const menu = (action: object) => app.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows()[0].webContents.send('menu', a), action)

  it('⌘K: a commit by its message, chosen with the keyboard', async () => {
    await menu({ type: 'find' })
    const box = page.getByRole('dialog', { name: '찾기' })
    await box.waitFor({ timeout: 5000 })
    await page.keyboard.type('결제')
    const list = box.getByRole('listbox')
    await expect.poll(() => list.textContent(), { timeout: 5000 }).toContain('fix: 결제')
    // The first row is picked already; ↓ ↑ move, ↵ chooses.
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    expect(await box.locator('[aria-selected="true"]').textContent()).toContain('fix: 결제')
    await page.keyboard.press('Enter')
    await expect.poll(() => box.count(), { timeout: 3000 }).toBe(0)
    await expect.poll(() => page.locator('.detail .dsum').textContent(), { timeout: 5000 }).toBe('fix: 결제')
  })

  it('⌘K: a file → the last commit that touched it and its diff; Esc closes', async () => {
    await menu({ type: 'find' })
    const box = page.getByRole('dialog', { name: '찾기' })
    await box.waitFor({ timeout: 5000 })
    // Files of the checkout (feature/refund): pay.ts was last changed by 「feat: 환불」.
    await page.keyboard.type('pay.ts')
    await expect.poll(() => box.locator('[aria-selected="true"]').textContent(), { timeout: 5000 }).toContain('pay.ts')
    await page.keyboard.press('Enter')
    await expect.poll(() => page.locator('.detail .dsum').textContent(), { timeout: 5000 }).toBe('feat: 환불')
    await expect.poll(() => page.locator('.dfh .dfp').first().textContent(), { timeout: 5000 }).toBe('pay.ts')
    await menu({ type: 'find' })
    await box.waitFor({ timeout: 5000 })
    await page.keyboard.type('Fetch')
    expect(await box.locator('[data-kind="command"]').count()).toBeGreaterThan(0)
    await page.keyboard.press('Escape')
    await expect.poll(() => box.count(), { timeout: 3000 }).toBe(0)
  })

  it('a narrow window moves buttons into 「…」 — 터미널 is never cut off', async () => {
    const tools = page.locator('.tools')
    const inside = async () => {
      const bar = (await tools.boundingBox())!
      const boxes = await tools.locator('.tb').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right))
      return boxes.every((r) => r <= bar.x + bar.width + 1)
    }
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 700))
    await expect.poll(() => page.locator('.tb-more').count(), { timeout: 5000 }).toBe(1)
    await expect.poll(inside, { timeout: 5000 }).toBe(true)
    // 새로고침 leaves first; Fetch · Pull · Push · Undo stay. No remote here: Push's place is the longer 「GitHub에 올리기」.
    expect(await tools.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).count()).toBe(0)
    for (const name of ['원격 확인 (Fetch)', '내려받기 (Pull)', 'GitHub에 올리기', '실행 취소 (Undo)']) expect(await tools.getByRole('button', { name, exact: true }).count()).toBe(1)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(760, 600))
    await expect.poll(inside, { timeout: 5000 }).toBe(true)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1500, 820))
    await expect.poll(() => page.locator('.tb-more').count(), { timeout: 5000 }).toBe(0)
    expect(await tools.getByRole('button', { name: '터미널' }).count()).toBe(1)
  })

  const chip = (name: string) => page.locator('[role=option] .chip', { has: page.locator(`.nm:text-is("${name}")`) }).first()

  /** Drag `from` over `to` by hand (HTML5 drag): returns the target's data-drop while over it, then drops. */
  async function drag(from: string, to: string): Promise<string | null> {
    const a = (await chip(from).boundingBox())!
    let b = (await chip(to).boundingBox())!
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2 + 8, { steps: 4 })
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 })
    let state: string | null = null
    for (let i = 0; i < 30; i++) {
      // A band can arrive late (충돌 예상 after a checkout) and push the graph down: aim again each step.
      b = (await chip(to).boundingBox()) ?? b
      await page.mouse.move(b.x + b.width / 2 + (i % 2), b.y + b.height / 2)
      state = await chip(to).getAttribute('data-drop')
      if (state === 'clash' || (state === 'ok' && i > 10)) break
      await new Promise((r) => setTimeout(r, 100))
    }
    await page.mouse.up()
    return state
  }

  it('drag main onto the current branch: the target shakes (they collide), menu = Merge · Rebase', async () => {
    expect(await drag('main', 'feature/refund')).toBe('clash')
    const m = page.getByRole('menu')
    await m.waitFor({ timeout: 5000 })
    expect(await m.textContent()).toContain('파일 1')
    // Merge is first and focused: ↵ would merge.
    expect(await page.evaluate(() => document.activeElement?.textContent)).toContain('Merge')
    expect(await m.getByRole('menuitem').allTextContents()).toEqual([expect.stringContaining('Merge'), expect.stringContaining('Rebase')])
    await page.keyboard.press('Escape')
    await expect.poll(() => m.count(), { timeout: 3000 }).toBe(0)
    expect(git(repo, 'status', '--porcelain')).toBe('')
  })

  it('drag feature/mail onto the current branch → Merge merges (two parents), the label glows', async () => {
    const before = git(repo, 'rev-parse', 'HEAD')
    await chip('feature/mail').dragTo(chip('feature/refund'))
    const m = page.getByRole('menu')
    await m.waitFor({ timeout: 5000 })
    await m.getByRole('menuitem', { name: /Merge/ }).click()
    await expect.poll(() => git(repo, 'rev-parse', 'HEAD'), { timeout: 10000 }).not.toBe(before)
    expect(git(repo, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ')).toHaveLength(3)
    expect(git(repo, 'branch', '--show-current')).toBe('feature/refund')
  })

  it('menu bar: 최근 저장소 · Fetch · 앱 열기', async () => {
    const labels = await app.evaluate(() => {
      const t = (globalThis as { __tailTray?: { items(): { label?: string }[] } }).__tailTray
      return t ? t.items().map((i) => i.label ?? '—') : null
    })
    expect(labels).toEqual(['shop-web', '—', '원격 확인 (Fetch)', '—', 'GitPolestar 열기', '종료'])
    // The icon is really in the menu bar (the frames were made from the template PNG).
    const frame = await app.evaluate(() => (globalThis as { __tailTray?: { frameNow(): string | null } }).__tailTray?.frameNow() ?? null)
    expect(frame).toBe('plain')
  })

  it('설정 › 일반: the git it runs, and the app default auto fetch', async () => {
    await menu({ type: 'settings' })
    const sheet = page.getByRole('dialog', { name: '설정' })
    await sheet.waitFor({ timeout: 5000 })
    await sheet.getByRole('button', { name: '일반' }).click()
    await expect.poll(() => sheet.getByTestId('git-version').textContent(), { timeout: 5000 }).toMatch(/^git version/)
    await sheet.getByRole('radiogroup', { name: '앱 기본 자동 원격 확인' }).getByRole('radio', { name: '15분' }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { tail: { getSettings(): Promise<{ autoFetchMinutes: number }> } }).tail.getSettings().then((s) => s.autoFetchMinutes)), { timeout: 3000 }).toBe(15)
    await page.keyboard.press('Escape')
  })
})
