// No electron import here, so the test can load it.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { OLD_APP_NAMES } from '../shared/brand'

/**
 * The settings folder follows the app name. On the first start after a rename, copy settings.json
 * (recent repositories · theme · folded groups · repo rules — everything the app keeps) from the
 * newest old folder that has one. Copy, not move: the old folder stays as it was.
 * Returns the folder it copied from, or null.
 */
export function migrateOldSettings(userData: string, appData: string, oldNames: string[] = OLD_APP_NAMES): string | null {
  const target = join(userData, 'settings.json')
  if (existsSync(target)) return null
  for (const name of oldNames) {
    const from = join(appData, name, 'settings.json')
    if (from === target || !existsSync(from)) continue
    try {
      mkdirSync(userData, { recursive: true })
      copyFileSync(from, target)
      return join(appData, name)
    } catch {
      return null
    }
  }
  return null
}
