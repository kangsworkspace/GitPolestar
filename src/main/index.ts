import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell, systemPreferences, type MenuItemConstructorOptions } from 'electron'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type { WriteAction } from '../shared/commands'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { CommandRecord, DiffReq, GraphView, MenuAction, MenuItem, Settings, ThemeMenuItem } from '../shared/types'
import { APP_AUTHOR, APP_NAME } from '../shared/brand'
import { firstPaintBg } from '../shared/windowBg'
import { History } from './git/history'
import { Hub } from './git/hub'
import { readStashFiles } from './git/stash'
import { checkRepos, readBlame, readCommit, readCompare, readDiff, readFileLog, readRefs, readStatus, resolveRepo } from './git/repo'
import { gitBinary, onCommand, runGit, setGitPath } from './git/runGit'
import { addRecent, loadSettings, saveSettings, saveSettingsNow } from './settings'
import { migrateOldSettings } from './migrate'
import { prepareSmokeProfile, runSmoke } from './smoke'
import { readRebasePlan } from './git/rebase'
import { createPr, listPrs } from './gh'
import { actPr, readPr, readPrChoices, readPrDiff, readPrRules } from './prView'
import { accountState, cancelLogin, cloneRepo, initHere, initRepo, installGh, login, logout, readIdentity, remoteUrl, repoList, writeIdentity } from './account'
import { connect, publish, publishInfo } from './publish'
import { predict } from './git/predict'
import type { PrAct, PrDraft } from '../shared/pr'
import type { PublishDraft } from '../shared/publish'
import { menuTemplate } from './popup'
import { insideRepo, openInEditor, pickEditor } from './editor'
import { Updates } from './update'
import { canUpdate, fakeEngine, loadEngine } from './updateEngine'
import { writeWorkFile } from './git/conflict'
import { hasMarkers } from '../shared/conflict'
import { readImages } from './git/images'
import { pushGap } from './git/pushGap'
import { needsShellPath, startShellPath } from './shellPath'
import { AppTray } from './tray'
import { findInRepo, lastTouch, listFiles } from './git/find'
import { FETCH_CHOICES } from '../shared/rules'
import type { TrayState } from '../shared/tray'
import { shortcutRows } from '../shared/frame'
import { setHome, shortHome } from '../shared/home'
import { getLang, pickLang, setLang, t, type Lang } from '../shared/i18n'

app.setName(APP_NAME)
prepareSmokeProfile()
// Tests (Playwright) run the app with a throwaway profile.
if (process.env.TAIL_PROFILE_DIR) app.setPath('userData', process.env.TAIL_PROFILE_DIR)
// Renamed Tail → GitPolestar (12-13): bring the old settings over once. Never for test / check profiles.
else if (!process.env.TAIL_SMOKE_OUT) migrateOldSettings(app.getPath('userData'), app.getPath('appData'))

/** 「기록」 panel: every git command of this session, per repository. */
const history = new History()

let win: BrowserWindow | null = null
let themeMenu: ThemeMenuItem[] = []
let currentTheme = ''
let autoFetch = 5
/** Repositories open in tabs (watched, auto-fetched). */
const openRepos = new Set<string>()

const hub = new Hub(
  {
    changed: (root, reason) => win?.webContents.send('repo:changed', root, reason),
    state: (root, state) => {
      win?.webContents.send('repo:state', root, state)
      const was = busyRepos.size + fetchStopped.size * 1000
      if (state.running) busyRepos.add(root)
      else busyRepos.delete(root)
      if (state.autoFetchError) fetchStopped.add(root)
      else fetchStopped.delete(root)
      if (busyRepos.size + fetchStopped.size * 1000 !== was) tray.update({ busy: busyRepos.size > 0, alert: trayAlert() })
    }
  },
  async (root) => (await loadSettings()).repos?.[root]
)

/** 자동 업데이트. Flow tests put a stand-in where the network would be. */
const updates = new Updates(
  process.env.TAIL_PROFILE_DIR && process.env.TAIL_FAKE_UPDATE ? async () => fakeEngine() : canUpdate() ? loadEngine : null,
  (s) => win?.webContents.send('update:state', s)
)

function armAutoFetch(minutes: number): void {
  autoFetch = minutes
  hub.setAutoFetch(minutes, () => [...openRepos])
}

/** Which repositories are running a write now (from the hub's state events) — the tray blinks. */
const busyRepos = new Set<string>()
const fetchStopped = new Set<string>()
let uiAlert: TrayState['alert'] = null
let motionSetting: 'on' | 'reduce' | undefined

function trayAlert(): TrayState['alert'] {
  return uiAlert ?? (fetchStopped.size ? 'fail' : null)
}

async function showWindow(): Promise<void> {
  if (!win) await createWindow()
  else {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
}

const tray = new AppTray(
  {
    openPath: (p) => void showWindow().then(() => send({ type: 'open-path', path: p })),
    fetchAll: () => {
      for (const r of openRepos) void hub.write(r, { kind: 'fetch' })
    },
    show: () => void showWindow(),
    reduced: () => motionSetting === 'reduce' || (motionSetting === undefined && reducedBySystem())
  },
  APP_NAME
)

function reducedBySystem(): boolean {
  try {
    return !!systemPreferences.getAnimationSettings?.().prefersReducedMotion
  } catch {
    return false
  }
}

function syncTray(): void {
  void loadSettings().then((s) => tray.update({ recent: s.recent, open: [...openRepos], busy: busyRepos.size > 0, alert: trayAlert() }))
}

/** The app's version (상태 막대 · 정보). Unpackaged runs (tests, out/main) would report Electron's own: read package.json. */
function appVersion(): string {
  if (app.isPackaged) return app.getVersion()
  try {
    return (JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { version: string }).version
  } catch {
    return app.getVersion()
  }
}

/** The home folder shown as 「~」. Tests · the visual check keep their repositories elsewhere: TAIL_HOME names that folder. */
const homeDir = (): string => ((process.env.TAIL_PROFILE_DIR || process.env.TAIL_SMOKE_OUT) && process.env.TAIL_HOME) || app.getPath('home')

/** 설정 › 일반 › 언어, else the Mac's. TAIL_LANG stands in for the Mac's language (tests · the visual check). */
function langFor(saved: Settings['lang']): Lang {
  return pickLang(saved, [...(process.env.TAIL_LANG ? [process.env.TAIL_LANG] : []), ...app.getPreferredSystemLanguages()])
}

/** A new choice: the menu bar, the tray, the Undo words and the window are all said again. */
function applyLang(saved: Settings['lang']): void {
  const lang = langFor(saved)
  if (lang === getLang()) return
  setLang(lang)
  void buildMenu()
  tray.relabel()
  hub.relabel()
  send({ type: 'lang', lang })
}

/** What came before the window listens (chosen from the Dock at start, or with every window closed) */
let listening = false
const early: MenuAction[] = []

function send(action: MenuAction): void {
  if (win && listening) win.webContents.send('menu', action)
  else if (action.type === 'open-path') early.push(action)
}

/** From the menu bar, which stays when the window is closed: open one, then do it. */
function summon(action: MenuAction): void {
  if (win && listening) return send(action)
  early.push(action)
  if (!win) void showWindow()
}

/** The window asked for its settings: it listens from now on. */
function heard(): void {
  listening = true
  for (const a of early.splice(0)) send(a)
}

async function createWindow(): Promise<void> {
  listening = false
  const s = await loadSettings()
  win = new BrowserWindow({
    width: s.window?.width ?? 1320,
    height: s.window?.height ?? 820,
    x: s.window?.x,
    y: s.window?.y,
    minWidth: 760,
    minHeight: 480,
    show: false,
    title: APP_NAME,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 14 },
    // First paint only: the last bg of the theme that will show (settings.windowBg); the theme takes over immediately.
    backgroundColor: firstPaintBg(s, nativeTheme.shouldUseDarkColors),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The visual check captures a window that is usually behind the terminal; the Playwright
      // flow (TAIL_NO_THROTTLE) drives one that is never focused.
      backgroundThrottling: !process.env.TAIL_SMOKE_OUT && !process.env.TAIL_NO_THROTTLE
    }
  })
  win.once('ready-to-show', () => win?.show())
  win.on('close', () => {
    if (!win) return
    const b = win.getBounds()
    saveSettingsNow({ window: { width: b.width, height: b.height, x: b.x, y: b.y } })
  })
  win.on('closed', () => (win = null))
  // Working-tree edits don't touch .git; re-read the status when the user comes back.
  win.on('focus', () => send({ type: 'focus' }))
  // Links never navigate the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e) => e.preventDefault())

  // ?smoke exposes the store to the visual check (src/main/smoke.ts); never set in normal runs.
  const search = `lang=${getLang()}&home=${encodeURIComponent(homeDir())}${process.env.TAIL_SMOKE_OUT ? '&smoke=1' : ''}`
  if (process.env.ELECTRON_RENDERER_URL) await win.loadURL(`${process.env.ELECTRON_RENDERER_URL}?${search}`)
  else await win.loadFile(join(__dirname, '../renderer/index.html'), { search })
  // 확대 (창 틀 12-15): the saved zoom, before anything is drawn at the wrong size.
  if (s.zoom && s.zoom !== 1) win.webContents.setZoomFactor(s.zoom)
  void runSmoke(win, send)
}

function themeItem(t: ThemeMenuItem): MenuItemConstructorOptions {
  return { label: t.name, type: 'radio', checked: t.id === currentTheme, click: () => send({ type: 'theme', id: t.id }) }
}

/** Dev runs have no bundle icon: show the app icon (별자리, build/icon.png) in the Dock and the about panel. */
function setAppIcon(): void {
  const png = join(app.getAppPath(), 'build', 'icon.png')
  const icon = existsSync(png) ? png : undefined
  if (icon && !app.isPackaged) app.dock?.setIcon(icon)
  app.setAboutPanelOptions({
    applicationName: APP_NAME,
    applicationVersion: appVersion(),
    copyright: `MIT License · ${APP_AUTHOR}`,
    iconPath: icon
  })
}

async function buildMenu(): Promise<void> {
  const s: Settings = await loadSettings()
  const recent: MenuItemConstructorOptions[] = s.recent.length
    ? s.recent.map((p) => ({ label: shortHome(p), click: () => summon({ type: 'open-path', path: p }) }))
    : [{ label: t('menu.recent.none'), enabled: false }]
  const template: MenuItemConstructorOptions[] = [
    {
      role: 'appMenu',
      submenu: [
        { role: 'about', label: t('menu.about', { app: APP_NAME }) },
        { label: t('menu.notes'), click: () => summon({ type: 'notes' }) },
        { type: 'separator' },
        { label: t('menu.settings'), accelerator: 'CmdOrCtrl+,', click: () => summon({ type: 'settings' }) },
        { type: 'separator' },
        { role: 'services', label: t('menu.services') },
        { type: 'separator' },
        { role: 'hide', label: t('menu.hide', { app: APP_NAME }) },
        { role: 'hideOthers', label: t('menu.hideOthers') },
        { role: 'unhide', label: t('menu.unhide') },
        { type: 'separator' },
        { role: 'quit', label: t('menu.quit', { app: APP_NAME }) }
      ]
    },
    {
      label: t('menu.file'),
      submenu: [
        { label: t('menu.newTab'), accelerator: 'CmdOrCtrl+T', click: () => summon({ type: 'new-tab' }) },
        { label: t('menu.openRepo'), accelerator: 'CmdOrCtrl+O', click: () => summon({ type: 'open' }) },
        { label: t('menu.recent'), submenu: recent },
        { type: 'separator' },
        { label: t('menu.closeTab'), accelerator: 'CmdOrCtrl+W', click: () => send({ type: 'close-tab' }) },
        { label: t('menu.reopenTab'), accelerator: 'Shift+CmdOrCtrl+T', click: () => summon({ type: 'reopen-tab' }) }
      ]
    },
    {
      label: t('menu.edit'),
      submenu: [
        // ⌘Z: in a text field it undoes typing; elsewhere it is the app's Undo (last git action).
        { label: t('menu.undo'), accelerator: 'CmdOrCtrl+Z', click: () => send({ type: 'undo' }) },
        { role: 'redo', label: t('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: t('menu.cut') },
        { role: 'copy', label: t('menu.copy') },
        { role: 'paste', label: t('menu.paste') },
        { role: 'selectAll', label: t('menu.selectAll') }
      ]
    },
    {
      label: t('menu.repo'),
      submenu: [
        { label: t('menu.fetch'), accelerator: 'Alt+CmdOrCtrl+F', click: () => send({ type: 'git', op: 'fetch' }) },
        { label: t('menu.pull'), accelerator: 'Alt+CmdOrCtrl+Down', click: () => send({ type: 'git', op: 'pull' }) },
        { label: t('menu.push'), accelerator: 'Alt+CmdOrCtrl+Up', click: () => send({ type: 'git', op: 'push' }) },
        { type: 'separator' },
        { label: t('menu.newBranch'), accelerator: 'CmdOrCtrl+B', click: () => send({ type: 'git', op: 'branch' }) },
        { label: t('menu.stash'), accelerator: 'Alt+CmdOrCtrl+S', click: () => send({ type: 'git', op: 'stash' }) },
        { label: t('stash.menu.message'), accelerator: 'Shift+Alt+CmdOrCtrl+S', click: () => send({ type: 'git', op: 'stash-message' }) },
        { label: t('menu.pop'), accelerator: 'Alt+CmdOrCtrl+P', click: () => send({ type: 'git', op: 'pop' }) },
        { type: 'separator' },
        { label: t('menu.newPr'), accelerator: 'Shift+CmdOrCtrl+P', click: () => send({ type: 'pr' }) },
        { label: t('menu.terminal'), accelerator: 'Alt+CmdOrCtrl+T', click: () => send({ type: 'terminal' }) },
        { type: 'separator' },
        {
          label: t('menu.autoFetch'),
          submenu: FETCH_CHOICES.map((m) => ({
            label: m ? t('menu.everyMinutes', { n: m }) : t('menu.autoFetch.off'),
            type: 'radio' as const,
            checked: autoFetch === m,
            click: async () => {
              await saveSettings({ autoFetchMinutes: m })
              armAutoFetch(m)
              send({ type: 'settings-sync' })
            }
          }))
        }
      ]
    },
    {
      label: t('menu.view'),
      submenu: [
        { label: t('menu.reload'), accelerator: 'CmdOrCtrl+R', click: () => send({ type: 'reload' }) },
        { label: t('menu.find'), accelerator: 'CmdOrCtrl+K', click: () => send({ type: 'find' }) },
        { label: t('menu.history'), accelerator: 'CmdOrCtrl+Shift+L', click: () => send({ type: 'history' }) },
        { type: 'separator' },
        { label: t('menu.theme'), submenu: themeMenu.map(themeItem) },
        { type: 'separator' },
        { label: t('menu.actualSize'), accelerator: 'CmdOrCtrl+0', click: () => send({ type: 'zoom', dir: 0 }) },
        { label: t('menu.zoomIn'), accelerator: 'CmdOrCtrl+Plus', click: () => send({ type: 'zoom', dir: 1 }) },
        { label: t('menu.zoomIn'), accelerator: 'CmdOrCtrl+=', visible: false, acceleratorWorksWhenHidden: true, click: () => send({ type: 'zoom', dir: 1 }) },
        { label: t('menu.zoomOut'), accelerator: 'CmdOrCtrl+-', click: () => send({ type: 'zoom', dir: -1 }) },
        { type: 'separator' },
        { label: t('menu.prevTab'), accelerator: 'Shift+CmdOrCtrl+[', click: () => send({ type: 'tab-step', dir: -1 }) },
        { label: t('menu.nextTab'), accelerator: 'Shift+CmdOrCtrl+]', click: () => send({ type: 'tab-step', dir: 1 }) },
        ...Array.from({ length: 9 }, (_, i) => ({
          id: `tab-${i + 1}`,
          label: t('menu.tabN', { n: i + 1 }),
          accelerator: `CmdOrCtrl+${i + 1}`,
          visible: false,
          acceleratorWorksWhenHidden: true,
          click: () => send({ type: 'tab', index: i })
        })),
        { role: 'toggleDevTools', label: t('menu.devTools') },
        { role: 'togglefullscreen', label: t('menu.fullScreen') }
      ]
    },
    {
      role: 'windowMenu',
      label: t('menu.window'),
      submenu: [
        { role: 'minimize', label: t('menu.window.minimize') },
        { role: 'zoom', label: t('menu.window.zoom') },
        { type: 'separator' },
        { role: 'front', label: t('menu.window.front') }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function registerIpc(): void {
  ipcMain.handle('repo:pick', async () => {
    // Tests · the visual check cannot click a native dialog: they name the folder.
    if (process.env.TAIL_PICK_DIR && (process.env.TAIL_PROFILE_DIR || process.env.TAIL_SMOKE_OUT)) return process.env.TAIL_PICK_DIR
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'] })
    return r.canceled ? null : r.filePaths[0] ?? null
  })
  ipcMain.handle('repo:resolve', async (_e, path: string) => {
    const r = await resolveRepo(path)
    // A sub-folder: nothing opens until 「상위 저장소 열기」, which asks again with the top level.
    if (r.ok && !r.value.inside) {
      await addRecent(r.value.root)
      app.addRecentDocument(r.value.root)
      void buildMenu()
      syncTray()
    }
    return r
  })
  ipcMain.handle('git:log', (_e, repo: string, skip: number, limit: number, view?: GraphView) => hub.log.page(repo, skip, limit, view))
  ipcMain.handle('git:write', (_e, repo: string, action: WriteAction) => hub.write(repo, action))
  ipcMain.handle('git:undo', (_e, repo: string) => hub.undo(repo))
  ipcMain.handle('git:diff', (_e, repo: string, req: DiffReq, quiet?: boolean, ws?: boolean) => readDiff(repo, req, !!quiet, !!ws))
  ipcMain.handle('git:images', (_e, repo: string, req: DiffReq) => readImages(repo, req))
  ipcMain.handle('git:conflict', (_e, repo: string) => hub.conflict(repo))
  ipcMain.handle('git:merge-doc', (_e, repo: string, path: string) => hub.mergeDoc(repo, path))
  ipcMain.handle('git:rebase-plan', (_e, repo: string, from: string) => readRebasePlan(repo, from))
  ipcMain.handle('gh:prs', (_e, repo: string) => listPrs(repo))
  ipcMain.handle('gh:create', (_e, repo: string, d: PrDraft) => createPr(repo, d))
  ipcMain.handle('gh:view', (_e, repo: string, n: number) => readPr(repo, n))
  ipcMain.handle('gh:diff', (_e, repo: string, n: number) => readPrDiff(repo, n))
  ipcMain.handle('gh:act', (_e, repo: string, a: PrAct) => actPr(hub, repo, a))
  ipcMain.handle('gh:rules', (_e, repo: string) => readPrRules(repo))
  ipcMain.handle('gh:choices', (_e, repo: string, base: string) => readPrChoices(repo, base))
  ipcMain.handle('git:history', (_e, repo: string, writes: boolean) => history.list(repo, { writes, limit: 500 }))
  ipcMain.on('git:cancel', (_e, repo: string) => hub.cancel(repo))
  ipcMain.handle('repo:watch', async (_e, repo: string) => {
    openRepos.add(repo)
    syncTray()
    await hub.open(repo)
  })
  ipcMain.handle('repo:unwatch', async (_e, repo: string) => {
    openRepos.delete(repo)
    busyRepos.delete(repo)
    fetchStopped.delete(repo)
    syncTray()
    await hub.close(repo)
  })
  ipcMain.handle('repo:terminal', async (_e, repo: string) => {
    // Plan: `open -a Terminal <repo>` (choosing iTerm · Warp is a later setting).
    spawn('open', ['-a', 'Terminal', repo], { stdio: 'ignore', detached: true }).unref()
  })
  // Menu key · Shift+F10 (12-16): the menu opens at the thing it is about, not at the pointer.
  let keyAt: { x: number; y: number; until: number } | null = null
  ipcMain.on('ui:menu-at', (e, x: number, y: number) => {
    const z = e.sender.getZoomFactor()
    keyAt = Number.isFinite(x) && Number.isFinite(y) ? { x: Math.round(x * z), y: Math.round(y * z), until: Date.now() + 1000 } : null
  })
  ipcMain.handle('ui:menu', (e, items: MenuItem[]) => {
    const w = BrowserWindow.fromWebContents(e.sender)
    return new Promise<string | null>((resolve) => {
      let done = false
      const pick = (id: string | null) => {
        if (done) return
        done = true
        resolve(id)
      }
      const menu = Menu.buildFromTemplate(menuTemplate(items, pick))
      const where = keyAt && Date.now() < keyAt.until ? { x: keyAt.x, y: keyAt.y } : {}
      keyAt = null
      // `callback` can run before `click`; give the click a moment to win.
      menu.popup({ window: w ?? undefined, ...where, callback: () => setTimeout(() => pick(null), 50) })
    })
  })
  ipcMain.handle('git:refs', (_e, repo: string) => readRefs(repo))
  ipcMain.handle('git:predict', (_e, repo: string, picked?: string, into?: string) => predict(repo, { picked, into }))
  ipcMain.handle('git:show', (_e, repo: string, hash: string, quiet?: boolean) => readCommit(repo, hash, !!quiet))
  ipcMain.handle('git:status', (_e, repo: string, quiet?: boolean) => readStatus(repo, !!quiet))
  ipcMain.handle('settings:get', () => {
    setImmediate(heard)
    return loadSettings()
  })
  ipcMain.handle('settings:set', async (_e, patch: Partial<Settings>) => {
    const s = await saveSettings(patch)
    // 설정 › 일반 (M5): these take effect now.
    if ('gitPath' in patch) setGitPath(s.gitPath)
    if ('autoFetchMinutes' in patch && s.autoFetchMinutes !== autoFetch) {
      armAutoFetch(s.autoFetchMinutes)
      void buildMenu()
    }
    if ('autoUpdate' in patch) updates.setAuto(s.autoUpdate === true)
    if ('motion' in patch) motionSetting = s.motion
    if ('lang' in patch) applyLang(s.lang)
    if ('recent' in patch) {
      syncTray()
      void buildMenu()
    }
    return s
  })
  ipcMain.handle('app:probe', async (_e, repo?: string) => {
    const s = await loadSettings()
    const v = await runGit(repo || app.getPath('home'), ['--version'], { quiet: true, timeoutMs: 5000 })
    const ed = pickEditor({ setting: s.editor, env: process.env })
    return {
      git: { bin: gitBinary(), version: v.code === 0 ? v.stdout.trim() : undefined, error: v.code === 0 ? undefined : (v.stderr.trim() || t('common.none')) },
      editor: { name: ed.name, from: ed.from }
    }
  })
  ipcMain.handle('editor:open', async (_e, repo: string, path: string, line?: number) => {
    const s = await loadSettings()
    return openInEditor(repo, path, { line, setting: s.editor })
  })
  // 3분할 「편집기에서 열기」 (M5): write what is picked so far (+ markers for the rest), then open it.
  ipcMain.handle('conflict:edit', async (_e, repo: string, path: string, content: string | null, line?: number) => {
    if (content !== null) {
      try {
        await writeWorkFile(repo, path, content)
      } catch (err) {
        return { ok: false, error: (err as Error).message }
      }
    }
    const s = await loadSettings()
    return openInEditor(repo, path, { line, setting: s.editor })
  })
  ipcMain.handle('conflict:markers', async (_e, repo: string, path: string) => {
    const full = insideRepo(repo, path)
    if (!full) return null
    try {
      return hasMarkers(await readFile(full, 'utf8'))
    } catch {
      return null
    }
  })
  // 계정 (12-14) — src/main/account.ts
  ipcMain.handle('account:state', (_e, repo?: string) => accountState(repo))
  ipcMain.handle('account:login', (e, repo?: string) => login(repo, (ev) => !e.sender.isDestroyed() && e.sender.send('account:login-event', ev)))
  ipcMain.on('account:login-cancel', () => cancelLogin())
  ipcMain.handle('account:logout', (_e, repo?: string) => logout(repo))
  ipcMain.handle('account:identity', (_e, repo?: string) => readIdentity(repo))
  ipcMain.handle('account:set-identity', (_e, name: string, email: string, repo?: string) => writeIdentity(name, email, repo))
  ipcMain.handle('account:install-gh', (_e, repo?: string) => installGh(repo))
  ipcMain.handle('account:repos', (_e, repo?: string) => repoList(repo))
  ipcMain.handle('account:pick-folder', async (_e, kind: 'clone' | 'new') => {
    // Tests · the visual check cannot click a native dialog: they name the folder.
    if (process.env.TAIL_PICK_DIR && (process.env.TAIL_PROFILE_DIR || process.env.TAIL_SMOKE_OUT)) return process.env.TAIL_PICK_DIR
    const r = await dialog.showOpenDialog(win!, {
      properties: ['openDirectory', 'createDirectory'],
      buttonLabel: kind === 'clone' ? t('dialog.cloneHere') : t('dialog.createHere')
    })
    return r.canceled ? null : r.filePaths[0] ?? null
  })
  ipcMain.handle('account:clone', (e, parent: string, url: string, folder: string) =>
    cloneRepo(parent, url, folder, (p) => !e.sender.isDestroyed() && e.sender.send('account:clone-progress', p))
  )
  ipcMain.handle('account:init', (_e, dir: string) => initRepo(dir))
  ipcMain.handle('git:remote-url', (_e, repo: string, remote: string) => remoteUrl(repo, remote))
  // 「GitHub에 올리기」 — src/main/publish.ts
  ipcMain.handle('publish:info', (_e, repo: string) => publishInfo(repo))
  ipcMain.handle('publish:create', async (_e, repo: string, d: PublishDraft) => publish(hub, repo, d, (await loadSettings()).repos?.[repo]))
  ipcMain.handle('publish:connect', async (_e, repo: string, url: string) => connect(hub, repo, url, (await loadSettings()).repos?.[repo]))
  ipcMain.on('app:open-url', (_e, url: string) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
  })
  ipcMain.handle('app:welcome', async () => {
    if (process.env.TAIL_WELCOME === 'skip') return false
    if (process.env.TAIL_SMOKE_OUT && !process.env.TAIL_SMOKE_WELCOME) return false
    return !(await loadSettings()).welcome
  })
  // 창 틀 (12-15)
  ipcMain.handle('repo:check', (_e, paths: string[]) => checkRepos(Array.isArray(paths) ? paths : []))
  ipcMain.handle('repo:init-here', async (_e, dir: string) => {
    const r = await initHere(dir)
    if (r.ok) {
      await addRecent(r.value)
      void buildMenu()
    }
    return r
  })
  ipcMain.on('repo:reveal', (_e, path: string) => {
    if (typeof path === 'string' && path.startsWith('/')) void shell.openPath(path)
  })
  ipcMain.handle('app:version', () => appVersion())
  ipcMain.handle('update:get', () => updates.get())
  ipcMain.on('update:check', () => void updates.check(true))
  ipcMain.on('update:download', () => updates.download())
  ipcMain.on('update:cancel', () => updates.cancel())
  // Not in the middle of a git write: the button is off then too.
  ipcMain.on('update:restart', () => busyRepos.size === 0 && updates.restart())
  ipcMain.handle('app:shortcuts', () => {
    const m = Menu.getApplicationMenu()
    // The app menu's label is the app name: show it as such.
    return shortcutRows((m?.items ?? []).map((it) => ({ ...it, label: it.role?.toLowerCase() === 'appmenu' ? APP_NAME : it.label, submenu: it.submenu ?? null })))
  })
  ipcMain.on('ui:zoom', (e, factor: number) => {
    if (typeof factor === 'number' && factor >= 0.5 && factor <= 2) e.sender.setZoomFactor(factor)
  })
  ipcMain.handle('git:push-gap', (_e, repo: string, remote: string, branch: string) => pushGap(repo, remote, branch))
  ipcMain.handle('git:find', (_e, repo: string, query: string) => findInRepo(repo, query))
  ipcMain.handle('git:files', (_e, repo: string) => listFiles(repo))
  ipcMain.handle('git:last-touch', (_e, repo: string, path: string) => lastTouch(repo, path))
  ipcMain.handle('git:stashFiles', (_e, repo: string) => readStashFiles(repo))
  ipcMain.handle('git:compare', (_e, repo: string, hash: string, quiet?: boolean) => readCompare(repo, hash, !!quiet))
  ipcMain.handle('git:file-log', (_e, repo: string, path: string, rev?: string) => readFileLog(repo, path, rev))
  ipcMain.handle('git:blame', (_e, repo: string, path: string, rev?: string) => readBlame(repo, path, rev))
  ipcMain.on('repo:reveal-file', (_e, repo: string, path: string) => {
    const full = typeof repo === 'string' && typeof path === 'string' ? insideRepo(repo, path) : null
    if (full) shell.showItemInFolder(full)
  })
  ipcMain.on('ui:attention', (_e, alert: TrayState['alert']) => {
    uiAlert = alert
    tray.update({ alert: trayAlert() })
  })
  ipcMain.on('menu:themes', (_e, list: ThemeMenuItem[], current: string) => {
    themeMenu = list
    currentTheme = current
    void buildMenu()
  })
  onCommand((rec: CommandRecord) => {
    history.add(rec)
    win?.webContents.send('git:command', rec)
  })
}

let started = false
app.on('open-file', (e, path) => {
  e.preventDefault()
  // At start the window is on its way: `send` keeps it until then.
  if (started) summon({ type: 'open-path', path })
  else send({ type: 'open-path', path })
})

app.whenReady().then(async () => {
  if (needsShellPath(process.env, app.isPackaged)) void startShellPath()
  const first = await loadSettings()
  autoFetch = first.autoFetchMinutes ?? 5
  setGitPath(first.gitPath)
  motionSetting = first.motion
  setLang(langFor(first.lang))
  setHome(homeDir())
  // The visual check runs with a throwaway profile and must never touch a remote on its own.
  if (!process.env.TAIL_SMOKE_OUT) armAutoFetch(autoFetch)
  registerIpc()
  setAppIcon()
  await buildMenu()
  await createWindow()
  started = true
  // 메뉴 막대 (M5). Test runs expose it so a flow test can read the menu (never the visual check).
  if (!process.env.TAIL_SMOKE_OUT || process.env.TAIL_SMOKE_TRAY) {
    tray.start()
    syncTray()
    if (process.env.TAIL_PROFILE_DIR) (globalThis as { __tailTray?: AppTray }).__tailTray = tray
  }
  updates.start(first.autoUpdate === true)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

/** A write under way is finished first (a commit · rebase cut in half leaves a locked repository); a hanging one is not waited for. */
const QUIT_WAIT = 10_000
let settled = false
app.on('before-quit', (e) => {
  if (!settled && hub.writing()) {
    e.preventDefault()
    void hub.settle(QUIT_WAIT).then(() => {
      settled = true
      app.quit()
    })
    return
  }
  updates.stop()
  tray.destroy()
  void hub.closeAll()
})

// 계정: a login still waiting for the browser must not outlive the app.
app.on('will-quit', () => cancelLogin())
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
