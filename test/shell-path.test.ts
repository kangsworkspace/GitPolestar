// The PATH of the user's terminal for an app opened from Finder (0.1.11): hooks that call node, git-lfs, gpg.
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { Hub } from '../src/main/git/hub'
import { mergePath, needsShellPath, readShellPath, startShellPath } from '../src/main/shellPath'
import { cleanup, git, hook, repo, tmp } from './helpers/repo'

const PATH = process.env.PATH
afterEach(() => void (process.env.PATH = PATH))
afterAll(cleanup)

const script = (text: string, name = 'sh') => {
  const p = join(tmp(), name)
  writeFileSync(p, `#!/bin/sh\n${text}\n`)
  chmodSync(p, 0o755)
  return p
}
/** A login shell whose startup files talk and add a folder to PATH. */
const shellWith = (dir: string, more = '') => script(`${more}\necho "Welcome back"\nPATH="${dir}:/usr/bin:/bin"; export PATH\nshift\n/bin/sh -c "$1"\necho bye`)

describe('needsShellPath', () => {
  it('only the installed app, not from a terminal, never in a test or the visual check', () => {
    expect(needsShellPath({}, true)).toBe(true)
    expect(needsShellPath({}, false)).toBe(false)
    expect(needsShellPath({ TERM: 'xterm-256color' }, true)).toBe(false)
    expect(needsShellPath({ TAIL_PROFILE_DIR: '/x' }, true)).toBe(false)
    expect(needsShellPath({ TAIL_SMOKE_OUT: '/x' }, true)).toBe(false)
  })
})

describe('mergePath', () => {
  it("the terminal's order first, then what only the app had; no doubles, no relative folders", () => {
    expect(mergePath('/opt/homebrew/bin:/usr/bin:.::/bin', '/usr/bin:/bin:/sbin')).toBe('/opt/homebrew/bin:/usr/bin:/bin:/sbin')
  })
})

describe('readShellPath', () => {
  it('reads PATH out of whatever the startup files print', async () => {
    expect(await readShellPath(shellWith('/my/tools'))).toBe('/my/tools:/usr/bin:/bin')
  })

  it('the real zsh and bash answer', async () => {
    for (const sh of ['/bin/zsh', '/bin/bash']) expect(await readShellPath(sh), sh).toContain('/usr/bin')
  })

  it('a shell that hangs, fails or is not there: null, in time', async () => {
    const t0 = Date.now()
    expect(await readShellPath(script('sleep 30'), 300)).toBeNull()
    expect(Date.now() - t0).toBeLessThan(5000)
    expect(await readShellPath(script('exit 3'))).toBeNull()
    expect(await readShellPath('/no/such/shell')).toBeNull()
  })
})

describe('a commit hook that needs a tool only the terminal knows', () => {
  const setup = () => {
    const tool = script('exit 0', 'my-node')
    const r = repo()
    hook(join(r, '.git'), 'pre-commit', 'my-node --version')
    writeFileSync(join(r, 'a.txt'), 'a\n')
    git(r, 'add', 'a.txt')
    return { r, dir: join(tool, '..') }
  }
  const commit = (r: string) => new Hub({ changed: () => undefined, state: () => undefined }).write(r, { kind: 'commit', message: 'x', amend: false })

  it('fails on the short PATH, passes once the PATH was read — even when committed at once', async () => {
    const { r, dir } = setup()
    process.env.PATH = '/usr/bin:/bin:/usr/sbin:/sbin'
    expect((await commit(r)).ok).toBe(false)
    // Not awaited: the write itself waits for it.
    void startShellPath(shellWith(dir, 'sleep 0.5'))
    const res = await commit(r)
    expect(res.ok, res.stderr).toBe(true)
    expect(process.env.PATH.split(':')[0]).toBe(dir)
    expect(process.env.PATH).toContain('/usr/sbin')
  })
})
