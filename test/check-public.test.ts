import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, git, tmp } from './helpers/repo'

// scripts/check-public.mjs — what must never reach a public repository. Every sample is put together
// here from pieces, so this file itself passes the check. The word list is a temp file, never the real one.

const CHECK = resolve('scripts/check-public.mjs')
const WORD = 'zebra' + 'corp'
const KO = '가짜' + '회사'

afterEach(cleanup)

function words(): string {
  const f = join(tmp(), 'forbidden.txt')
  writeFileSync(f, `# comment\n${WORD}\n${KO}\n`)
  return f
}
function run(root: string, args: string[] = [], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [CHECK, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '', GITPOLESTAR_FORBIDDEN: words(), ...env } })
  return { code: r.status, out: r.stdout + r.stderr }
}
function put(root: string, file: string, text: string | Buffer) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

const BAD: [string, string, string][] = [
  ['token', 'a.ts', 'const t = "' + 'gh' + 'p_' + 'a1B2'.repeat(9) + '"'],
  ['token', 'a.ts', 'github' + '_pat_' + 'A1b2C3d4'.repeat(4)],
  ['token', 'a.ts', 'AK' + 'IA' + 'ABCDEFGH12345678'],
  ['token', 'a.ts', 'xo' + 'xb-1234567890-abc'],
  ['private-key', 'a.txt', '-----BEGIN OPENSSH ' + 'PRIVATE KEY-----'],
  ['assigned-secret', 'a.ts', 'const pass' + 'word = "hunter2hunter2"'],
  ['assigned-secret', 'a.sh', 'API_TO' + 'KEN=abcd1234efgh'],
  ['url-login', 'a.md', 'https://mina:' + 'abc123' + '@github.com/a/b'],
  ['entropy', 'a.ts', 'q7ZpL2xV9bKd4RtW' + '8sNfY3mHc6JgT1uA5eQo'],
  ['email', 'a.md', 'mina@' + 'realmail.com'],
  ['phone', 'a.md', '01' + '0-1234-5678'],
  ['phone', 'a.md', '+8' + '2 1' + '0-1234-5678'],
  ['home-path', 'a.ts', '/Use' + 'rs/mina/Documents'],
  ['host-name', 'a.ts', 'mina@Minas-Ma' + 'cBook-Air.local'],
  ['forbidden-word', 'a.ts', `// for ${WORD.toUpperCase()} only`],
  ['forbidden-word', 'a.ts', `// ${KO}에서 씀`],
  ['forbidden-word', `docs/${WORD}.md`, 'x'],
  ['env-file', '.env', 'A=1'],
  ['env-file', 'app/.env.local', 'A=1'],
  ['key-file', 'certs/a.pem', 'x'],
  ['key-file', 'id_' + 'rsa', 'x'],
  ['build-output', 'release/x.txt', 'x'],
  ['build-output', 'GitPolestar.dmg', 'x'],
  ['log-file', 'debug.log', 'x']
]

describe('check-public', () => {
  it.each(BAD)('%s · %s', (rule, file, text) => {
    const d = tmp()
    put(d, file, `ok\n${text}\n`)
    const r = run(d)
    expect(r.code).toBe(1)
    expect(r.out).toContain(rule)
    // The place is printed, never what matched.
    if (text.length > 3) expect(r.out).not.toContain(text)
    expect(r.out.toLowerCase()).not.toContain(WORD)
    expect(r.out).not.toContain(KO)
  })

  it('latest-mac.yml is a file name, the rest of the line is still read', () => {
    const d = tmp()
    put(d, 'a.ts', 'release/latest-mac.yml\n')
    expect(run(d).code).toBe(0)
    put(d, 'a.ts', 'latest-mac.yml on minas-ma' + 'c\n')
    expect(run(d).out).toContain('host-name')
  })

  it('big · binary · a picture with text inside', () => {
    const d = tmp()
    put(d, 'big.txt', 'a\n'.repeat(3 * 1024 * 1024))
    put(d, 'blob.dat', Buffer.from([1, 0, 2, 0]))
    const chunk = (type: string, data: Buffer) => Buffer.concat([Buffer.from([0, 0, 0, data.length]), Buffer.from(type), data, Buffer.alloc(4)])
    put(d, 'a.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', Buffer.alloc(13)), chunk('tEXt', Buffer.from('Author\0x'))]))
    const r = run(d)
    expect(r.out).toContain('big.txt  over-5MB')
    expect(r.out).toContain('blob.dat  binary')
    expect(r.out).toContain('a.png  image-text')
  })

  it('ordinary files pass: fake mails · noreply · words inside other words · the README address', () => {
    const d = tmp()
    const id = 'zebra' + 'corp'
    put(d, 'README.md', `git clone https://github.com/${id}/GitPolestar.git\n`)
    put(d, 'README.en.md', `[![release](https://img.shields.io/github/v/release/${id}/GitPolestar)](https://github.com/${id}/GitPolestar/releases/latest)\n`)
    put(d, 'a.ts', `mina@shop-web.test 7+mina@users.noreply.github.com git@github.com:shop/a.git\n${WORD}s ~/Library https://mina@github.com/a/b\n`)
    expect(run(d)).toMatchObject({ code: 0 })
    put(d, 'README.md', `by ${id}\n`)
    expect(run(d).out).toContain('README.md:1  forbidden-word')
    // Only there: the same address in another file is the account name again.
    put(d, 'docs.md', `https://github.com/${id}/GitPolestar\n`)
    expect(run(d).out).toContain('docs.md:1  forbidden-word')
  })

  it('the website address passes in the README, there only; the word on its own does not', () => {
    const d = tmp()
    const word = 'Health' + 'yCode'
    const site = `gitpolestar.${word.toLowerCase()}.ai.kr`
    const list = join(tmp(), 'forbidden.txt')
    writeFileSync(list, `${word}\n`)
    const env = { GITPOLESTAR_FORBIDDEN: list }
    put(d, 'README.md', `[소개 페이지 · ${site}](https://${site})\n`)
    put(d, 'README.en.md', `[Website · ${site}](https://${site.toUpperCase()}/en)\n`)
    expect(run(d, [], env)).toMatchObject({ code: 0 })
    // The domain without the app's name in front is the word again, and so is a longer host.
    put(d, 'README.md', `https://${word.toLowerCase()}.ai.kr\n`)
    expect(run(d, [], env).out).toContain('README.md:1  forbidden-word')
    put(d, 'README.md', `https://${site}.example.com\n`)
    expect(run(d, [], env).out).toContain('README.md:1  forbidden-word')
    put(d, 'README.md', 'ok\n')
    put(d, 'docs.md', `https://${site}\n`)
    expect(run(d, [], env).out).toContain('docs.md:1  forbidden-word')
  })

  it('ignored files are not published; no .git is made; nothing to check is not 「clean」', () => {
    const d = tmp()
    expect(run(d).code).toBe(2)
    put(d, '.gitignore', 'private/\n')
    put(d, 'private/a.txt', WORD)
    expect(run(d).code).toBe(0)
    expect(() => readFileSync(join(d, '.git/HEAD'))).toThrow()
  })

  it('no word list: a warning, the built-in rules still run', () => {
    const d = tmp()
    put(d, 'a.txt', 'ok')
    const none = { GITPOLESTAR_FORBIDDEN: join(d, 'none') }
    expect(run(d, [], none)).toMatchObject({ code: 0 })
    expect(run(d, [], none).out).toContain('목록 없음')
    put(d, 'b.pem', 'x')
    expect(run(d, [], none).code).toBe(1)
  })

  it('hooks: the staged content, the committer and the message are checked — a bad commit is not made', () => {
    const d = tmp()
    git(d, 'init', '-q', '-b', 'main')
    put(d, 'scripts/check-public.mjs', readFileSync(CHECK))
    for (const h of ['pre-commit', 'commit-msg']) {
      put(d, `scripts/hooks/${h}`, readFileSync(resolve('scripts/hooks', h)))
      execFileSync('chmod', ['+x', join(d, 'scripts/hooks', h)])
    }
    git(d, 'config', 'core.hooksPath', 'scripts/hooks')
    const env = { ...process.env, GITPOLESTAR_FORBIDDEN: words(), PATH: `${dirname(process.execPath)}:${process.env.PATH}` }
    const commit = (msg: string, more = {}) => spawnSync('git', ['commit', '-q', '-m', msg], { cwd: d, encoding: 'utf8', env: { ...env, ...more } })
    put(d, 'a.txt', WORD)
    git(d, 'add', '-A')
    // The working copy is clean again, the staged one is not.
    put(d, 'a.txt', 'ok')
    const bad = commit('start')
    expect(bad.status).not.toBe(0)
    expect(bad.stdout + bad.stderr).toContain('a.txt:1  forbidden-word')
    expect(bad.stdout + bad.stderr).not.toContain(WORD)
    git(d, 'add', '-A')
    expect(commit(`for ${WORD}`).status).not.toBe(0)
    expect(commit('start', { GIT_AUTHOR_EMAIL: 'mina@' + 'realmail.com' }).stderr).toContain('GIT_AUTHOR_IDENT  email')
    // The account name is fine inside its own noreply address (and as the name next to it), not elsewhere.
    const me = { GIT_AUTHOR_NAME: WORD, GIT_AUTHOR_EMAIL: `7+${WORD}@users.noreply.github.com` }
    expect(commit('start', { GIT_AUTHOR_NAME: WORD }).stderr).toContain('GIT_AUTHOR_IDENT  forbidden-word')
    expect(commit('start', me).status).toBe(0)
    expect(git(d, 'rev-list', '--count', 'HEAD').trim()).toBe('1')
  })
})
