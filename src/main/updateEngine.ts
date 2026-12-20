import { app, autoUpdater as squirrel } from 'electron'
import { accessSync, appendFileSync, constants, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { redact } from '../shared/redact'
import type { UpdateEvent } from '../shared/update'
import type { UpdateEngine } from './update'

/**
 * Only a Developer ID build updates itself: scripts/builder-config.cjs writes `selfUpdate` into its
 * package.json. Squirrel.Mac refuses an app signed by anyone else, so an ad-hoc copy would only fail.
 */
export function canUpdate(): boolean {
  if (!app.isPackaged || process.env.TAIL_SMOKE_OUT) return false
  try {
    if ((JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { selfUpdate?: boolean }).selfUpdate !== true) return false
    // Run from the .dmg, or where macOS keeps a copy it has not let out yet: a read-only disk.
    accessSync(resolve(process.resourcesPath, '../..'), constants.W_OK)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EACCES'
  }
}

/** Failures go here and nowhere else: ~/Library/Application Support/GitPolestar/update.log */
function logger() {
  const file = join(app.getPath('userData'), 'update.log')
  const line = (level: string) => (m?: unknown) => {
    try {
      const text = redact(m instanceof Error ? (m.stack ?? m.message) : String(m)).slice(0, 2000)
      const full = (statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 256 * 1024
      ;(full ? writeFileSync : appendFileSync)(file, `${new Date().toISOString()} ${level} ${text}\n`)
    } catch {
      // A log that cannot be written stops nothing.
    }
  }
  return { info: line('info'), warn: line('warn'), error: line('error') }
}

/** electron-updater on the address in Resources/app-update.yml (electron-builder.yml `publish`). */
export async function loadEngine(): Promise<UpdateEngine> {
  const { autoUpdater, CancellationToken } = await import('electron-updater')
  let tell: (e: UpdateEvent) => void = () => undefined
  let stop: (() => void) | undefined
  autoUpdater.logger = logger()
  // It would send GitHub a number that is this Mac's own, for staged rollouts we do not do.
  autoUpdater.requestHeaders = { 'x-user-staging-id': '0' }
  // Squirrel takes the new app (and checks who signed it) as soon as it is here; it goes in when the app quits.
  // What was downloaded is what the user chose (the button, or 자동 업데이트): it goes in when the app quits.
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (i) => tell({ type: 'available', version: i.version, download: autoUpdater.autoDownload }))
  autoUpdater.on('download-progress', (p) => tell({ type: 'progress', percent: p.percent, transferred: p.transferred, total: p.total }))
  autoUpdater.on('update-not-available', () => tell({ type: 'none' }))
  autoUpdater.on('update-cancelled', () => tell({ type: 'canceled' }))
  autoUpdater.on('error', () => tell({ type: 'failed' }))
  // Not electron-updater's own 「update-downloaded」: that one comes before the signature is checked.
  squirrel.on('update-downloaded', () => tell({ type: 'staged' }))
  return {
    check(download) {
      autoUpdater.autoDownload = download
      autoUpdater.checkForUpdates().then(
        (r) => {
          if (!r) return tell({ type: 'failed' })
          stop = () => r.cancellationToken?.cancel()
          // Already told through 「error」 and 「update-cancelled」.
          r.downloadPromise?.catch(() => undefined)
        },
        () => undefined
      )
    },
    download() {
      const token = new CancellationToken()
      stop = () => token.cancel()
      // Told through 「error」 and 「update-cancelled」.
      autoUpdater.downloadUpdate(token).catch(() => undefined)
    },
    cancel: () => stop?.(),
    restart: () => autoUpdater.quitAndInstall(),
    on: (f) => (tell = f)
  }
}

/** Flow tests only (TAIL_PROFILE_DIR + TAIL_FAKE_UPDATE): the test says what the server would. */
export function fakeEngine(): UpdateEngine {
  const fake = { checks: 0, auto: false, downloads: 0, restarts: 0, tell: (_e: UpdateEvent): void => undefined }
  ;(globalThis as { __tailUpdate?: typeof fake }).__tailUpdate = fake
  return {
    check: (download) => {
      fake.checks++
      fake.auto = download
    },
    download: () => void fake.downloads++,
    cancel: () => fake.tell({ type: 'canceled' }),
    restart: () => void fake.restarts++,
    on: (f) => (fake.tell = f)
  }
}
