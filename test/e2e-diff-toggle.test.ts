import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Through the built app (needs `npm run build:js`): a file on the right opens its diff, the same file
// again closes it (결정 2026-12-16) — with the diff in the middle (넓게) and under the list.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run).each([
  ['가운데', true],
  ['목록 아래', false]
])('Electron flow — 같은 파일을 다시 누르면 diff 가 닫힌다 (%s)', (_where, wide) => {
  let tmp = ''
  let app: ElectronApplication
  let page: Page
  const file = (name: string) => page.locator('.detail .fl li.op', { hasText: name })
  const diff = () => page.locator(wide ? '.dwide .diffv' : '.detail .diffv')
  const opened = async (name: string) => {
    await diff().getByText(name).first().waitFor({ timeout: 10000 })
    expect(await file(name).getAttribute('class')).toContain('on')
  }
  const closed = async () => {
    await page.locator('.diffv').waitFor({ state: 'detached', timeout: 5000 })
    expect(await page.locator('.detail .fl li.on').count()).toBe(0)
    if (wide) await page.getByRole('listbox').waitFor({ timeout: 5000 }) // the graph is back
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-toggle-'))
    const repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    writeFileSync(join(repo, 'cart.ts'), 'export const a = 1\n')
    writeFileSync(join(repo, 'pay.ts'), 'export const p = 1\n')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'feat: 장바구니')
    writeFileSync(join(repo, 'cart.ts'), 'export const a = 2\n')
    writeFileSync(join(repo, 'pay.ts'), 'export const p = 2\n')
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, diff: { split: false, wide } }))
    ;({ app, page } = await launch(profile))
    await page.locator('.row.wip').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it.each([
    ['작업 중인 파일', () => page.locator('.row.wip .mt').click()],
    ['커밋의 파일', () => page.locator('.row:not(.wip) .mt').first().click()]
  ])('%s: open · another file switches · the same one closes · and opens again', async (_what, pick) => {
    await pick()
    await file('cart.ts').click()
    await opened('cart.ts')
    await file('pay.ts').click()
    await opened('pay.ts')
    await file('pay.ts').click()
    await closed()
    await file('pay.ts').click()
    await opened('pay.ts')
    await file('pay.ts').click()
    await closed()
  })
})
