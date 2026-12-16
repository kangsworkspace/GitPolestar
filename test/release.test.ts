// Signing (scripts/builder-config.cjs · release.sh). Every Apple tool here is a fake on PATH:
// nothing is signed with a real certificate and nothing is sent.
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

type Config = { extends: string; forceCodeSigning?: boolean; mac?: { identity: string; hardenedRuntime: boolean; notarize: boolean } }
const { config } = createRequire(import.meta.url)('../scripts/builder-config.cjs') as {
  config: (env: Record<string, string>, list?: () => string) => Config
}

const A = 'A'.repeat(40)
const B = 'B'.repeat(40)
const C = 'C'.repeat(40)
const LIST = `  1) ${A} "Apple Development: Mina (AAAAA11111)"
  2) ${B} "Developer ID Application: Mina (BBBBB22222)"
     2 valid identities found
`

describe('builder-config', () => {
  it('no CSC_NAME: the yml as it is, and the keychain is not read', () => {
    const never = (): string => {
      throw new Error('read')
    }
    expect(config({}, never)).toEqual({ extends: 'electron-builder.yml' })
    expect(config({ CSC_NAME: ' ', APPLE_ID: 'x' }, never)).toEqual({ extends: 'electron-builder.yml' })
  })
  it('CSC_NAME: Developer ID + hardened runtime, notarized only with a login', () => {
    expect(config({ CSC_NAME: 'Mina' }, () => LIST)).toEqual({
      extends: 'electron-builder.yml',
      forceCodeSigning: true,
      mac: { identity: B, hardenedRuntime: true, notarize: false }
    })
    for (const k of ['APPLE_KEYCHAIN_PROFILE', 'APPLE_API_KEY', 'APPLE_ID']) expect(config({ CSC_NAME: B, [k]: 'x' }, () => LIST).mac?.notarize).toBe(true)
  })
  it('never another kind of certificate, and never a guess between two', () => {
    expect(() => config({ CSC_NAME: 'AAAAA11111' }, () => LIST)).toThrow('0개')
    const two = `${LIST}  3) ${C} "Developer ID Application: Mina (CCCCC33333)"\n`
    expect(() => config({ CSC_NAME: 'Mina' }, () => two)).toThrow('2개')
    expect(config({ CSC_NAME: 'CCCCC33333' }, () => two).mac?.identity).toBe(C)
  })
  it('the yml stays ad-hoc and never notarizes by itself', () => {
    const yml = readFileSync(resolve('electron-builder.yml'), 'utf8')
    expect(yml).toMatch(/^ {2}identity: "-"$/m)
    expect(yml).toMatch(/^ {2}hardenedRuntime: false$/m)
    expect(yml).toMatch(/^ {2}notarize: false$/m)
  })
})

describe('release.sh', () => {
  let dir: string
  let log: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'release-'))
    log = join(dir, 'calls')
    for (const d of ['bin', 'repo/scripts']) mkdirSync(join(dir, d), { recursive: true })
    for (const f of ['scripts/release.sh', 'scripts/builder-config.cjs', 'package.json']) writeFileSync(join(dir, 'repo', f), readFileSync(resolve(f)))
    execFileSync('git', ['init', '-q', join(dir, 'repo')])
    const tool = (name: string, body: string): void => {
      writeFileSync(join(dir, 'bin', name), `#!/bin/sh\necho "${name} $*" >> "$CALLS"\n${body}\n`)
      chmodSync(join(dir, 'bin', name), 0o755)
    }
    tool('security', `cat <<'X'\n${LIST}X`)
    tool('xcrun', `[ "$1 $2" = "notarytool submit" ] && printf '{"id":"job-1","status":"%s"}' "\${NOTARY:-Accepted}"; [ "$1 $2" != "notarytool $FAIL" ]`)
    tool('codesign', `[ "$1" = -dvv ] && printf 'CodeDirectory flags=0x10000(runtime)\\nAuthority=%s Application: Mina\\nTimestamp=now\\n' "\${AUTHORITY:-Developer ID}" >&2; exit 0`)
    tool('spctl', 'exit 0')
    tool('npm', 'mkdir -p release/mac-arm64/GitPolestar.app && echo dmg > release/GitPolestar-$(node -p "require(\'./package.json\').version")-arm64.dmg')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const run = (env: Record<string, string>, ...args: string[]): { code: number | null; out: string; calls: string[] } => {
    const r = spawnSync('/bin/zsh', [join(dir, 'repo/scripts/release.sh'), ...args], {
      encoding: 'utf8',
      env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, HOME: dir, CALLS: log, ...env }
    })
    return { code: r.status, out: r.stdout + r.stderr, calls: existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [] }
  }
  const saved = (text: string, mode = 0o600): void => {
    mkdirSync(join(dir, '.config/gitpolestar'), { recursive: true })
    const f = join(dir, '.config/gitpolestar/release.env')
    writeFileSync(f, text)
    chmodSync(f, mode)
  }
  const GOOD = '# release\nCSC_NAME="Mina"\nAPPLE_KEYCHAIN_PROFILE=gitpolestar\n'

  it('stops before any tool runs when a value is missing', () => {
    for (const env of [{}, { CSC_NAME: 'Mina' }, { CSC_NAME: 'Mina', APPLE_API_KEY: '/x' }, { CSC_NAME: 'Mina', APPLE_ID: 'x' }, { CSC_NAME: 'Mina', APPLE_KEYCHAIN_PROFILE: 'p', APPLE_ID: 'x', APPLE_APP_SPECIFIC_PASSWORD: 'x', APPLE_TEAM_ID: 'x' }] as Record<string, string>[]) {
      const r = run(env)
      expect([r.code, r.calls]).toEqual([1, []])
      expect(r.out).toContain('✕')
    }
  })
  it('reads release.env as text: other people must not read it, unknown names and commands do nothing', () => {
    saved(GOOD, 0o644)
    expect(run({}).out).toContain('600')
    saved(`${GOOD}PATH=/nowhere\n`)
    expect(run({}).out).toContain('PATH')
    saved('CSC_NAME=$(touch "$HOME/ran")\nAPPLE_KEYCHAIN_PROFILE=p\n')
    expect(run({}).code).toBe(1)
    expect(existsSync(join(dir, 'ran'))).toBe(false)
  })
  it('--check looks and does not build or send', () => {
    saved(GOOD)
    const r = run({}, '--check')
    expect(r.code).toBe(0)
    expect(r.calls.some((c) => /^npm|submit|--sign/.test(c))).toBe(false)
    expect(run({ CSC_NAME: 'Nobody' }, '--check').code).toBe(1)
    expect(run({ FAIL: 'history' }, '--check').out).toContain('로그인 실패')
  })
  it('builds, then signs · notarizes · staples · checks the dmg, in that order', () => {
    saved(GOOD)
    const r = run({})
    expect([r.code, r.out]).toEqual([0, expect.stringContaining('sha256')])
    const at = (s: string): number => r.calls.findIndex((c) => c.includes(s))
    const order = ['npm run dist', `codesign --force --sign ${B}`, 'notarytool submit', 'stapler staple', 'spctl -a -vvv -t install'].map(at)
    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(r.calls[at('notarytool submit')]).toContain('--keychain-profile gitpolestar --wait')
  })
  it('a refused dmg or another certificate is a failure', () => {
    saved(GOOD)
    const no = run({ NOTARY: 'Invalid' })
    expect(no.code).toBe(1)
    expect(no.calls.some((c) => c.includes('notarytool log job-1'))).toBe(true)
    expect(no.calls.some((c) => c.includes('stapler staple'))).toBe(false)
    rmSync(log)
    const other = run({ AUTHORITY: 'Apple Development' })
    expect(other.code).toBe(1)
    expect(other.calls.some((c) => c.includes('submit'))).toBe(false)
  })
})
