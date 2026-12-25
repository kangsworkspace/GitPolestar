// 드래그로 병합: the star at a branch's tip is dragged to another branch's. A line follows the pointer, snaps
// to the star it would join, stays while the menu is open, and the merge goes the way it was dragged.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { git, launch, writesDone } from './helpers/electron'

describe('드래그로 병합', () => {
  let tmp: string
  let repo: string
  let app: ElectronApplication
  let page: Page

  const start = async (settings: object = {}) => {
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, ...settings }))
    ;({ app, page } = await launch(profile))
    await page.getByText('feat: 메일').first().waitFor({ timeout: 20000 })
  }

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-drag-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const add = (file: string, text: string, msg: string) => {
      writeFileSync(join(repo, file), text)
      git(repo, 'add', '--', file)
      git(repo, 'commit', '-q', '-m', msg)
    }
    add('pay.ts', 'export const pay = 1\n', 'chore: 시작')
    const branch = (name: string, file: string, msg: string) => {
      git(repo, 'switch', '-q', '-c', name, 'main')
      add(file, `export const x = '${name}'\n`, msg)
    }
    branch('feature/mail', 'mail.ts', 'feat: 메일')
    branch('feature/coupon', 'coupon.ts', 'feat: 쿠폰')
    // Collides with feature/coupon, not with main.
    branch('feature/sale', 'coupon.ts', 'feat: 할인')
    git(repo, 'switch', '-q', 'main')
    add('main.ts', 'export const main = 1\n', 'chore: 메인')
  })

  afterEach(async () => {
    await app?.close().catch(() => undefined)
    rmSync(tmp, { recursive: true, force: true })
  })

  const row = (branch: string) => page.locator(`[role=option][data-hash="${git(repo, 'rev-parse', branch)}"]`)
  const star = (branch: string) => row(branch).locator('.grab')
  const line = () => page.locator('.joinl')
  const menu = () => page.getByRole('menu')
  const mid = async (branch: string) => {
    const b = (await star(branch).boundingBox())!
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }

  /** Hold `from`'s star and bring it over `to`'s, without letting go. → how the line looks there */
  async function hold(from: string, to: string, want: 'ok' | 'clash' = 'ok'): Promise<void> {
    const a = await mid(from)
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move(a.x + 6, a.y + 6, { steps: 4 })
    await expect
      .poll(
        async () => {
          const b = await mid(to)
          await page.mouse.move(b.x + 1, b.y)
          await page.mouse.move(b.x, b.y)
          return line().getAttribute('data-on')
        },
        { timeout: 8000 }
      )
      .toBe(want)
  }
  const pick = (name: RegExp) => menu().getByRole('menuitem', { name }).click()
  const parents = (rev: string) => git(repo, 'rev-list', '--parents', '-n', '1', rev).split(' ').slice(1)

  it('onto the current branch: the line follows, snaps, stays with the menu, and Merge makes the merge', async () => {
    await start()
    const [main, mail] = [git(repo, 'rev-parse', 'main'), git(repo, 'rev-parse', 'feature/mail')]
    const a = await mid('feature/mail')
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    // Away from any star: a loose line from the star to the pointer.
    await expect
      .poll(async () => {
        await page.mouse.move(a.x + 180, a.y + 4, { steps: 3 })
        await page.mouse.move(a.x + 182, a.y + 4)
        return line().getAttribute('data-on')
      }, { timeout: 5000 })
      .toBe('free')
    await page.mouse.up()
    await expect.poll(() => line().count(), { timeout: 3000 }).toBe(0)
    expect(await menu().count()).toBe(0)

    await hold('feature/mail', 'main')
    expect(await row('main').locator('.chip.head').getAttribute('data-drop')).toBe('ok')
    await page.mouse.up()
    await menu().waitFor({ timeout: 5000 })
    expect(await line().getAttribute('data-on')).toBe('ok')
    expect(await page.evaluate(() => document.activeElement?.textContent)).toContain('feature/mail → main')
    await page.keyboard.press('Enter')
    await expect.poll(() => parents('main'), { timeout: 10000 }).toEqual([main, mail])
    await expect.poll(() => line().count(), { timeout: 5000 }).toBe(0)
  }, 60000)

  it('onto a branch that is not checked out: goes there and merges; nothing else moves', async () => {
    await start()
    const [main, mail, coupon] = ['main', 'feature/mail', 'feature/coupon'].map((b) => git(repo, 'rev-parse', b))
    await hold('feature/mail', 'feature/coupon')
    await page.mouse.up()
    await pick(/feature\/mail → feature\/coupon/)
    await expect.poll(() => parents('feature/coupon'), { timeout: 10000 }).toEqual([coupon, mail])
    expect(git(repo, 'branch', '--show-current')).toBe('feature/coupon')
    expect(git(repo, 'rev-parse', 'main')).toBe(main)
    expect(git(repo, 'rev-parse', 'feature/mail')).toBe(mail)
  }, 60000)

  it('Undo after that takes the merge back; one step, as everywhere: it stays on the branch it went to', async () => {
    await start()
    const refs = git(repo, 'for-each-ref')
    await hold('feature/mail', 'feature/coupon')
    await page.mouse.up()
    await pick(/feature\/mail → feature\/coupon/)
    await expect.poll(() => parents('feature/coupon').length, { timeout: 10000 }).toBe(2)
    await writesDone(page, repo)
    const undo = page.locator('.tools').getByRole('button', { name: '실행 취소 (Undo)', exact: true })
    await expect.poll(() => undo.getAttribute('data-tip-note'), { timeout: 10000 }).toContain('병합')
    await undo.click()
    await page.getByRole('alertdialog').getByRole('button', { name: '실행 취소' }).click()
    await expect.poll(() => git(repo, 'for-each-ref'), { timeout: 10000 }).toBe(refs)
    expect(git(repo, 'branch', '--show-current')).toBe('feature/coupon')
    expect(git(repo, 'status', '--porcelain')).toBe('')
    await expect.poll(() => undo.isDisabled(), { timeout: 5000 }).toBe(true)
  }, 60000)

  it('from the current branch: the way it was dragged first, then the other way · Esc leaves all as it was', async () => {
    await start()
    const refs = git(repo, 'for-each-ref')
    await hold('main', 'feature/mail')
    await page.mouse.up()
    await menu().waitFor({ timeout: 5000 })
    expect(await menu().getByRole('menuitem').allTextContents()).toEqual([
      expect.stringContaining('main → feature/mail'),
      expect.stringContaining('feature/mail → main'),
      expect.stringContaining('Rebase')
    ])
    await page.keyboard.press('Escape')
    await expect.poll(async () => (await menu().count()) + (await line().count()), { timeout: 3000 }).toBe(0)
    expect(git(repo, 'for-each-ref')).toBe(refs)
    expect(git(repo, 'branch', '--show-current')).toBe('main')
  }, 60000)

  it('two branches that would collide: the line says so before letting go', async () => {
    await start()
    await hold('feature/sale', 'feature/coupon', 'clash')
    await page.mouse.up()
    await menu().waitFor({ timeout: 5000 })
    expect(await menu().textContent()).toContain('파일 1')
    await page.keyboard.press('Escape')
  }, 60000)

  it('uncommitted changes: asks as a switch does; 「stash 후 전환」 still merges', async () => {
    writeFileSync(join(repo, 'pay.ts'), 'export const pay = 2\n')
    await start()
    const [mail, coupon] = ['feature/mail', 'feature/coupon'].map((b) => git(repo, 'rev-parse', b))
    await hold('feature/mail', 'feature/coupon')
    await page.mouse.up()
    await pick(/feature\/mail → feature\/coupon/)
    const band = page.getByRole('alertdialog')
    await band.waitFor({ timeout: 5000 })
    expect(git(repo, 'branch', '--show-current')).toBe('main')
    await band.getByRole('button', { name: /Stash/i }).click()
    await expect.poll(() => parents('feature/coupon'), { timeout: 10000 }).toEqual([coupon, mail])
    await writesDone(page, repo)
    expect(git(repo, 'stash', 'list').split('\n')).toHaveLength(1)
  }, 60000)

  it('into a protected branch that is not checked out: asks before it is written', async () => {
    git(repo, 'switch', '-q', 'feature/mail')
    const real = git(repo, 'rev-parse', '--show-toplevel')
    await start({ repos: { [repo]: { protect: ['main'] }, [real]: { protect: ['main'] } } })
    const [main, coupon] = ['main', 'feature/coupon'].map((b) => git(repo, 'rev-parse', b))
    await hold('feature/coupon', 'main')
    await page.mouse.up()
    await pick(/feature\/coupon → main/)
    const band = page.getByRole('alertdialog')
    await band.waitFor({ timeout: 10000 })
    expect(git(repo, 'rev-parse', 'main')).toBe(main)
    await band.getByRole('button').first().click()
    await expect.poll(() => parents('main'), { timeout: 10000 }).toEqual([main, coupon])
  }, 60000)
})
