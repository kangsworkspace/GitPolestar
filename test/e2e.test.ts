import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, pickMenu } from './helpers/electron'

// The whole loop through the built app, in a throwaway repo (+ bare origin):
//   open repo → edit file → diff → stage one hunk → commit → reset (commit menu) → Undo → 기록 panel.
// Runs against `out/` — `npm run build:js` first. Skipped when the build is missing.
// Set TAIL_E2E=0 to skip on purpose (e.g. a machine without a display).
// Every step waits for the *window* to show the state git is in before acting on it (M4b).

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

const lines = (n: number, edit: Record<number, string> = {}) =>
  Array.from({ length: n }, (_, i) => edit[i + 1] ?? `export const line${i + 1} = ${i + 1}`).join('\n') + '\n'

describe.skipIf(!run)('Electron flow (Playwright)', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-'))
    repo = join(tmp, 'shop-web')
    const origin = join(tmp, 'origin.git')
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin)
    git(tmp, 'init', '-q', '-b', 'main', repo)
    writeFileSync(join(repo, 'cart.ts'), lines(30))
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'chore: 시작')
    git(repo, 'remote', 'add', 'origin', origin)
    git(repo, 'push', '-q', '-u', 'origin', 'main')

    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo }))
    ;({ app, page } = await launch(profile))
    await page.getByText('chore: 시작').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('stages one hunk from the diff, commits, resets, and undoes the reset', async () => {
    // Two separate edits → two hunks.
    writeFileSync(join(repo, 'cart.ts'), lines(30, { 2: 'export const line2 = 200', 25: 'export const line25 = 2500' }))
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await page.getByText('작업 중').first().click()
    await page.getByRole('complementary', { name: '커밋 패널' }).getByText('cart.ts').first().click()

    const hunks = page.locator('button.hbtn', { hasText: 'hunk 담기' })
    await expect.poll(() => hunks.count(), { timeout: 10000 }).toBe(2)
    // The narrow panel: the buttons of a hunk stay inside it (the git word is in their tooltip there).
    expect(await page.locator('.cpanel').evaluate((p) => [...p.querySelectorAll('.hbtn')].filter((b) => b.getBoundingClientRect().right > p.getBoundingClientRect().right).length)).toBe(0)
    expect(await hunks.first().getAttribute('title')).toBe('hunk 담기 (Stage)')
    await hunks.first().click()
    await expect.poll(() => git(repo, 'diff', '--cached', '--numstat'), { timeout: 10000 }).toBe('1\t1\tcart.ts')
    // The other hunk is still only in the working folder.
    expect(git(repo, 'diff', '--numstat')).toBe('1\t1\tcart.ts')

    await page.getByLabel('커밋 요약', { exact: true }).fill('fix: 첫 줄만')
    await page.getByRole('button', { name: /^커밋 · 파일 1개/ }).click()
    await expect.poll(() => git(repo, 'log', '-1', '--format=%s'), { timeout: 10000 }).toBe('fix: 첫 줄만')
    const committed = git(repo, 'rev-parse', 'HEAD')

    // reset --mixed back to the first commit through the commit menu → confirm band.
    // The window must have read the new commit, or 「reset」 on the old one is still off (it is HEAD).
    await page.getByText('fix: 첫 줄만').first().waitFor({ timeout: 10000 })
    await pickMenu(app, '되감기 (Reset) — mixed', () => page.getByText('chore: 시작').first().click({ button: 'right' }))
    const confirm = page.getByRole('alertdialog', { name: '확인' })
    await confirm.waitFor({ timeout: 10000 })
    expect(await confirm.textContent()).toContain('git reset --mixed')
    await confirm.locator('button.danger').click()
    const first = git(repo, 'rev-list', '--max-parents=0', 'HEAD')
    await expect.poll(() => git(repo, 'rev-parse', 'HEAD'), { timeout: 10000 }).toBe(first)

    // Undo: toolbar button → band → 되돌리기. HEAD comes back to the commit.
    const undo = page.getByRole('button', { name: '실행 취소 (Undo)', exact: true })
    const undoOff = () => undo.getAttribute('aria-disabled')
    await expect.poll(undoOff, { timeout: 10000 }).toBe('false')
    await undo.click()
    const band = page.getByRole('alertdialog', { name: '실행 취소' })
    await band.waitFor({ timeout: 10000 })
    await band.getByRole('button', { name: '실행 취소' }).click()
    await expect.poll(() => git(repo, 'rev-parse', 'HEAD'), { timeout: 10000 }).toBe(committed)
    // One level only: Undo is off again.
    await expect.poll(undoOff, { timeout: 10000 }).toBe('true')

    // 기록 panel lists the writes, newest first.
    await page.getByRole('button', { name: '기록', exact: true }).click()
    const hist = page.getByRole('region', { name: '기록' })
    await hist.waitFor({ timeout: 10000 })
    await expect.poll(async () => (await hist.textContent()) ?? '', { timeout: 10000 }).toContain('git reset --mixed')
    expect(await hist.textContent()).toContain('git commit')
  }, 90000)

  it('M4a: merge from the branch menu → conflict → pick a hunk → save → continue → merge commit', async () => {
    // refund.ts: main and feature/refund change the same line (the working folder's cart.ts edit stays).
    const base = lines(12)
    writeFileSync(join(repo, 'refund.ts'), base)
    git(repo, 'add', 'refund.ts')
    git(repo, 'commit', '-q', '-m', 'feat: 환불')
    git(repo, 'switch', '-q', '-c', 'feature/refund')
    writeFileSync(join(repo, 'refund.ts'), lines(12, { 6: 'export const line6 = "feature"' }))
    git(repo, 'commit', '-q', '-am', 'feat: 환불 v2')
    git(repo, 'switch', '-q', 'main')
    writeFileSync(join(repo, 'refund.ts'), lines(12, { 6: 'export const line6 = "main"' }))
    git(repo, 'commit', '-q', '-m', 'fix: 환불 문구', '--', 'refund.ts')
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await page.getByText('fix: 환불 문구').first().waitFor({ timeout: 10000 })

    // Branch label menu → 「… 를 main 에 merge…」 → confirm band → git merge stops.
    await pickMenu(app, '에 병합 (Merge)', () =>
      page.getByRole('navigation', { name: '브랜치 · 태그' }).getByText('feature/refund', { exact: true }).first().click({ button: 'right' })
    )
    const confirm = page.getByRole('alertdialog', { name: '확인' })
    await confirm.waitFor({ timeout: 10000 })
    expect(await confirm.textContent()).toContain('git merge --no-edit feature/refund')
    await confirm.locator('button.danger').click()
    await expect.poll(() => git(repo, 'ls-files', '-u').length > 0, { timeout: 10000 }).toBe(true)

    // The conflict band → 「충돌 풀기」 opens the 3-way view on refund.ts.
    await page.getByText('병합 충돌 · feature/refund → main').waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: '충돌 해결' }).click()
    await page.getByRole('checkbox', { name: '충돌 1 · 들어오는 쪽' }).click()
    await page.getByRole('button', { name: /저장하고 해결/ }).click()
    await expect.poll(() => git(repo, 'ls-files', '-u'), { timeout: 10000 }).toBe('')
    expect(git(repo, 'show', ':refund.ts')).toContain('line6 = "feature"')

    // 「이어서 — merge 커밋 만들기」 with the message from the panel.
    const cont = page.getByRole('button', { name: /계속 — 병합 커밋 만들기/ })
    // It appears only once every file is resolved.
    await cont.waitFor({ timeout: 10000 })
    await expect.poll(() => cont.isEnabled(), { timeout: 10000 }).toBe(true)
    await cont.click()
    await expect.poll(() => git(repo, 'log', '-1', '--format=%P').split(' ').length, { timeout: 10000 }).toBe(2)
    expect(git(repo, 'log', '-1', '--format=%s')).toBe("Merge branch 'feature/refund'")
    // The merge commit shows in the graph; the band is gone.
    await page.getByText("Merge branch 'feature/refund'").first().waitFor({ timeout: 10000 })
    await expect.poll(() => page.getByText('병합 충돌').count(), { timeout: 10000 }).toBe(0)
  }, 90000)
})
