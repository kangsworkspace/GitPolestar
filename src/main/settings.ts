import { app } from 'electron'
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
  writing = writing.then(async () => {
    const f = file()
    await mkdir(dirname(f), { recursive: true })
    const tmp = f + '.tmp'
    await writeFile(tmp, snapshot)
    await rename(tmp, f)
  })
  await writing
  return cache
}

export async function addRecent(root: string): Promise<Settings> {
  const s = await loadSettings()
  const recent = [root, ...s.recent.filter((r) => r !== root)].slice(0, 10)
  return saveSettings({ recent })
}
