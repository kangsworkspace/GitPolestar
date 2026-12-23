// Signing and releasing (scripts/builder-config.cjs · release.sh). Every Apple tool and gh here is a fake on PATH, and
// `origin` is a folder: nothing is signed with a real certificate, nothing is sent, GitHub is never asked.
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

type Config = { extends: string; publish: { provider: string; owner: string; repo: string } | null; extraMetadata?: { selfUpdate: boolean }; forceCodeSigning?: boolean; mac?: { identity: string; hardenedRuntime: boolean; notarize: boolean } }
const { config, releases } = createRequire(import.meta.url)('../scripts/builder-config.cjs') as {
  config: (env: Record<string, string>, list?: () => string, origin?: () => string) => Config
  releases: (origin?: () => string) => string | null
}

const A = 'A'.repeat(40)
const B = 'B'.repeat(40)
const C = 'C'.repeat(40)
const LIST = `  1) ${A} "Apple Development: Mina (AAAAA11111)"
  2) ${B} "Developer ID Application: Mina (BBBBB22222)"
     2 valid identities found
`

const SHOP = (): string => 'https://github.com/shop/shop-web.git\n'
const PUBLISH = { provider: 'github', owner: 'shop', repo: 'shop-web' }

describe('builder-config', () => {
  it('no CSC_NAME: the yml as it is, and the keychain is not read', () => {
    const never = (): string => {
      throw new Error('read')
    }
    const plain = { extends: 'electron-builder.yml', publish: PUBLISH }
    expect(config({}, never, SHOP)).toEqual(plain)
    expect(config({ CSC_NAME: ' ', APPLE_ID: 'x' }, never, SHOP)).toEqual(plain)
  })
  it('CSC_NAME: Developer ID + hardened runtime, notarized only with a login', () => {
    expect(config({ CSC_NAME: 'Mina' }, () => LIST, SHOP)).toEqual({
      extends: 'electron-builder.yml',
      publish: PUBLISH,
      extraMetadata: { selfUpdate: true },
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
  it('updates come from the origin of the clone, and electron-builder itself never uploads', () => {
    for (const url of ['https://github.com/shop/shop-web.git\n', 'https://github.com/shop/shop-web', 'git@github.com:shop/shop-web.git', 'ssh://git@github.com/shop/shop-web.git'])
      expect(releases(() => url)).toBe('shop/shop-web')
    for (const url of ['/tmp/shop-web.git', 'https://github.com.shop.test/a/b', 'https://gitlab.com/shop/shop-web', '']) expect(releases(() => url)).toBe(null)
    expect(
      config({}, undefined, () => {
        throw new Error('no origin')
      }).publish
    ).toBe(null)
    const { scripts } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { scripts: Record<string, string> }
    for (const k of ['build', 'dist']) expect(scripts[k]).toMatch(/--publish never$/)
  })
})

const VERSION = (JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as { version: string }).version
const TAG = `v${VERSION}`

describe('release.sh', () => {
  let dir: string
  let log: string
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', join(dir, 'repo'), '-c', 'user.name=mina', '-c', 'user.email=mina@shop-web.test', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH, HOME: dir }
    }).trim()
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'release-'))
    log = join(dir, 'calls')
    for (const d of ['bin', 'repo/scripts']) mkdirSync(join(dir, d), { recursive: true })
    for (const f of ['scripts/release.sh', 'scripts/release-note.mjs', 'scripts/builder-config.cjs', 'package.json', '.gitignore', 'CHANGELOG.md', 'CHANGELOG.en.md']) writeFileSync(join(dir, 'repo', f), readFileSync(resolve(f)))
    // A release as it should be: clean main = origin/main, the tag there too.
    execFileSync('git', ['init', '-q', '--bare', join(dir, 'origin.git')])
    execFileSync('git', ['init', '-q', '-b', 'main', join(dir, 'repo')])
    git('add', '.')
    git('commit', '-q', '-m', 'release')
    git('tag', '-a', TAG, '-m', TAG)
    // The address is GitHub's, what git talks to is the folder.
    git('remote', 'add', 'origin', SHOP().trim())
    git('config', `url.${join(dir, 'origin.git')}.insteadOf`, SHOP().trim())
    git('push', '-q', 'origin', 'main', TAG)
    const tool = (name: string, body: string): void => {
      writeFileSync(join(dir, 'bin', name), `#!/bin/sh\necho "${name} $*" >> "$CALLS"\n${body}\n`)
      chmodSync(join(dir, 'bin', name), 0o755)
    }
    tool('security', `cat <<'X'\n${LIST}X`)
    tool('xcrun', `[ "$1 $2" = "notarytool submit" ] && printf '{"id":"job-1","status":"%s"}' "\${NOTARY:-Accepted}"; [ "$1 $2" != "notarytool $FAIL" ]`)
    tool('codesign', `[ "$1" = -dvv ] && printf 'CodeDirectory flags=0x10000(runtime)\\nAuthority=%s Application: Mina\\nTimestamp=now\\n' "\${AUTHORITY:-Developer ID}" >&2; exit 0`)
    tool('spctl', 'exit 0')
    tool('gh', `[ "$1 $2" = "release view" ] && exit "\${RELEASED:-1}"; [ "$1 $2" = "release create" ] && { for a; do [ "$p" = --notes-file ] && cp "$a" "$CALLS.notes"; case $a in */GitPolestar-arm64.dmg) [ -z "$KEEP" ] || cp "$a" "$KEEP";; esac; p=$a; done; exit "\${UPLOAD:-0}"; }; [ "$1 $2" = "auth status" ] && exit "\${GH_AUTH:-0}"; exit 1`)
    tool(
      'npm',
      `A=release/mac-arm64/GitPolestar.app; F=GitPolestar-${VERSION}-arm64
mkdir -p $A/Contents/Resources; printf 'owner: shop\\nrepo: shop-web\\n' > $A/Contents/Resources/app-update.yml
echo dmg > release/$F.dmg; /usr/bin/ditto -ck --keepParent $A release/$F.zip; echo map > release/$F.zip.blockmap
printf 'version: ${VERSION}\npath: %s.zip\nsha512: %s\n' $F "$(openssl dgst -sha512 -binary release/$F.zip | base64 | tr -d '\n')" > release/latest-mac.yml
[ -z "$SPOIL" ] || eval "$SPOIL"`
    )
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
  /** Was anything signed, sent or uploaded? */
  const acted = (calls: string[]): string[] => calls.filter((c) => /^npm|submit|--sign|release create/.test(c))

  it('a release is main · clean · origin/main · the tag — anything else stops before signing', () => {
    saved(GOOD)
    const stops = (why: string, env: Record<string, string> = {}): void => {
      const r = run(env)
      expect([why, r.code, acted(r.calls)]).toEqual([why, 1, []])
      expect(r.out).toContain(why)
    }
    const file = join(dir, 'repo/package.json')
    const text = readFileSync(file, 'utf8')

    git('switch', '-q', '-c', 'develop')
    stops('main 브랜치가 아님')
    git('switch', '-q', '--detach', 'main')
    stops('main 브랜치가 아님')
    git('switch', '-q', 'main')

    writeFileSync(file, `${text}\n`)
    stops('커밋하지 않은 변경')
    writeFileSync(file, text)

    stops('gh 로그인', { GH_AUTH: '1' })
    stops('이미 있음', { RELEASED: '0' })

    git('push', '-q', 'origin', `:refs/tags/${TAG}`)
    stops('origin 에 없거나')
    git('tag', '-d', TAG)
    stops(`태그 ${TAG} 가 없음`)

    // One commit ahead, with the tag on it: not pushed yet.
    git('commit', '-q', '--allow-empty', '-m', 'more')
    git('tag', TAG)
    stops('origin/main 과 다른')
    git('push', '-q', 'origin', 'main')
    // The tag of the old commit on origin, the new one here.
    git('push', '-q', 'origin', `HEAD~1:refs/tags/${TAG}`)
    stops('다른 커밋')
    git('push', '-q', '-f', 'origin', TAG)
    expect(run({}).code).toBe(0)

    rmSync(log)
    git('remote', 'set-url', 'origin', join(dir, 'origin.git'))
    stops('GitHub 저장소가 아님')
    git('remote', 'set-url', 'origin', join(dir, 'gone.git'))
    stops('origin 을 읽지 못함')
  })
  it('--check works on any branch; the way around the guards warns and never uploads', () => {
    saved(GOOD)
    git('switch', '-q', '-c', 'feature/x')
    expect(run({}, '--check').code).toBe(0)
    const r = run({ GITPOLESTAR_RELEASE_ALLOW_ANY_BRANCH: '1' })
    expect(r.code).toBe(0)
    expect(r.out).toContain('!! 시험 빌드')
    expect(r.out).toContain('올리지 않음')
    expect(r.calls.some((c) => c.includes('notarytool submit'))).toBe(true)
    expect(r.calls.some((c) => c.startsWith('gh'))).toBe(false)
    expect(run({}, '--chekc').out).toContain('모르는 선택지')
  })
  it('a version nobody wrote about stops before signing', () => {
    saved(GOOD)
    const f = join(dir, 'repo/CHANGELOG.en.md')
    writeFileSync(f, readFileSync(f, 'utf8').replace(`## ${VERSION} ·`, '## 9.9.9 ·'))
    git('commit', '-q', '-am', 'no note')
    git('tag', '-f', '-a', TAG, '-m', TAG)
    git('push', '-q', '-f', 'origin', 'main', TAG)
    const r = run({})
    expect(r.code).toBe(1)
    expect(r.out).toContain('CHANGELOG')
    expect(r.calls.some((c) => c.startsWith('npm') || c.includes('submit'))).toBe(false)
  })
  it('uploads a draft last: dmg · zip · blockmap · latest-mac.yml, --prerelease when asked', () => {
    saved(GOOD)
    const r = run({})
    const last = r.calls.at(-1)!
    expect(last).toMatch(/^gh release create /)
    for (const s of [TAG, `-arm64.dmg `, `-arm64.zip `, '-arm64.zip.blockmap ', 'latest-mac.yml ', '--draft', '--verify-tag', '--repo shop/shop-web']) expect(last).toContain(s)
    expect(last).not.toContain('--prerelease')
    expect(run({}, '--prerelease').calls.at(-1)).toContain('--prerelease')
    const no = run({ UPLOAD: '1' })
    expect(no.code).toBe(1)
    expect(no.out).toContain('다시 빌드하지 말고')
  })
  it('the notes begin with which file to take; gh writes the rest after it', () => {
    saved(GOOD)
    const r = run({})
    const last = r.calls.at(-1)!
    expect(last).toMatch(/--notes-file \S+ --generate-notes$/)
    const dmg = 'GitPolestar-arm64.dmg'
    const notes = readFileSync(`${log}.notes`, 'utf8')
    expect(notes.startsWith('## 받기 · Download\n')).toBe(true)
    expect(notes).toContain(`**macOS (Apple Silicon)** → [\`${dmg}\`](https://github.com/shop/shop-web/releases/latest/download/${dmg})`)
    expect(notes).toContain(`Download **\`${dmg}\`** only`)
    for (const s of ['`.zip`', '`.blockmap`', '`latest-mac.yml`', 'No Intel build yet', `\`GitPolestar-${VERSION}-arm64.dmg\` is the same file`]) expect(notes).toContain(s)
    // What changed comes from CHANGELOG.md · CHANGELOG.en.md, the same words the app shows.
    const told = execFileSync('node', [resolve('scripts/release-note.mjs'), VERSION], { encoding: 'utf8' }).trim()
    expect(told.length).toBeGreaterThan(50)
    expect(notes).toContain(told)
    // Nothing of this Mac: no folder of the build, no home.
    expect(notes).not.toMatch(/release\/|\/Users\/|\/var\/|\/tmp\//)
    // The file is gone with the temp folder once the script ends.
    expect(existsSync(last.match(/--notes-file (\S+)/)![1])).toBe(false)
  })
  it('one address for the newest dmg: the same file under a name without the version, and the update does not know it', () => {
    saved(GOOD)
    // The fake gh keeps what it was given under the fixed name.
    const r = run({ KEEP: join(dir, 'kept.dmg') })
    const last = r.calls.at(-1)!
    const sent = last.split(' ').filter((a) => /\.(dmg|zip|blockmap|yml)$/.test(a)).map((a) => a.split('/').at(-1))
    expect(sent).toEqual([`GitPolestar-${VERSION}-arm64.dmg`, `GitPolestar-${VERSION}-arm64.zip`, `GitPolestar-${VERSION}-arm64.zip.blockmap`, 'latest-mac.yml', 'GitPolestar-arm64.dmg'])
    const release = join(dir, 'repo/release')
    expect(readFileSync(join(dir, 'kept.dmg'))).toEqual(readFileSync(join(release, `GitPolestar-${VERSION}-arm64.dmg`)))
    // Updates: the .zip of this version, as before.
    const yml = readFileSync(join(release, 'latest-mac.yml'), 'utf8')
    expect(yml).toContain(`path: GitPolestar-${VERSION}-arm64.zip`)
    expect(yml).not.toContain('GitPolestar-arm64')
    // The copy is not left in release/: the next build finds one .dmg there.
    expect(existsSync(join(release, 'GitPolestar-arm64.dmg'))).toBe(false)

    // A pre-release is not "latest": the file is there, the notes give the address of this release.
    rmSync(log)
    const pre = run({}, '--prerelease')
    expect(pre.calls.at(-1)).toContain('/GitPolestar-arm64.dmg ')
    const own = `GitPolestar-${VERSION}-arm64.dmg`
    expect(readFileSync(`${log}.notes`, 'utf8')).toContain(`[\`${own}\`](https://github.com/shop/shop-web/releases/download/${TAG}/${own})`)
  })
  it('an update file that is missing or does not match: nothing is uploaded', () => {
    saved(GOOD)
    for (const [spoil, why] of [
      ['rm release/*.zip', '.zip'],
      ['rm release/*.blockmap', '.blockmap'],
      ['rm release/latest-mac.yml', 'latest-mac.yml'],
      ['rm release/mac-arm64/GitPolestar.app/Contents/Resources/app-update.yml', 'app-update.yml'],
      ['echo owner: else > release/mac-arm64/GitPolestar.app/Contents/Resources/app-update.yml', 'shop/shop-web'],
      [`echo more >> release/GitPolestar-${VERSION}-arm64.zip`, 'sha512'],
      ["sed -i '' 's/^version: .*/version: 0.0.1/' release/latest-mac.yml", '버전']
    ]) {
      const r = run({ SPOIL: spoil })
      expect([spoil, r.code]).toEqual([spoil, 1])
      expect(r.out).toMatch(new RegExp(`✕.*${why}`))
      expect(r.calls.some((c) => /submit|release create/.test(c))).toBe(false)
    }
  })
  it('builds, then signs · notarizes · staples · checks the dmg, in that order', () => {
    saved(GOOD)
    const r = run({})
    expect([r.code, r.out]).toEqual([0, expect.stringContaining('sha256')])
    const at = (s: string): number => r.calls.findIndex((c) => c.includes(s))
    const order = ['npm run dist', `codesign --force --sign ${B}`, 'notarytool submit', 'stapler staple', 'spctl -a -vvv -t install', 'gh release create'].map(at)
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
