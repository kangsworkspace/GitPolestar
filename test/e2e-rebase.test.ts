import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, pickMenu } from './helpers/electron'
import { fakeGh, SAMPLE_PRS, type FakeGh } from './helpers/fakeGh'

// M4b through the built app (needs `npm run build:js`), in a throwaway repo + bare origin, with the
// fake gh (⛔ never the real one):
//   PR section lists the fake's PRs → commit menu 「여기서부터 다시 정리…」 → squash one commit →
//   다시 정리 시작 → confirm → git did it, no editor → Undo puts it back.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — interactive rebase (Playwright)', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page
  let gh: FakeGh

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-rb-'))
    repo = join(tmp, 'shop-web')
    const origin = join(tmp, 'origin.git')
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin)
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const add = (file: string, text: string, msg: string) => {
      writeFileSync(join(repo, file), text)
      git(repo, 'add', '--', file)
      git(repo, 'commit', '-q', '-m', msg)
    }
    add('README.md', '# shop-web\n', 'chore: 시작')
    git(repo, 'remote', 'add', 'origin', origin)
    git(repo, 'push', '-q', '-u', 'origin', 'main')
    git(repo, 'branch', 'feature/refund')
    add('refund.ts', 'export const refund = 1\n', 'feat: 환불 API')
    add('reason.ts', 'export const reason = 1\n', 'feat: 사유 저장')
    add('calc.ts', 'export const calc = 1\n', 'refactor: 계산 분리')

    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo }))
    gh = fakeGh()
    gh.set('prs.json', SAMPLE_PRS)
    ;({ app, page } = await launch(profile, {}, gh))
    await page.getByText('refactor: 계산 분리').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('PR section shows the (fake) gh list', async () => {
    const prs = page.getByRole('region', { name: 'PR' })
    await expect.poll(async () => (await prs.textContent()) ?? '', { timeout: 10000 }).toContain('#42')
    expect(await prs.textContent()).toContain('환불 요청 API')
    // Only the fake was called: auth status, pr list (+ the account's own look, 계정 12-14:
    // auth status --hostname github.com · api user — read once when the window starts).
    const calls = gh.calls()
    const account = calls.filter((c) => c.includes('--hostname') || c.join(' ') === 'api user')
    expect(calls.filter((c) => !account.includes(c)).map((c) => c.slice(0, 2).join(' '))).toEqual(['auth status', 'pr list'])
    expect(account.map((c) => c.slice(0, 2).join(' ')).sort()).toEqual(['api user', 'auth status'])
  })

  it('the numbers on the toolbar (Push 3, PR #42) cover neither their icon nor a divider', async () => {
    const boxes = () =>
      page.evaluate(() => {
        const box = (e: Element) => e.getBoundingClientRect()
        const lines = [...document.querySelectorAll('.tools .tsep')].map(box)
        return [...document.querySelectorAll('.tools .tb .bd')].map((e) => {
          const b = box(e)
          const icon = box(e.closest('.tb')!.querySelector('.ic')!)
          return { text: e.textContent, onIcon: icon.right - b.left > icon.width / 5, onLine: lines.some((l) => l.left < b.right && l.right > b.left) }
        })
      })
    const clear = (text: string) => ({ text, onIcon: false, onLine: false })
    await expect.poll(boxes, { timeout: 10000 }).toEqual([clear('3')])
    git(repo, 'switch', '-q', 'feature/refund')
    await expect.poll(boxes, { timeout: 10000 }).toEqual([clear('#42')])
    git(repo, 'switch', '-q', 'main')
    await expect.poll(boxes, { timeout: 10000 }).toEqual([clear('3')])
  }, 40000)

  it('squash from the commit menu → confirm → one commit fewer → Undo', async () => {
    const before = git(repo, 'rev-parse', 'HEAD')
    await pickMenu(app, '여기부터 커밋 정리 (rebase -i)', () => page.getByText('feat: 환불 API', { exact: true }).first().click({ button: 'right' }))
    const list = page.getByRole('list', { name: '정리할 커밋' })
    await list.waitFor({ timeout: 10000 })
    expect(await list.getByRole('listitem').count()).toBe(3)

    await page.getByRole('radiogroup', { name: 'feat: 사유 저장 동작' }).getByRole('radio', { name: 'squash' }).click()
    const todo = page.getByLabel('todo')
    await expect.poll(async () => (await todo.textContent()) ?? '', { timeout: 5000 }).toMatch(/^pick \w+ feat: 환불 API\nsquash \w+ feat: 사유 저장\npick \w+ refactor: 계산 분리/)

    await page.getByRole('button', { name: '커밋 정리…', exact: true }).click()
    const confirm = page.getByRole('alertdialog', { name: '커밋 정리 확인' })
    await confirm.waitFor({ timeout: 10000 })
    expect(await confirm.textContent()).toContain('git rebase -i --no-autosquash')
    await confirm.getByRole('button', { name: '커밋 정리', exact: true }).click()

    await expect.poll(() => git(repo, 'log', '--format=%s', 'main'), { timeout: 15000 }).toBe('refactor: 계산 분리\nfeat: 환불 API\nchore: 시작')
    const squashed = git(repo, 'log', '-1', '--format=%B', 'HEAD~1')
    expect(squashed).toContain('feat: 환불 API')
    expect(squashed).toContain('feat: 사유 저장')
    expect(git(repo, 'ls-files', 'reason.ts')).toBe('reason.ts')
    // The view closed; the graph shows the new history.
    await expect.poll(() => list.count(), { timeout: 10000 }).toBe(0)
    await expect.poll(() => page.getByText('feat: 사유 저장', { exact: true }).count(), { timeout: 10000 }).toBe(0)

    // Undo → band → 되돌리기: back to before the rebase.
    const undo = page.getByRole('button', { name: '실행 취소 (Undo)', exact: true })
    await expect.poll(() => undo.getAttribute('aria-disabled'), { timeout: 10000 }).toBe('false')
    await undo.click()
    const band = page.getByRole('alertdialog', { name: '실행 취소' })
    await band.waitFor({ timeout: 10000 })
    expect(await band.textContent()).toContain('커밋 정리')
    await band.getByRole('button', { name: '실행 취소' }).click()
    await expect.poll(() => git(repo, 'rev-parse', 'HEAD'), { timeout: 10000 }).toBe(before)
  }, 90000)
})
