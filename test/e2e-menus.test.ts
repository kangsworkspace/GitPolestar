import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN, menuLabels, pickMenu } from './helpers/electron'

// Right click everywhere (12-16), in the built app on a throwaway repository with a bare origin:
// what each menu shows, the new things it does, 숨기기 · 이것만 보기, 파일 기록 · 줄별 기록, and the keys.
const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('right-click menus (Playwright)', () => {
  let tmp = ''
  let repo = ''
  let origin = ''
  let app: ElectronApplication
  let page: Page

  const row = (subject: string) => page.locator('.row', { hasText: subject }).first()
  const side = (name: string) => page.locator('.sb .si').filter({ has: page.locator('.nm, .mono', { hasText: new RegExp(`^${name}$`) }) }).first()
  const right = (l: ReturnType<typeof row>) => () => l.click({ button: 'right' })
  const confirm = async (text: string) => {
    const band = page.getByRole('alertdialog', { name: '확인' })
    await band.waitFor({ timeout: 10000 })
    expect(await band.textContent()).toContain(text)
    await band.locator('button.danger').click()
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-menus-'))
    repo = join(tmp, 'shop-web')
    origin = join(tmp, 'origin.git')
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin)
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const put = (f: string, text: string, msg: string) => {
      writeFileSync(join(repo, f), text)
      git(repo, 'add', '.')
      git(repo, 'commit', '-q', '-m', msg)
    }
    put('cart.ts', 'one\ntwo\n', 'chore: 시작')
    put('cart.ts', 'one\ntwo\nthree\n', 'feat: 셋째 줄')
    git(repo, 'switch', '-q', '-c', 'feature/coupon')
    put('coupon.ts', 'coupon\n', 'feat: 쿠폰')
    git(repo, 'switch', '-q', 'main')
    put('refund.ts', 'refund\n', 'feat: 환불')
    git(repo, 'remote', 'add', 'origin', origin)
    git(repo, 'push', '-q', '-u', 'origin', 'main', 'feature/coupon')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo }))
    ;({ app, page } = await launch(profile))
    await row('feat: 쿠폰').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('a commit: what it offers, its labels as submenus; by key at the row, once', async () => {
    const { lines } = await menuLabels(app, right(row('feat: 쿠폰')))
    expect(lines).toMatchInlineSnapshot(`
      [
        "여기서 브랜치 만들기…",
        "이 커밋으로 전환 (Checkout) · 분리된 HEAD",
        "여기서 태그 만들기…",
        "-",
        "main 에 골라 가져오기 (Cherry-pick)…",
        "이 커밋 되돌리기 (Revert) · 새 커밋…",
        "main 를 여기로 되감기 (Reset)",
        "  soft · 변경을 담은 채 남김…",
        "  mixed · 변경을 작업 폴더에 남김…",
        "  hard · 변경 버림…",
        "여기부터 커밋 정리 (rebase -i)…",
        "-",
        "지금 작업과 비교",
        "-",
        "feature/coupon",
        "  feature/coupon 로 전환 (Checkout)",
        "  여기서 브랜치 만들기…",
        "  -",
        "  내려받기 (Pull)",
        "  올리기 (Push)",
        "  강제 올리기 (Force push)…",
        "  추적할 원격 브랜치",
        "  -",
        "  main 와 충돌 미리 보기",
        "  feature/coupon 를 main 에 병합 (Merge)…",
        "  main 를 feature/coupon 위로 재배치 (Rebase)…",
        "  지금 작업과 비교",
        "  -",
        "  이것만 보기",
        "  그래프에서 숨기기",
        "  -",
        "  PR 만들기… feature/coupon → main",
        "  PR 만들기… main → feature/coupon",
        "  -",
        "  이름 바꾸기…",
        "  삭제…",
        "  원격 origin/feature/coupon 삭제…",
        "  -",
        "  이름 복사",
        "origin/feature/coupon",
        "  feature/coupon 로 전환 (Checkout) · 원격 추적",
        "  여기서 브랜치 만들기…",
        "  -",
        "  main 와 충돌 미리 보기",
        "  origin/feature/coupon 를 main 에 병합 (Merge)…",
        "  main 를 origin/feature/coupon 위로 재배치 (Rebase)…",
        "  지금 작업과 비교",
        "  -",
        "  이것만 보기",
        "  그래프에서 숨기기",
        "  -",
        "  PR 만들기… feature/coupon → main",
        "  PR 만들기… main → feature/coupon",
        "  -",
        "  원격에서 삭제…",
        "  -",
        "  이름 복사",
        "-",
        "해시 복사",
        "메시지 복사",
      ]
    `)
    // Shift+F10 and the menu key: the same menu, put at the selected row rather than at the pointer.
    await row('feat: 셋째 줄').click()
    const box = (await row('feat: 셋째 줄').boundingBox())!
    for (const key of ['Shift+F10', 'ContextMenu']) {
      const m = await menuLabels(app, () => page.keyboard.press(key))
      expect(m.lines.some((l) => l.includes('해시 복사'))).toBe(true)
      expect(m.at[1]).toBeGreaterThanOrEqual(Math.floor(box.y))
      expect(m.at[1]).toBeLessThanOrEqual(Math.ceil(box.y + box.height) + 1)
    }
  }, 60000)

  it('a tag: made from a commit (with a message), pushed, deleted after one confirmation, undone', async () => {
    await pickMenu(app, '태그 만들기', right(row('feat: 셋째 줄')))
    const band = page.locator('.strip', { has: page.getByPlaceholder('v1.0.0') })
    await band.getByPlaceholder('v1.0.0').fill('v1.0.0')
    await band.locator('input.note').fill('첫 릴리스')
    await band.locator('input.note').press('Enter')
    await expect.poll(() => git(repo, 'tag', '--format=%(refname:short) %(contents:subject)'), { timeout: 10000 }).toBe('v1.0.0 첫 릴리스')
    expect(git(repo, 'rev-parse', 'v1.0.0^{commit}')).toBe(git(repo, 'rev-parse', 'main~1'))

    await side('v1\\.0\\.0').waitFor({ timeout: 10000 })
    await pickMenu(app, 'origin', right(side('v1\\.0\\.0'))) // 올리기 comes before 삭제
    await expect.poll(() => git(origin, 'tag'), { timeout: 10000 }).toBe('v1.0.0')

    await pickMenu(app, '삭제', right(side('v1\\.0\\.0')))
    await confirm('git tag -d')
    await expect.poll(() => git(repo, 'tag'), { timeout: 10000 }).toBe('')
    expect(git(origin, 'tag')).toBe('v1.0.0')
  }, 60000)

  it('a branch: hidden from the graph, back from the line over it, then only it', async () => {
    const coupon = side('feature/coupon')
    await pickMenu(app, '숨기기', right(coupon))
    await expect.poll(() => row('feat: 쿠폰').count(), { timeout: 10000 }).toBe(0)
    const bar = page.locator('.vbar')
    await bar.getByText('모두 보기').click()
    await row('feat: 쿠폰').waitFor({ timeout: 10000 })
    expect(await bar.count()).toBe(0)

    await pickMenu(app, '이것만 보기', right(coupon))
    await expect.poll(() => row('feat: 환불').count(), { timeout: 10000 }).toBe(0)
    expect(await row('feat: 쿠폰').count()).toBe(1)
    expect(await bar.textContent()).toContain('feature/coupon')
    await bar.getByText('모두 보기').click()
    await row('feat: 환불').waitFor({ timeout: 10000 })
    expect(git(repo, 'branch', '--format=%(refname:short)').split('\n')).toEqual(['feature/coupon', 'main'])
  }, 60000)

  it('changed files: one stashed, one into .gitignore, throwing away asks first', async () => {
    writeFileSync(join(repo, 'cart.ts'), 'one\nTWO\nthree\n')
    writeFileSync(join(repo, 'refund.ts'), 'REFUND\n')
    writeFileSync(join(repo, 'debug.log'), 'x\n')
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await page.getByText('작업 중').first().click()
    const file = (name: string) => page.locator('.cpanel .fl li', { hasText: name }).first()
    await file('debug.log').waitFor({ timeout: 10000 })

    await pickMenu(app, '*.log', right(file('debug.log')))
    await expect.poll(() => git(repo, 'status', '--porcelain').split('\n').map((l) => l.trim()), { timeout: 10000 }).toEqual(['M cart.ts', 'M refund.ts', '?? .gitignore'])
    expect(readFileSync(join(repo, '.gitignore'), 'utf8')).toBe('*.log\n')

    await pickMenu(app, '임시 보관 (Stash) · refund.ts', right(file('refund.ts')))
    await expect.poll(() => git(repo, 'stash', 'show', '--name-only', 'stash@{0}'), { timeout: 10000 }).toBe('refund.ts')
    expect(readFileSync(join(repo, 'cart.ts'), 'utf8')).toContain('TWO')

    await expect.poll(() => file('refund.ts').count(), { timeout: 10000 }).toBe(0)
    await pickMenu(app, '버리기', right(file('cart.ts')))
    await confirm('git ')
    await expect.poll(() => readFileSync(join(repo, 'cart.ts'), 'utf8'), { timeout: 10000 }).toBe('one\ntwo\nthree\n')
  }, 60000)

  it('a file of a commit: its history, who wrote each line, and back to the graph', async () => {
    await row('feat: 셋째 줄').click()
    const file = page.locator('.detail .fl li', { hasText: 'cart.ts' }).first()
    await file.waitFor({ timeout: 10000 })
    // By keyboard: the file has the focus, the key opens its menu.
    await file.focus()
    await pickMenu(app, '파일 기록', () => page.keyboard.press('Shift+F10'))
    const past = page.locator('.past')
    await expect.poll(() => past.locator('.revs li').count(), { timeout: 10000 }).toBe(2)
    await past.locator('.revs').press('ArrowDown')
    await expect.poll(() => past.locator('.revs li.on').textContent(), { timeout: 10000 }).toContain('chore: 시작')
    await past.locator('.dl.add, .dc.add').first().waitFor({ timeout: 10000 })

    await past.getByRole('button', { name: /^줄별 기록/ }).click()
    await expect.poll(() => past.locator('.bls .bl').count(), { timeout: 10000 }).toBe(3)
    expect(await past.locator('.bls .bl.first').count()).toBe(2)
    await past.locator('.bls .bl', { hasText: 'one' }).locator('.bwho').click()
    await expect.poll(() => page.locator('.row.sel').textContent(), { timeout: 10000 }).toContain('chore: 시작')
    expect(await past.count()).toBe(0)
  }, 60000)

  // Three branches of work meet here: the frame and the files' own items, the stash items (stash.ts), the stash group.
  it('stash items where stashes and changed files are; a hidden stash comes back from the line over the graph', async () => {
    writeFileSync(join(repo, 'cart.ts'), 'one\nTWO\nthree\n')
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await row('작업 중').click()
    const labels = async (l: ReturnType<typeof row>) => (await menuLabels(app, right(l))).lines
    const file = (name: string) => page.locator('.detail .fl li', { hasText: name }).first()
    await file('cart.ts').waitFor({ timeout: 10000 })
    expect(await labels(row('작업 중'))).toMatchInlineSnapshot(`
      [
        "모두 담기 (Stage all)",
        "(x) 모두 빼기 (Unstage all)",
        "-",
        "임시 보관 (Stash)",
        "메시지 붙여 임시 보관…",
        "-",
        "Finder에서 보기",
        "터미널에서 열기",
      ]
    `)
    expect(await labels(file('cart.ts'))).toMatchInlineSnapshot(`
      [
        "담기 (Stage)",
        "버리기 (Discard)…",
        "임시 보관 (Stash) · cart.ts",
        "-",
        "추적 그만두고 .gitignore에 넣기…",
        "-",
        "파일 기록",
        "줄별 기록 (Blame)",
        "-",
        "편집기에서 열기",
        "Finder에서 보기",
        "경로 복사",
        "전체 경로 복사",
      ]
    `)
    const title = page.locator('section.sg[data-group="stash"] .sgb')
    expect(await labels(title)).toMatchInlineSnapshot(`
      [
        "임시 보관 (Stash)",
        "메시지 붙여 임시 보관…",
        "-",
        "모두 그래프에서 숨기기",
        "(x) 모두 그래프에 보이기",
      ]
    `)
    const stash = page.locator('section.sg[data-group="stash"] .si').first()
    await stash.click()
    await file('refund.ts').waitFor({ timeout: 10000 })
    expect(await labels(file('refund.ts'))).toMatchInlineSnapshot(`
      [
        "이 파일만 적용 (Apply)",
        "-",
        "파일 기록",
        "줄별 기록 (Blame)",
        "-",
        "편집기에서 열기",
        "Finder에서 보기",
        "경로 복사",
        "전체 경로 복사",
      ]
    `)

    await pickMenu(app, '모두 그래프에서 숨기기', right(title))
    const bar = page.locator('.vbar')
    await expect.poll(() => bar.textContent().catch(() => ''), { timeout: 10000 }).toContain('숨김 1')
    await expect.poll(() => page.locator('[role=option].st').count(), { timeout: 10000 }).toBe(0)
    await bar.getByText('모두 보기').click()
    await expect.poll(() => page.locator('[role=option].st').count(), { timeout: 10000 }).toBe(1)
    expect(await bar.count()).toBe(0)
    git(repo, 'checkout', '-q', '--', 'cart.ts')
  }, 60000)

  it('a commit against the files on disk, and out with Escape', async () => {
    await pickMenu(app, '비교', right(row('chore: 시작')))
    const pane = page.locator('.detail', { has: page.locator('.cph') })
    await pane.locator('.fl li', { hasText: 'refund.ts' }).waitFor({ timeout: 10000 })
    await pane.locator('.fl li', { hasText: 'cart.ts' }).click()
    await page.locator('.diffv .add', { hasText: 'three' }).first().waitFor({ timeout: 10000 })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect.poll(() => page.locator('.cph').count(), { timeout: 10000 }).toBe(0)
  }, 60000)

  it('places: a group title, the list header, a text field, an empty spot', async () => {
    const at = async (sel: string) => (await menuLabels(app, right(page.locator(sel).first()))).lines
    expect(await at('.sb .sgh')).toEqual(['새 브랜치…', '-', '모두 숨기기', '(x) 모두 보기'])
    expect(await at('.lhead')).toEqual(['(x) 칸 너비 자동'])
    // Under the last commit: what the toolbar has, for the repository.
    const list = (await page.locator('.lscroll').boundingBox())!
    const blank = await menuLabels(app, () => page.mouse.click(list.x + list.width / 2, list.y + list.height - 8, { button: 'right' }))
    expect(blank.lines).toMatchInlineSnapshot(`
      [
        "원격 확인 (Fetch)",
        "내려받기 (Pull)",
        "올리기 (Push)",
        "-",
        "새 브랜치…",
        "임시 보관 (Stash)",
        "꺼내기 (Pop)",
        "-",
        "새로고침 (Refresh)",
        "Finder에서 보기",
        "터미널에서 열기",
      ]
    `)
    // A text field: the system's own edit commands.
    await row('작업 중').click()
    const summary = page.getByLabel('커밋 요약', { exact: true })
    await summary.fill('초안')
    expect((await menuLabels(app, right(summary))).lines).toEqual(['(x) 잘라내기', '(x) 복사', '붙여넣기', '-', '모두 선택'])
  }, 60000)

  // The window cannot see an ignored file's content in `git status`: it asks a second time, with the warning.
  it('「이 커밋의 내용으로」 over an ignored file: asked again before it is written over', async () => {
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'chore: 정리')
    writeFileSync(join(repo, 'local.log'), 'old\n')
    git(repo, 'add', '-f', 'local.log')
    git(repo, 'commit', '-q', '-m', 'feat: 로그')
    git(repo, 'rm', '-q', '--cached', 'local.log')
    git(repo, 'commit', '-q', '-m', 'chore: 로그 빼기')
    writeFileSync(join(repo, 'local.log'), 'mine\n')
    await page.getByRole('button', { name: '새로고침 (Refresh)', exact: true }).click()
    await row('feat: 로그').click()
    const file = page.locator('.detail .fl li', { hasText: 'local.log' }).first()
    await file.waitFor({ timeout: 10000 })
    await pickMenu(app, '내용으로 바꾸기', right(file))
    const band = page.getByRole('alertdialog', { name: '확인' })
    await band.waitFor({ timeout: 10000 })
    const first = await band.textContent()
    await band.locator('button.danger').click()
    await expect.poll(() => band.textContent().catch(() => first), { timeout: 10000 }).not.toBe(first)
    expect(readFileSync(join(repo, 'local.log'), 'utf8')).toBe('mine\n')
    await band.locator('button.danger').click()
    await expect.poll(() => readFileSync(join(repo, 'local.log'), 'utf8'), { timeout: 10000 }).toBe('old\n')
  }, 60000)
})
