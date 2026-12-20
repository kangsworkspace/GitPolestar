import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { git, launch, MAIN } from './helpers/electron'

// Quitting (needs `npm run build:js`): where the window was is written before the app is gone.
// It was saved without waiting, so ⌘Q left settings.json.tmp behind and the window came back where it had been before.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 끄기', () => {
  let tmp = ''
  afterEach(() => tmp && rmSync(tmp, { recursive: true, force: true }))

  it('⌘Q: the window frame is in settings.json, and no half-written file stays', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-quit-'))
    const repo = join(tmp, 'shop-web')
    const profile = join(tmp, 'profile')
    git(tmp, 'init', '-q', '-b', 'main', repo)
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'feat: step 1')
    mkdirSync(profile)
    writeFileSync(join(profile, 'settings.json'), JSON.stringify({ openTabs: [repo], activeTab: repo, recent: [repo], autoFetchMinutes: 0 }))
    const { app, page } = await launch(profile)
    await page.getByText('feat: step 1').first().waitFor({ timeout: 20000 })
    const frame = await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]
      w.setBounds({ x: 120, y: 90, width: 1111, height: 777 })
      return w.getBounds()
    })
    const gone = new Promise((r) => app.process().once('exit', r))
    await app.evaluate(({ app }) => app.quit()).catch(() => undefined)
    await gone
    expect(JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8')).window).toEqual(frame)
    expect(readdirSync(profile).filter((f) => f.startsWith('settings.json'))).toEqual(['settings.json'])
  }, 60000)
})
