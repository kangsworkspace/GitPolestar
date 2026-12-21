import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// 동작 설명 카드: the pointer rests on a main button → a card under it says what the button does, with
// its constellation motion. Needs `npm run build:js`. TAIL_SHOTS=<dir> also keeps screenshots.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 버튼에 머물면 뜨는 동작 설명 카드', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication | undefined
  let page: Page
  const card = () => page.getByRole('tooltip')
  const tool = (name: string) => page.getByRole('button', { name, exact: true })
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }
  /** The pointer goes somewhere that says nothing. */
  const away = () => page.mouse.move(700, 600)
  const motionOf = () => card().locator('[data-motion-kind]').getAttribute('data-motion-kind')

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-tip-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    const add = (file: string, text: string, msg: string) => {
      writeFileSync(join(repo, file), text)
      git(repo, 'add', '--', file)
      git(repo, 'commit', '-q', '-m', msg)
    }
    // Two branches that changed the same line: main's label carries the 충돌 예상 stars.
    add('pay.ts', 'export const pay = 1\n', 'chore: 시작')
    git(repo, 'switch', '-q', '-c', 'feature/refund')
    add('pay.ts', 'export const pay = 2\n', 'feat: 환불')
    git(repo, 'switch', '-q', 'main')
    add('pay.ts', 'export const pay = 3\n', 'fix: 결제')
    git(repo, 'switch', '-q', 'feature/refund')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0 }))
    ;({ app, page } = await launch(profile))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1320, 820))
    await page.getByText('feat: 환불').first().waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('passing over a button shows nothing', async () => {
    await tool('원격 확인 (Fetch)').hover()
    await page.waitForTimeout(250)
    await away()
    await page.waitForTimeout(700)
    expect(await card().count()).toBe(0)
  })

  it('resting on it → the card under the button: name · keys · what it does · its motion', async () => {
    const btn = tool('원격 확인 (Fetch)')
    await btn.hover()
    await card().waitFor({ timeout: 3000 })
    const text = await card().innerText()
    expect(text).toContain('원격 확인')
    expect(text).toContain('⌥⌘F')
    expect(text).toContain('원격에 새로 올라온 커밋을 확인한다')
    // No remote here: the card also says why the button is off.
    expect(text).toContain('원격 없음')
    expect(await motionOf()).toBe('fetch')
    const b = (await btn.boundingBox())!
    const c = (await card().boundingBox())!
    expect(c.y).toBeGreaterThanOrEqual(b.y + b.height)
    expect(c.x).toBeGreaterThanOrEqual(0)
    expect(c.x + c.width).toBeLessThanOrEqual(1320)
    // The card says it all: no second, native tooltip over it.
    expect(await btn.getAttribute('title')).toBeNull()
    await shot('tip-fetch')
  })

  it('the next button answers at once; leaving puts the card away', async () => {
    await tool('내려받기 (Pull)').hover()
    await expect.poll(() => card().innerText().catch(() => ''), { timeout: 1500 }).toContain('내려받기')
    expect(await motionOf()).toBe('pull')
    await away()
    await card().waitFor({ state: 'detached', timeout: 2000 })
  })

  it('PR · 새로고침 have a motion of their own; pressing puts the card away', async () => {
    await tool('PR').hover()
    await card().waitFor({ timeout: 3000 })
    expect(await card().innerText()).toContain('GitHub에 요청한다')
    expect(await motionOf()).toBe('pr')
    await shot('tip-pr')
    await tool('새로고침 (Refresh)').hover()
    await expect.poll(() => motionOf().catch(() => ''), { timeout: 1500 }).toBe('reload')
    expect(await card().innerText()).toContain('⌘R')
    await shot('tip-reload')
    await page.mouse.down()
    await card().waitFor({ state: 'detached', timeout: 2000 })
    await page.mouse.up()
    await away()
  })

  it('the two stars on a branch label say what they mean', async () => {
    const mark = page.locator('.chip .clashmark').first()
    await mark.waitFor({ timeout: 15000 })
    await page.waitForTimeout(700)
    await mark.hover()
    await card().waitFor({ timeout: 3000 })
    const text = await card().innerText()
    expect(text).toContain('충돌 예상')
    expect(text).toContain('지금 브랜치와 합치면 충돌한다')
    expect(text).toContain('feature/refund ↔ main')
    // said once: the title, not the note again
    expect(text.match(/충돌 예상/g)?.length).toBe(1)
    expect(await motionOf()).toBe('approach')
    await shot('tip-clash')
    await away()
  })
})
