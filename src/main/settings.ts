import { app } from 'electron'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DEFAULT_SETTINGS, type Settings } from '../shared/types'

// ~/Library/Application Support/GitPolestar/settings.json — nothing is ever written into a repository.
// Moving settings over from the old name's folder: ./migrate.ts


let cache: Settings | null = null

function file(): string {
  return join(app.getPath('userData'), 'settings.json')
}

export async function loadSettings(): Promise<Settings> {
  if (cache) return cache
  try {
    const raw = JSON.parse(await readFile(file(), 'utf8')) as Partial<Settings>
    cache = {
      ...DEFAULT_SETTINGS,
      ...raw,
      layout: { ...DEFAULT_SETTINGS.layout, ...(raw.layout ?? {}) }
    }
  } catch {
    cache = structuredClone(DEFAULT_SETTINGS)
  }
  return cache
}

let writing: Promise<void> = Promise.resolve()

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const cur = await loadSettings()
  cache = {
    ...cur,
    ...patch,
    layout: { ...cur.layout, ...(patch.layout ?? {}) }
  }
  const snapshot = JSON.stringify(cache, null, 2)
  // One that failed (a full disk) must not take the next ones with it.
  writing = writing.catch(() => undefined).then(async () => {
    const f = file()
    await mkdir(dirname(f), { recursive: true })
    const tmp = f + '.tmp'
    await writeFile(tmp, snapshot)
    await rename(tmp, f)
  })
  await writing
  return cache
}

/**
 * The same, done before this returns: for the window closing, when the app may be gone before a promise ends
 * (⌘Q left settings.json.tmp and lost where the window was). A file of its own, so a write still running is not cut.
 */
export function saveSettingsNow(patch: Partial<Settings>): void {
  if (!cache) return
  cache = { ...cache, ...patch }
  try {
    const f = file()
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(f + '.now', JSON.stringify(cache, null, 2))
    renameSync(f + '.now', f)
  } catch {
    // Where the window was is not worth stopping a quit.
  }
}

export async function addRecent(root: string): Promise<Settings> {
  const s = await loadSettings()
  const recent = [root, ...s.recent.filter((r) => r !== root)].slice(0, 10)
  return saveSettings({ recent })
}
