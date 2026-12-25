import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { setLang, t, type Lang } from '../src/shared/i18n'
import { git, launch, MAIN, pickMenu, writesDone } from './helpers/electron'

// Stash · Pop through the built app (needs `npm run build:js`): one click stashes · the typed summary names
// it · message band · the stash row, its files (new ones too) and diff · right click everywhere a stash or an
// uncommitted file is · Undo · hiding · a pop with conflicts until the stash is dropped.
// TAIL_SHOTS=<dir> also keeps screenshots, TAIL_THEME=<id> the theme, TAIL_STASH_LANG=en the language.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'
const lang = (process.env.TAIL_STASH_LANG ?? 'ko') as Lang

describe.skipIf(!run)('Electron flow — 임시 보관 · 꺼내기', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page
  const put = (f: string, text: string) => writeFileSync(join(repo, f), text)
  const list = () => git(repo, 'stash', 'list').split('\n').filter(Boolean).map((l) => l.replace(/^stash@\{\d+\}: /, ''))
  const status = () => git(repo, 'status', '--porcelain').split('\n').map((l) => l.trim()).filter(Boolean)
  const tool = (key: 'toolbar.stash' | 'toolbar.pop' | 'toolbar.undo' | 'toolbar.reload') => page.locator('.tools').getByRole('button', { name: t(key), exact: true })
  /** Pop opens the list with the newest chosen; Enter takes it out. */
  const popNewest = async () => {
    await tool('toolbar.pop').click()
    await expect.poll(() => page.locator('.popi.on').evaluate((e) => e === document.activeElement).catch(() => false), { timeout: 5000 }).toBe(true)
    await page.keyboard.press('Enter')
  }
  const rows = () => page.locator('[role=option].st')
  const side = () => page.locator('section.sg[data-group="stash"] .si')
  const panel = () => page.getByRole('complementary', { name: t('commit.panel') })
  const file = (name: string) => page.locator('.detail .fl li', { hasText: name })
  const strip = () => page.locator('.strip').first()
  const shot = async (name: string) => {
    if (!process.env.TAIL_SHOTS) return
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }
  /** Wait until the window has read the files again. */
  const refresh = async (n: number) => {
    await tool('toolbar.reload').click()
    await expect.poll(() => page.locator('.wstrip').textContent().catch(() => ''), { timeout: 10000 }).toContain(t('work.changed', { n }))
  }

  beforeAll(async () => {
    setLang(lang)
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-stash-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const add = (f: string, text: string, msg: string) => {
      put(f, text)
      git(repo, 'add', '.')
      git(repo, 'commit', '-q', '-m', msg)
    }
    add('cart.ts', 'export const cart = 1\n', 'chore: start')
    add('pay.ts', 'export const pay = 1\n', 'feat: pay')
    add('mail.ts', 'export const mail = 1\n', 'feat: mail')
    put('cart.ts', 'export const cart = 2\n')
    put('coupon.ts', 'export const coupon = 1\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) }))
    ;({ app, page } = await launch(profile, { TAIL_LANG: lang }))
    await page.getByText('feat: mail').first().waitFor({ timeout: 20000 })
    await page.locator('.wstrip').waitFor({ timeout: 10000 })
  }, 60000)

  afterAll(async () => {
    setLang('ko')
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('Stash: one click, nothing asked — the row hangs on its commit under git’s own name', async () => {
    await tool('toolbar.stash').click()
    await expect.poll(list, { timeout: 10000 }).toEqual([expect.stringMatching(/^WIP on main: [0-9a-f]{7,} feat: mail$/)])
    await writesDone(page, repo)
    expect(status()).toEqual([])
    await expect.poll(() => rows().count(), { timeout: 10000 }).toBe(1)
    expect(await rows().locator('.mt').textContent()).toMatch(/^WIP on main: /)
    expect(await page.locator('.strip').count()).toBe(0)
  })

  it('its files are listed, the new one too, and each opens its diff', async () => {
    await rows().click()
    await expect.poll(() => page.locator('.detail .fl li').count(), { timeout: 10000 }).toBe(2)
    await file('coupon.ts').click()
    await expect.poll(() => page.locator('.detail .dft').textContent().catch(() => ''), { timeout: 10000 }).toContain('export const coupon = 1')
    await shot('01-stash-row')
    await file('coupon.ts').click()
  })

  it('Undo takes it out again; Pop does too, and shows the uncommitted files', async () => {
    await tool('toolbar.undo').click()
    await page.getByRole('button', { name: t('band.undo.do') }).last().click()
    await expect.poll(list, { timeout: 10000 }).toEqual([])
    await tool('toolbar.stash').click()
    await expect.poll(() => list().length, { timeout: 10000 }).toBe(1)
    await expect.poll(() => tool('toolbar.pop').getAttribute('data-tip-note'), { timeout: 10000 }).toContain('WIP on main:')
    await page.locator('[role=option]', { hasText: 'feat: pay' }).click()
    await popNewest()
    await expect.poll(list, { timeout: 10000 }).toEqual([])
    await panel().waitFor({ timeout: 10000 })
    expect(status()).toEqual(['M cart.ts', '?? coupon.ts'])
  })

  it('a summary already typed names it, and is gone from the box', async () => {
    await page.locator('#commit-summary').fill('refund try')
    await panel().getByRole('button', { name: t('stash.do'), exact: true }).click()
    await expect.poll(list, { timeout: 10000 }).toEqual(['On main: refund try'])
    await writesDone(page, repo)
    put('pay.ts', 'export const pay = 2\n')
    await refresh(1)
    await page.locator('.wstrip').click()
    expect(await page.locator('#commit-summary').inputValue()).toBe('')
  })

  it('right click on the uncommitted row → with a message; new files can stay', async () => {
    put('memo.ts', 'memo\n')
    await refresh(2)
    await pickMenu(app, t('stash.menu.message'), () => page.locator('[role=option].wip').click({ button: 'right' }))
    const box = strip().getByRole('textbox')
    await box.waitFor({ timeout: 5000 })
    expect(await box.getAttribute('placeholder')).toMatch(/^WIP on main: /)
    await box.fill('pay rounding')
    await shot('02-message')
    await strip().getByRole('checkbox').uncheck()
    expect(await strip().locator('.cmdp').textContent()).toBe("git stash push -m 'pay rounding'")
    await page.keyboard.press('Enter')
    await expect.poll(list, { timeout: 10000 }).toEqual(['On main: pay rounding', 'On main: refund try'])
    await writesDone(page, repo)
    expect(status()).toEqual(['?? memo.ts'])
  })

  it('two picked files: ⌘ click, right click; a staged one besides them stays staged', async () => {
    put('cart.ts', 'export const cart = 3\n')
    put('mail.ts', 'export const mail = 3\n')
    git(repo, 'add', 'mail.ts')
    await refresh(3)
    await page.locator('.wstrip').click()
    await file('cart.ts').click({ modifiers: ['Meta'] })
    await file('memo.ts').click({ modifiers: ['Meta'] })
    expect(await page.locator('.cpanel li.pick').count()).toBe(2)
    await shot('03-picked')
    await pickMenu(app, t('stash.menu.files', { what: t('common.files', { n: 2 }) }), () => file('memo.ts').click({ button: 'right' }))
    await expect.poll(() => list()[0], { timeout: 10000 }).toBe('On main: cart.ts +1')
    await expect.poll(status, { timeout: 10000 }).toEqual(['M  mail.ts'])
    await writesDone(page, repo)
    expect(git(repo, 'show', '--format=', '--name-only', '--diff-merges=first-parent', 'stash@{0}')).toBe('cart.ts')
    git(repo, 'reset', '-q', '--hard')
    await tool('toolbar.reload').click()
    await expect.poll(() => page.locator('.wstrip').count(), { timeout: 10000 }).toBe(0)
  })

  it('sidebar: a new message keeps the order; Esc leaves it', async () => {
    await expect.poll(() => side().count(), { timeout: 10000 }).toBe(3)
    await pickMenu(app, t('stash.menu.rename'), () => side().nth(1).click({ button: 'right' }))
    const box = strip().getByRole('textbox')
    await box.waitFor({ timeout: 5000 })
    expect(await box.inputValue()).toBe('pay rounding')
    await box.press('Escape')
    await expect.poll(() => page.locator('.strip').count()).toBe(0)
    await pickMenu(app, t('stash.menu.rename'), () => side().nth(1).click({ button: 'right' }))
    await box.fill('pay: round up')
    await shot('04-rename')
    await page.keyboard.press('Enter')
    await expect.poll(list, { timeout: 10000 }).toEqual(['On main: cart.ts +1', 'On main: pay: round up', 'On main: refund try'])
    await expect.poll(() => side().nth(1).locator('.nm').textContent(), { timeout: 10000 }).toBe('pay: round up')
  })

  it('one file of a stash, by its button', async () => {
    await side().nth(2).click()
    await file('coupon.ts').waitFor({ timeout: 10000 })
    await file('coupon.ts').hover()
    await shot('05-stash-detail')
    await file('coupon.ts').getByRole('button', { name: t('stash.applyFile', { path: 'coupon.ts' }) }).click()
    await expect.poll(status, { timeout: 10000 }).toEqual(['?? coupon.ts'])
    await writesDone(page, repo)
    expect(list()).toHaveLength(3)
    rmSync(join(repo, 'coupon.ts'))
    await tool('toolbar.reload').click()
    await expect.poll(() => page.locator('.wstrip').count(), { timeout: 10000 }).toBe(0)
  })

  it('hidden from the graph, still in the sidebar, still opens', async () => {
    await expect.poll(() => rows().count(), { timeout: 10000 }).toBe(3)
    await pickMenu(app, t('stash.menu.hide'), () => side().nth(0).click({ button: 'right' }))
    await expect.poll(() => rows().count(), { timeout: 10000 }).toBe(2)
    await side().nth(0).click()
    await expect.poll(() => page.locator('.detail .cph b').textContent(), { timeout: 10000 }).toBe('cart.ts +1')
    await shot('06-hidden')
    await pickMenu(app, t('stash.menu.showAll'), () => page.locator('section.sg[data-group="stash"] .sgb').click({ button: 'right' }))
    await expect.poll(() => rows().count(), { timeout: 10000 }).toBe(3)
  })

  it('delete asks with its name, and Undo brings it back', async () => {
    await pickMenu(app, t('stash.menu.drop'), () => rows().first().click({ button: 'right' }))
    const ask = page.getByRole('alertdialog', { name: t('common.confirm') })
    await ask.waitFor({ timeout: 5000 })
    expect(await ask.textContent()).toContain('cart.ts +1')
    await shot('07-drop')
    await ask.locator('button.danger').click()
    await expect.poll(() => list().length, { timeout: 10000 }).toBe(2)
    await tool('toolbar.undo').click()
    await page.getByRole('button', { name: t('band.undo.do') }).last().click()
    await expect.poll(() => list()[0], { timeout: 10000 }).toBe('On main: cart.ts +1')
  })

  it('a branch from a stash', async () => {
    await expect.poll(() => side().nth(2).locator('.nm').textContent(), { timeout: 10000 }).toBe('refund try')
    await pickMenu(app, t('stash.menu.branch', { why: '' }), () => side().nth(2).click({ button: 'right' }))
    const box = strip().getByRole('textbox')
    await box.fill('main')
    await strip().getByText(t('band.input.exists')).waitFor({ timeout: 5000 })
    await box.fill('feature/refund')
    await shot('08-branch')
    await page.keyboard.press('Enter')
    await expect.poll(() => git(repo, 'branch', '--show-current'), { timeout: 10000 }).toBe('feature/refund')
    await expect.poll(status, { timeout: 10000 }).toEqual(['M cart.ts', '?? coupon.ts'])
    await writesDone(page, repo)
    expect(list()).toHaveLength(2)
    await panel().waitFor({ timeout: 10000 })
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'feat: refund')
    await tool('toolbar.reload').click() // right after a write of its own the watcher rests
    await expect.poll(() => page.locator('[role=option]', { hasText: 'feat: refund' }).count(), { timeout: 10000 }).toBe(1)
  })

  it('Pop over a file that is in the way → stash that and pop the one asked for', async () => {
    await expect.poll(() => page.locator('.wstrip').count(), { timeout: 10000 }).toBe(0)
    git(repo, 'stash', 'drop', '-q', 'stash@{0}')
    put('pay.ts', 'export const pay = 9\n')
    await refresh(1)
    await expect.poll(() => side().count(), { timeout: 10000 }).toBe(1)
    await popNewest()
    await strip().getByRole('button', { name: t('band.fail.stashRetry') }).click({ timeout: 10000 })
    await expect.poll(() => readFileSync(join(repo, 'pay.ts'), 'utf8'), { timeout: 10000 }).toBe('export const pay = 2\n')
    await writesDone(page, repo)
    expect(list()).toHaveLength(1)
    expect(list()[0]).not.toContain('round up')
  })

  it('Pop with conflicts: the conflict band; resolved → 「still there」 → dropped', async () => {
    git(repo, 'commit', '-q', '-am', 'fix: pay')
    await tool('toolbar.reload').click()
    await expect.poll(() => page.locator('[role=option]', { hasText: 'fix: pay' }).count(), { timeout: 10000 }).toBe(1)
    await expect.poll(() => page.locator('.wstrip').count(), { timeout: 10000 }).toBe(0)
    await popNewest()
    await page.locator('.cfband').waitFor({ timeout: 10000 })
    expect(await page.locator('.cfband').textContent()).toContain('stash@{0}')
    await expect.poll(() => tool('toolbar.pop').isDisabled(), { timeout: 10000 }).toBe(true)
    await shot('09-conflict')
    put('pay.ts', 'export const pay = 10\n')
    git(repo, 'add', 'pay.ts')
    await tool('toolbar.reload').click()
    const left = page.getByRole('alertdialog', { name: t('stash.left.title', { ref: 'stash@{0}' }) })
    await left.waitFor({ timeout: 15000 })
    await shot('10-left')
    await left.getByRole('button', { name: t('stash.left.drop') }).click()
    await expect.poll(list, { timeout: 10000 }).toEqual([])
    expect(status()).toEqual(['M  pay.ts'])
  })
})
