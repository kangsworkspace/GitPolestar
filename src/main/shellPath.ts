// The PATH of the user's terminal. An app opened from Finder gets only /usr/bin:/bin:/usr/sbin:/sbin, so a
// commit hook that calls node, git-lfs or gpg failed there while the same commit worked in the terminal.
// The login shell is asked once at start; writes wait for its answer (hub.ts), reads do not.
import { spawn } from 'node:child_process'
import { userInfo } from 'node:os'
import { delimiter, isAbsolute } from 'node:path'
import { killTree } from './git/runGit'

const WAIT_MS = 5000
const MARK = '__GITPOLESTAR_PATH__'

/** Only the installed app, and not when a terminal started it. Tests · the visual check keep the PATH they were given. */
export function needsShellPath(env: NodeJS.ProcessEnv, packaged: boolean): boolean {
  return packaged && !env.TERM && !env.TAIL_PROFILE_DIR && !env.TAIL_SMOKE_OUT
}

/** The terminal's folders in its order, then what only the app had. A relative folder would mean the repository's own. */
export function mergePath(shell: string, own: string): string {
  return [...new Set([...shell.split(delimiter), ...own.split(delimiter)].filter((d) => isAbsolute(d)))].join(delimiter)
}

/**
 * PATH as a login + interactive shell sets it (nvm and the like live in .zshrc). `env` prints it, so any
 * shell's syntax does (fish keeps a list). null = no answer in time.
 */
export function readShellPath(shell: string, waitMs = WAIT_MS): Promise<string | null> {
  return new Promise((resolve) => {
    let out = ''
    const child = spawn(shell, ['-ilc', `/bin/echo ${MARK}; /usr/bin/env; /bin/echo ${MARK}`], {
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, DISABLE_AUTO_UPDATE: 'true', TERM: 'dumb' }
    })
    const done = (v: string | null) => {
      clearTimeout(timer)
      resolve(v)
    }
    const timer = setTimeout(() => {
      killTree(child, 'SIGKILL')
      done(null)
    }, waitMs)
    child.stdout.on('data', (b: Buffer) => {
      out += b.toString('utf8')
      // Something a startup file left running can hold the pipe open: the answer is enough.
      const [, env, end] = out.split(`${MARK}\n`)
      if (end !== undefined) done(/^PATH=(.+)$/m.exec(env)?.[1] ?? null)
    })
    child.on('error', () => done(null))
    child.on('close', () => done(null))
  })
}

let ready: Promise<void> = Promise.resolve()

/** Settled once PATH is what it will be. */
export const shellPathReady = (): Promise<void> => ready

function loginShell(): string {
  try {
    return process.env.SHELL || userInfo().shell || '/bin/zsh'
  } catch {
    return '/bin/zsh'
  }
}

export function startShellPath(shell = loginShell()): Promise<void> {
  ready = readShellPath(shell).then((p) => {
    if (p) process.env.PATH = mergePath(p, process.env.PATH ?? '')
  })
  return ready
}
