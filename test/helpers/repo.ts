// Temp repositories for write tests (plan 「시험」: mktemp -d only; remotes are local bare repos).
// Importing this module points every git the tests start — including runGit's — at a fixed
// identity and no user/system config, so results don't depend on the machine.
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'mina',
  GIT_AUTHOR_EMAIL: 'mina@shop-web.test',
  GIT_COMMITTER_NAME: 'mina',
  GIT_COMMITTER_EMAIL: 'mina@shop-web.test'
})

const made: string[] = []

export function tmp(prefix = 'tail-test-'): string {
  const d = mkdtempSync(join(tmpdir(), prefix))
  made.push(d)
  return d
}

export function cleanup(): void {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true })
}

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

export function write(cwd: string, file: string, text: string): void {
  writeFileSync(join(cwd, file), text)
}

export function commit(cwd: string, file: string, msg: string): void {
  writeFileSync(join(cwd, file), msg + '\n', { flag: 'a' })
  git(cwd, 'add', '--', file)
  git(cwd, 'commit', '-q', '-m', msg)
}

/** A repository with one commit on main. */
export function repo(): string {
  const d = tmp()
  git(d, 'init', '-q', '-b', 'main')
  commit(d, 'README.md', 'init')
  return d
}

/** repo + a bare origin it has pushed main to (with upstream). */
export function repoWithOrigin(): { work: string; bare: string } {
  const work = repo()
  const bare = tmp('tail-bare-')
  git(bare, 'init', '-q', '--bare', '-b', 'main')
  git(work, 'remote', 'add', 'origin', bare)
  git(work, 'push', '-q', '-u', 'origin', 'main')
  return { work, bare }
}

export function hook(gitDir: string, name: string, script: string): void {
  const p = join(gitDir, 'hooks', name)
  writeFileSync(p, `#!/bin/sh\n${script}\n`)
  chmodSync(p, 0o755)
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
