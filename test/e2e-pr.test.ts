import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, pickMenu } from './helpers/electron'
import { fakeGh, type FakeGh } from './helpers/fakeGh'

// PR through the built app (GitKraken 결, 12-16; needs `npm run build:js`), on scripts/pr-repo.mjs — ⛔ the fake
// gh and a local bare origin only:
//   목록 거르기 · #번호 누르면 열림 · 대화 · 파일 · 커밋 · 댓글 · 막힌 까닭 · 초안 해제 · 닫기 · 병합 + 원격 브랜치
//   지우기 · 끌어 놓기 · 우클릭으로 만들기 · 안 올린 브랜치는 먼저 올리기 · 포크 전환.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — PR', () => {
  let tmp = ''
  let repo = ''
  let gh: FakeGh
  let app: ElectronApplication
  let page: Page

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-pr-'))
    repo = execFileSync(process.execPath, ['scripts/pr-repo.mjs', tmp], { encoding: 'utf8' }).trim()
    gh = fakeGh(join(tmp, 'gh'))
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo }))
    ;({ app, page } = await launch(profile, {}, gh))
    await page.getByText('feat: search orders by name').first().waitFor({ timeout: 20000 })
    await list().getByText('Refund API').waitFor({ timeout: 10000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  const list = () => page.getByRole('region', { name: 'PR', exact: true })
  const items = () => list().locator('.si.pr')
  const view = (n: number) => page.getByRole('region', { name: `PR #${n}`, exact: true })
  const sheet = () => page.getByRole('dialog', { name: 'PR 만들기' })
  const chip = (name: string) => page.locator('[role=option] .chip', { has: page.locator(`.nm:text-is("${name}")`) }).first()
  /** The last `gh pr <verb>` */
  const last = (verb: string) => gh.calls().filter((c) => c[0] === 'pr' && c[1] === verb).at(-1)
  const gone = (l: { count(): Promise<number> }) => expect.poll(() => l.count(), { timeout: 10000 }).toBe(0)

  it('the list: how each stands, and 전체 · 내 PR · 리뷰 요청', async () => {
    expect(await items().count()).toBe(4)
    const marks = async (title: string) => items().filter({ hasText: title }).locator('[role=img]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))
    expect(await marks('Refund API')).toEqual(['검사 통과', '리뷰 승인'])
    expect(await marks('Resend receipts')).toEqual(['검사 실패', '리뷰 기다림'])
    expect(await items().filter({ hasText: 'Block duplicate' }).textContent()).toContain('초안')
    const pick = async (name: string) => list().getByRole('radio', { name: new RegExp(`^${name}`) }).click()
    await pick('내 PR')
    await expect.poll(() => items().allTextContents()).toEqual([expect.stringContaining('#42'), expect.stringContaining('#41')])
    await pick('리뷰 요청')
    await expect.poll(() => items().allTextContents()).toEqual([expect.stringContaining('#40')])
    await pick('전체')
    await expect.poll(() => items().count()).toBe(4)
  })

  it('#42 on its label opens it: conversation, files with diffs, commits; Esc goes back to the graph', async () => {
    await chip('feature/refund').getByRole('button', { name: 'PR #42 열기' }).click()
    const v = view(42)
    await v.getByText('Should a partial refund work too?').waitFor({ timeout: 10000 })
    expect(await v.getByRole('heading', { name: 'What' }).count()).toBe(1)
    expect(await v.getByText('src/api/refund.ts:2').count()).toBe(1)
    // My own PR: no verdict to give.
    expect(await v.getByRole('button', { name: '승인' }).count()).toBe(0)
    await v.getByRole('tab', { name: /바뀐 파일/ }).click()
    await v.getByRole('button', { name: /refund\.ts/ }).click()
    await expect.poll(() => v.locator('.dft').textContent(), { timeout: 5000 }).toContain('throw new Error("reason")')
    await v.getByRole('tab', { name: /^커밋/ }).click()
    expect(await v.locator('.pvcs li').count()).toBe(3)
    // A commit → the graph, on that commit.
    await v.getByRole('button', { name: /reason is required/ }).click()
    await gone(v)
    await expect.poll(() => page.locator('.detail .dsum').textContent(), { timeout: 5000 }).toBe('fix: reason is required')
    await items().filter({ hasText: '#42' }).click()
    await v.getByText('Should a partial refund work too?').waitFor({ timeout: 10000 })
    await page.keyboard.press('Escape')
    await gone(v)
    expect(await chip('feature/refund').count()).toBe(1)
  })

  it('a menu that shows something under the PR closes it: 「지금 작업과 비교」 from the sidebar', async () => {
    await items().filter({ hasText: '#42' }).click()
    await view(42).waitFor({ timeout: 10000 })
    await pickMenu(app, '지금 작업과 비교', () => page.locator('section.sg[data-group="local"] .si', { hasText: 'docs/readme' }).click({ button: 'right' }))
    await gone(view(42))
    await page.locator('.detail', { hasText: '작업 폴더' }).waitFor({ timeout: 10000 })
    await page.keyboard.press('Escape')
    await expect.poll(() => page.locator('.detail', { hasText: '작업 폴더' }).count(), { timeout: 10000 }).toBe(0)
  })

  it('a comment · a review on someone else’s PR', async () => {
    await items().filter({ hasText: '#40' }).click()
    const v = view(40)
    await v.getByText('검사 · 리뷰가 남음').waitFor({ timeout: 10000 })
    expect(await v.getByRole('button', { name: '병합 (Merge)…' }).isDisabled()).toBe(true)
    await v.getByRole('textbox', { name: '댓글 쓰기' }).fill('`receipt` "ok" $x')
    await v.getByRole('button', { name: '댓글', exact: true }).click()
    await expect.poll(() => last('comment')?.slice(0, 3)).toEqual(['pr', 'comment', '40'])
    await expect.poll(() => v.getByRole('textbox', { name: '댓글 쓰기' }).inputValue()).toBe('')
    expect(gh.body()).toBe('`receipt` "ok" $x')
    await v.getByRole('button', { name: '승인', exact: true }).click()
    await expect.poll(() => last('review')).toEqual(['pr', 'review', '40', '--approve'])
  })

  it('닫기 asks with its command, then 다시 열기', async () => {
    const v = view(40)
    await v.getByRole('button', { name: 'PR 닫기…' }).click()
    const ask = page.getByRole('alertdialog', { name: 'PR 닫기' })
    expect(await ask.textContent()).toContain('gh pr close 40')
    expect(last('close')).toBeUndefined()
    await ask.getByRole('button', { name: 'PR 닫기', exact: true }).click()
    await v.getByRole('button', { name: '다시 열기' }).waitFor({ timeout: 10000 })
    await expect.poll(() => items().count(), { timeout: 10000 }).toBe(3)
    await page.keyboard.press('Escape')
    await gone(v)
  })

  it('a draft: 초안 해제 makes it ready', async () => {
    await items().filter({ hasText: '#41' }).click()
    await view(41).getByRole('button', { name: '초안 해제' }).click()
    await view(41).getByRole('button', { name: '병합 (Merge)…' }).waitFor({ timeout: 10000 })
    expect(last('ready')).toEqual(['pr', 'ready', '41'])
    await page.keyboard.press('Escape')
  })

  it('a refused merge says why; then squash, and the remote branch goes too', async () => {
    const head = git(repo, 'rev-parse', 'feature/refund')
    await items().filter({ hasText: '#42' }).click()
    const v = view(42)
    await v.getByRole('radio', { name: /Squash/ }).click()
    await v.getByRole('checkbox', { name: '원격 브랜치 지우기' }).check()
    const go = async () => {
      await v.getByRole('button', { name: '병합 (Merge)…' }).click()
      const ask = page.getByRole('alertdialog', { name: '병합 (Merge)…' })
      const text = await ask.textContent()
      await ask.getByRole('button', { name: '병합 (Merge)', exact: true }).click()
      return text
    }
    gh.set('merge-fail', 'GraphQL: Required status check "test" is expected. (mergePullRequest)\n')
    const asked = await go()
    expect(asked).toContain(`gh pr merge 42 --squash --match-head-commit ${head}`)
    expect(asked).toMatch(/git push .*origin --delete feature\/refund/)
    await v.getByRole('alert').getByText(/Required status check/).waitFor({ timeout: 10000 })
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/refund')).not.toBe('')
    rmSync(join(gh.dir, 'merge-fail'))
    // A merge queue: gh says yes, nothing is merged yet — the branch has to stay.
    gh.set('merge-queue', '')
    await go()
    await page.getByText('PR 병합 기다림').waitFor({ timeout: 15000 })
    await gone(page.getByRole('alertdialog', { name: '병합 (Merge)…' }))
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/refund')).not.toBe('')
    rmSync(join(gh.dir, 'merge-queue'))
    await go()
    await v.getByText('병합됨', { exact: true }).waitFor({ timeout: 15000 })
    await page.getByText('PR 병합됨').waitFor({ timeout: 5000 })
    await expect.poll(() => git(repo, 'ls-remote', '--heads', 'origin', 'feature/refund'), { timeout: 10000 }).toBe('')
    expect(git(repo, 'branch', '--list', 'feature/refund')).toContain('feature/refund')
    await expect.poll(async () => (await items().allTextContents()).join(), { timeout: 10000 }).not.toContain('#42')
    await page.keyboard.press('Escape')
    await gone(v)
  })

  it('drag a branch that is not checked out onto main: Merge into main, and 「PR 만들기」 filled for the two', async () => {
    await chip('docs/readme').dragTo(chip('main'))
    const m = page.getByRole('menu')
    await m.waitFor({ timeout: 5000 })
    expect(await m.getByRole('menuitem').allTextContents()).toEqual([expect.stringMatching(/Merge.*docs\/readme → main/), expect.stringMatching(/PR 만들기.*docs\/readme → main/)])
    await m.getByRole('menuitem', { name: /PR 만들기/ }).click()
    const s = sheet()
    await expect.poll(() => s.getByRole('textbox', { name: 'PR 제목' }).inputValue(), { timeout: 5000 }).toBe('docs: how to test')
    expect(await s.getByRole('combobox', { name: '보낼 브랜치' }).inputValue()).toBe('docs/readme')
    expect(await s.getByRole('combobox', { name: '받을 브랜치' }).inputValue()).toBe('main')
    await page.keyboard.press('Escape')
    await gone(s)
  })

  it('the current branch onto main: Merge · Rebase are there too', async () => {
    await chip('feature/search').dragTo(chip('main'))
    const m = page.getByRole('menu')
    await m.waitFor({ timeout: 5000 })
    expect(await m.getByRole('menuitem').allTextContents()).toEqual([
      expect.stringMatching(/Merge.*feature\/search → main/),
      expect.stringMatching(/Merge.*main → feature\/search/),
      expect.stringContaining('Rebase'),
      expect.stringMatching(/PR 만들기.*feature\/search → main/)
    ])
    await page.keyboard.press('Escape')
    await gone(m)
  })

  it('right-click → PR 만들기: template, people, labels; a branch not on the remote is pushed first', async () => {
    await pickMenu(app, 'PR 만들기… feature/search → main', () => chip('feature/search').click({ button: 'right' }))
    const s = sheet()
    await expect.poll(() => s.getByRole('textbox', { name: 'PR 본문' }).inputValue(), { timeout: 5000 }).toContain('## How to check')
    expect(await s.getByRole('textbox', { name: 'PR 제목' }).inputValue()).toBe('feat: search orders by name')
    const reviewer = s.getByRole('combobox', { name: '리뷰어 고르기' })
    // Not myself.
    expect(await reviewer.locator('option').allTextContents()).toEqual(['추가…', 'alex', 'jun'])
    await reviewer.selectOption('jun')
    await s.getByRole('combobox', { name: '라벨 고르기' }).selectOption('feature')
    await s.getByRole('button', { name: '올리고 PR 만들기…' }).click()
    const ask = page.getByRole('alertdialog', { name: /PR/ })
    const text = await ask.textContent()
    expect(text).toMatch(/git push .*origin feature\/search/)
    expect(text).toContain('--reviewer jun --label feature')
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/search')).toBe('')
    await ask.getByRole('button', { name: '올리고 PR 만들기' }).click()
    await view(43).waitFor({ timeout: 15000 })
    expect(git(repo, 'ls-remote', '--heads', 'origin', 'feature/search')).toContain(git(repo, 'rev-parse', 'feature/search'))
    expect(gh.body()).toContain('- [ ] Tests pass')
    await gone(sheet())
    await page.keyboard.press('Escape')
    // Its label has the number now, and 「PR」 on the toolbar opens it instead of a second form.
    await chip('feature/search').getByRole('button', { name: 'PR #43 열기' }).waitFor({ timeout: 10000 })
    await page.locator('.tools').getByRole('button', { name: /^PR/ }).click()
    await view(43).waitFor({ timeout: 5000 })
    await page.keyboard.press('Escape')
  })

  it('a push that fails stops there: no PR', async () => {
    const n = gh.calls().filter((c) => c[1] === 'create').length
    writeFileSync(join(tmp, 'origin.git', 'hooks', 'pre-receive'), '#!/bin/sh\necho no >&2\nexit 1\n', { mode: 0o755 })
    await pickMenu(app, 'PR 만들기… docs/readme → main', () => chip('docs/readme').click({ button: 'right' }))
    const s = sheet()
    await expect.poll(() => s.getByRole('textbox', { name: 'PR 제목' }).inputValue(), { timeout: 5000 }).toBe('docs: how to test')
    expect(await s.textContent()).toContain('1')
    await s.getByRole('button', { name: '올리고 PR 만들기…' }).click()
    await page.getByRole('alertdialog', { name: /PR/ }).getByRole('button', { name: '올리고 PR 만들기' }).click()
    await s.locator('.prerr').waitFor({ timeout: 15000 })
    expect(gh.calls().filter((c) => c[1] === 'create').length).toBe(n)
    rmSync(join(tmp, 'origin.git', 'hooks', 'pre-receive'))
    await page.keyboard.press('Escape')
    await gone(s)
  })

  it('전환: our branch by git, a fork’s by gh', async () => {
    await pickMenu(app, 'feature/coupon 전환', () => items().filter({ hasText: '#41' }).click({ button: 'right' }))
    await expect.poll(() => git(repo, 'branch', '--show-current'), { timeout: 10000 }).toBe('feature/coupon')
    expect(last('checkout')).toBeUndefined()
    await items().filter({ hasText: '#39' }).click()
    await view(39).getByText('충돌 있음').waitFor({ timeout: 10000 })
    await view(39).getByRole('button', { name: '전환 (Checkout)' }).click()
    await expect.poll(() => git(repo, 'branch', '--show-current'), { timeout: 10000 }).toBe('pr-39')
    expect(last('checkout')).toEqual(['pr', 'checkout', '39'])
  })
})
