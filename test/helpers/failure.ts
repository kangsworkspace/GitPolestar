// When a flow test fails, what the window looked like goes to test-results/ (not published: .gitignore is an
// allow-list): <test>.png · .html · .log (renderer console, failed loads, the app's own output, settings).
// launch() in ./electron.ts registers every app; the e2e project runs this file as a setup file (vitest.config.mts).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { ElectronApplication, Page } from 'playwright-core'
import { afterEach } from 'vitest'

export const RESULTS = resolve('test-results')

interface Watched {
  app: ElectronApplication
  page?: Page
  profile: string
  log: string[]
}

const G = globalThis as { __tailWatched?: Watched }

/** Follow an app from its first moment. The last one started is the one a failure is about. */
export function watchApp(app: ElectronApplication, profile: string): Watched {
  const t0 = Date.now()
  const w: Watched = { app, profile, log: [] }
  const add = (kind: string, text: string) => w.log.push(`${String(Date.now() - t0).padStart(6)}ms ${kind}: ${text.trimEnd()}`)
  app.process().stdout?.on('data', (b: Buffer) => add('app out', b.toString('utf8')))
  app.process().stderr?.on('data', (b: Buffer) => add('app err', b.toString('utf8')))
  app.process().on('exit', (code, signal) => add('app exit', `${code ?? signal}`))
  app.on('window', (page) => {
    add('window', page.url())
    page.on('console', (m) => add(`console ${m.type()}`, m.text()))
    page.on('pageerror', (e) => add('page error', e.stack ?? e.message))
    page.on('requestfailed', (r) => add('load failed', `${r.url()} · ${r.failure()?.errorText ?? ''}`))
    page.on('crash', () => add('page', 'crashed'))
    page.on('domcontentloaded', () => add('page', 'DOM ready'))
    page.on('load', () => add('page', 'loaded'))
    page.on('close', () => add('page', 'closed'))
  })
  G.__tailWatched = w
  return w
}

const within = <T>(ms: number, p: Promise<T>): Promise<T> => Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`no answer in ${ms}ms`)), ms))])

/** Save what can be saved; a window that no longer answers is itself written down. Never throws. */
export async function saveFailure(name: string, error?: string): Promise<void> {
  const w = G.__tailWatched
  if (!w) return
  mkdirSync(RESULTS, { recursive: true })
  const base = join(RESULTS, name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 90))
  const notes: string[] = []
  const tryIt = (what: string, p: () => Promise<unknown>) => within(5000, Promise.resolve().then(p)).catch((e: Error) => void notes.push(`${what}: ${e.message.split('\n')[0]}`))
  const page = w.page ?? w.app.windows()[0]
  if (page) {
    await tryIt('screenshot', () => page.screenshot({ path: `${base}.png` }))
    await tryIt('html', async () => writeFileSync(`${base}.html`, await page.content()))
    await tryIt('page state', async () =>
      notes.push(`page: ${JSON.stringify(await page.evaluate(() => ({ url: location.href, ready: document.readyState, visible: document.visibilityState, focus: document.hasFocus(), size: [innerWidth, innerHeight], root: document.getElementById('root')?.childElementCount })))}`)
    )
    // Playwright's waiting is driven by frames: a window that paints none looks exactly like 「it never came」.
    await tryIt('frame', async () => notes.push(`next frame: ${await page.evaluate(() => new Promise<number>((r) => { const t = performance.now(); requestAnimationFrame(() => r(Math.round(performance.now() - t))) }))}ms`))
  } else notes.push('no window')
  await tryIt('windows', async () =>
    notes.push(`windows: ${JSON.stringify(await w.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((b) => ({ visible: b.isVisible(), minimized: b.isMinimized(), loading: b.webContents.isLoading(), crashed: b.webContents.isCrashed() }))))}`)
  )
  const settings = join(w.profile, 'settings.json')
  notes.push(`settings: ${existsSync(settings) ? readFileSync(settings, 'utf8') : 'none'}`)
  writeFileSync(`${base}.log`, [name, new Date().toISOString(), '', error ?? '', '', ...notes, '', ...w.log, ''].join('\n'))
  console.error(`saved: ${base}.{png,html,log}`)
}

afterEach(async (ctx) => {
  const r = ctx.task.result
  if (r?.state === 'fail') await saveFailure(ctx.task.name, r.errors?.map((e) => e.stack ?? e.message).join('\n'))
}, 30000)
