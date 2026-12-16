// Renamed Tail → GitPolestar (12-13): the settings folder follows the name, so the first start copies
// the old settings.json over once (src/main/migrate.ts).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateOldSettings } from '../src/main/migrate'
import { APP_NAME, OLD_APP_NAMES } from '../src/shared/brand'

let dirs: string[] = []
function appData(): string {
  const d = mkdtempSync(join(tmpdir(), 'gp-migrate-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

describe('settings move from the old app name', () => {
  it('the name is GitPolestar and Tail is an old name', () => {
    expect(APP_NAME).toBe('GitPolestar')
    expect(OLD_APP_NAMES).toContain('Tail')
  })

  it('copies Tail/settings.json into the new folder when there is none yet', () => {
    const ad = appData()
    const old = { recent: ['/r/shop-web'], openTabs: [], theme: 'v3-03-marshmallow', collapsed: ['tag'] }
    mkdirSync(join(ad, 'Tail'))
    writeFileSync(join(ad, 'Tail', 'settings.json'), JSON.stringify(old))
    const ud = join(ad, 'GitPolestar')
    expect(migrateOldSettings(ud, ad)).toBe(join(ad, 'Tail'))
    expect(JSON.parse(readFileSync(join(ud, 'settings.json'), 'utf8'))).toEqual(old)
    // copy, not move
    expect(existsSync(join(ad, 'Tail', 'settings.json'))).toBe(true)
  })

  it('never overwrites settings the new name already has', () => {
    const ad = appData()
    mkdirSync(join(ad, 'Tail'))
    writeFileSync(join(ad, 'Tail', 'settings.json'), '{"theme":"old"}')
    mkdirSync(join(ad, 'GitPolestar'))
    writeFileSync(join(ad, 'GitPolestar', 'settings.json'), '{"theme":"new"}')
    expect(migrateOldSettings(join(ad, 'GitPolestar'), ad)).toBeNull()
    expect(readFileSync(join(ad, 'GitPolestar', 'settings.json'), 'utf8')).toBe('{"theme":"new"}')
  })

  it('does nothing on a fresh install (no old folder)', () => {
    const ad = appData()
    expect(migrateOldSettings(join(ad, 'GitPolestar'), ad)).toBeNull()
    expect(existsSync(join(ad, 'GitPolestar', 'settings.json'))).toBe(false)
  })

  it('takes the newest old name first', () => {
    const ad = appData()
    for (const n of ['A', 'B']) {
      mkdirSync(join(ad, n))
      writeFileSync(join(ad, n, 'settings.json'), JSON.stringify({ theme: n }))
    }
    migrateOldSettings(join(ad, 'New'), ad, ['B', 'A'])
    expect(JSON.parse(readFileSync(join(ad, 'New', 'settings.json'), 'utf8')).theme).toBe('B')
  })
})
