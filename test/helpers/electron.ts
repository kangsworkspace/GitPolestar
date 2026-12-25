// Shared Playwright plumbing for the Electron flow tests (e2e*.test.ts).
//
// M4b (flaky tests): the reset step sometimes right-clicked a commit before the window had read
// the new HEAD, so the menu item was still disabled; the old popup stub then did nothing and the
// test waited 10 s for a band that never came. Now the stub tells the test whether it clicked,
// and `pickMenu` opens the menu again until the item is there and enabled.
import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { saveFailure, watchApp } from './failure'
import { fakeGh, type FakeGh } from './fakeGh'

export const MAIN = resolve('out/main/index.js')
const electronPath = createRequire(import.meta.url)('electron') as unknown as string

export const GIT_ENV = {
  GIT_AUTHOR_NAME: 'mina',
  GIT_AUTHOR_EMAIL: 'mina@shop-web.test',
  GIT_COMMITTER_NAME: 'mina',
  GIT_COMMITTER_EMAIL: 'mina@shop-web.test',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1'
}

/** GIT_OPTIONAL_LOCKS=0 as the app's own reads: a polled `git status` must not hold index.lock while the app writes. */
export const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV, GIT_OPTIONAL_LOCKS: '0' } }).trim()

/**
 * Start the built app on a throwaway profile. The PR section reads PRs when a tab opens, so every
 * launch gets the fake gh (⛔ never the real one) — pass `gh` to control its answers.
 */
export async function launch(
  profile: string,
  env: Record<string, string> = {},
  gh: FakeGh = fakeGh(),
  opts: { identity?: boolean } = {}
): Promise<{ app: ElectronApplication; page: Page; gh: FakeGh }> {
  // 계정 (12-14): every flow test skips the first-run 시작 화면 (TAIL_WELCOME=skip) and commits as
  // mina through the environment, unless it is the account test (identity: false = no name · email).
  const base: Record<string, string | undefined> = { ...process.env }
  for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL']) delete base[k]
  const ident = opts.identity === false ? {} : GIT_ENV
  const app = await _electron.launch({
    executablePath: electronPath,
    args: [MAIN],
    env: { ...(base as Record<string, string>), ...gh.env, TAIL_PROFILE_DIR: profile, TAIL_NO_THROTTLE: '1', TAIL_WELCOME: 'skip', TAIL_LANG: 'ko', ...ident, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...env }
  })
  const watched = watchApp(app, profile)
  // A window that never comes fails in beforeAll as often as in a test: keep what there is right here.
  const page = await app.firstWindow().catch(async (e: Error) => {
    await saveFailure('launch — no window', e.stack)
    await app.close().catch(() => undefined)
    throw e
  })
  watched.page = page
  // Native context menus can't be clicked by Playwright: pick the item by label instead of showing it.
  await app.evaluate(({ Menu }) => {
    Menu.prototype.popup = function (this: Electron.Menu, opts?: Electron.PopupOptions) {
      const g = globalThis as { __tailPick?: string; __tailPicked?: number; __tailMenu?: string[]; __tailAt?: [number?, number?] }
      const want = g.__tailPick ?? ''
      // Submenus too: the top level first, then one level down.
      const all = [this.items, this.items.flatMap((i) => i.submenu?.items ?? [])].flat()
      const item = all.find((i) => i.label.includes(want) && !i.submenu)
      // What it showed and where, for tests that look at the menu itself (menuLabels).
      const line = (i: Electron.MenuItem): string => (i.type === 'separator' ? '-' : (i.enabled ? '' : '(x) ') + i.label)
      g.__tailMenu = this.items.flatMap((i) => [line(i), ...(i.submenu?.items ?? []).map((s) => `  ${line(s)}`)])
      g.__tailAt = [opts?.x, opts?.y]
      if (item && item.enabled) {
        g.__tailPicked = (g.__tailPicked ?? 0) + 1
        setTimeout(() => item.click(), 0)
      } else setTimeout(() => opts?.callback?.(), 0) // closed without a pick: the app's promise ends
    }
  })
  return { app, page, gh }
}

/**
 * Wait until the git commands the app started for a write have ended. What a write leaves can be seen before that:
 * `git stash` puts the stash in the list first and cleans the working folder after it, so a file written in between
 * is wiped by git (0.1.14: e2e-stash failed most of the time). Call it before a test touches the repository itself.
 */
export async function writesDone(page: Page, repo: string, timeout = 10000): Promise<void> {
  // git names the folder by its real path, and so does the app (macOS: /var is /private/var).
  const root = realpathSync(repo)
  const end = Date.now() + timeout
  while (Date.now() < end) {
    // The app's own 기록: a write is there as `running` from before git starts until its process has ended.
    const writes = await page.evaluate((r) => window.tail.history(r, true), root)
    if (writes.length && !writes.some((w) => w.running)) return
    await new Promise((r) => setTimeout(r, 20))
  }
  throw new Error('a write of the app is still running (or it never wrote here)')
}

/** Open a menu, pick nothing: its lines as shown (off = 「(x) 」, a submenu's lines indented) and where it was put. */
export async function menuLabels(app: ElectronApplication, open: () => Promise<void>): Promise<{ lines: string[]; at: [number?, number?] }> {
  await app.evaluate(() => {
    const g = globalThis as { __tailPick?: string; __tailMenu?: string[] }
    g.__tailPick = '\0'
    g.__tailMenu = undefined
  })
  await open()
  for (let i = 0; i < 50; i++) {
    const got = await app.evaluate(() => {
      const g = globalThis as { __tailMenu?: string[]; __tailAt?: [number?, number?] }
      return g.__tailMenu ? { lines: g.__tailMenu, at: g.__tailAt ?? [] } : null
    })
    if (got) return got as { lines: string[]; at: [number?, number?] }
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('no menu opened')
}

/**
 * Open a context menu with `open` and pick the item whose label contains `label`. Retries while
 * the item is missing or disabled (the window has not caught up with git yet).
 */
export async function pickMenu(app: ElectronApplication, label: string, open: () => Promise<void>, timeout = 15000): Promise<void> {
  const before = await app.evaluate((_e, l) => {
    const g = globalThis as { __tailPick?: string; __tailPicked?: number }
    g.__tailPick = l
    return g.__tailPicked ?? 0
  }, label)
  const end = Date.now() + timeout
  while (Date.now() < end) {
    await open()
    for (let i = 0; i < 10; i++) {
      const n = await app.evaluate(() => (globalThis as { __tailPicked?: number }).__tailPicked ?? 0)
      if (n > before) return
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  throw new Error(`menu item 「${label}」 never became available`)
}
