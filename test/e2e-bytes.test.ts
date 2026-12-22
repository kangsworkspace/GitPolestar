import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Through the built app (needs `npm run build:js`): a CP949 file goes main → window → main when a hunk is
// staged or discarded, and no byte of it changes on the way (0.1.11). The rest: bytes.test.ts.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'
const KO = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb])
const lines = (...l: (string | Buffer)[]) => Buffer.concat(l.flatMap((x) => [Buffer.from(x as string), Buffer.from('\n')]))

describe.skipIf(!run)('Electron flow — CP949 파일의 hunk 담기 · 버리기', () => {
  let tmp = ''
  let repo = ''
  let app: ElectronApplication
  let page: Page
  const before = lines(KO, 'b', 'c')
  const after = lines(KO, Buffer.concat([Buffer.from('B '), KO]), 'c')

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-bytes-'))
    repo = join(tmp, 'shop-web')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    writeFileSync(join(repo, 'old.txt'), before)
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'feat: 옛 파일')
    writeFileSync(join(repo, 'old.txt'), after)
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, diff: { split: false, wide: true } }))
    ;({ app, page } = await launch(profile))
    await page.locator('.row.wip').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  const staged = () => execFileSync('git', ['show', ':old.txt'], { cwd: repo }).toString('hex')

  it('담기 · 버리기', async () => {
    await page.locator('.row.wip .mt').click()
    await page.locator('[data-file="u:old.txt"]').click()
    await page.locator('button.hbtn[title^="hunk 담기"]').click()
    await expect.poll(staged, { timeout: 10000 }).toBe(after.toString('hex'))
    git(repo, 'reset', '-q')
    await page.locator('[data-file="u:old.txt"]').waitFor({ timeout: 10000 })
    if (!(await page.locator('button.hbtn[title^="hunk 버리기"]').isVisible().catch(() => false))) await page.locator('[data-file="u:old.txt"]').click()
    await page.locator('button.hbtn[title^="hunk 버리기"]').click()
    await page.getByRole('button', { name: '버리기 · hunk 1', exact: true }).click()
    await expect.poll(() => readFileSync(join(repo, 'old.txt')).toString('hex'), { timeout: 10000 }).toBe(before.toString('hex'))
  }, 60000)
})
