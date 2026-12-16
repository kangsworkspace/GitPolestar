// The app name lives in src/shared/brand.ts; the two config files that cannot import it must agree.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '../src/shared/brand'

const ROOT = join(__dirname, '..')

describe('app name (one place: src/shared/brand.ts)', () => {
  it('package.json productName and electron-builder.yml productName match APP_NAME', () => {
    expect(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).productName).toBe(APP_NAME)
    expect(readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8')).toMatch(new RegExp(`^productName: ${APP_NAME}$`, 'm'))
  })
  it('the page title is not hard-coded (main.tsx sets it)', () => {
    expect(readFileSync(join(ROOT, 'src/renderer/index.html'), 'utf8')).toMatch(/<title><\/title>/)
  })
  it('no other source file spells the name as a UI string', () => {
    // 'Tail: canceled' / 'Tail: timeout' are internal markers between runGit and gitErrors, not UI.
    const files = ['src/main/index.ts', 'src/main/git/undo.ts', 'src/renderer/src/components/Band.tsx', 'src/renderer/src/components/CommandLine.tsx']
    for (const f of files) {
      const s = readFileSync(join(ROOT, f), 'utf8').replace(/Tail: (canceled|timeout)/g, '')
      expect([f, /['"`>]Tail\b/.test(s)]).toEqual([f, false])
    }
  })
})
