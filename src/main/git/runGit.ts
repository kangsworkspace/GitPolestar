import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { redact } from '../../shared/redact'
import type { CommandRecord } from '../../shared/types'

// Every git call goes through here. Args are always an array — never a shell string.
// Reads run concurrently; writes go through the per-repo queue (./queue.ts) on top of this.

export interface GitResult {
  code: number | null
  stdout: string
  stderr: string
  ms: number
  /** Why the process was killed, if it was */
  killed?: 'timeout' | 'cancel'
  /** stdout passed maxBytes: git was stopped, stdout holds the first maxBytes */
  truncated?: boolean
  /** stdout bytes as they came (only with RunOptions.raw) */
  raw?: Buffer
}

export interface RunOptions {
  /** Kill after this many ms. Default 30 s for reads; 0 = never (writes — see onSlow). */
  timeoutMs?: number
  /** Don't report to the command bar (internal probes). */
  quiet?: boolean
  /** Called with each stderr chunk (git --progress writes there). */
  onStderr?: (chunk: string) => void
  /** Called once if the command is still running after slowMs (default 30 s). */
  onSlow?: () => void
  slowMs?: number
  /** Kill when aborted (「중단」). */
  signal?: AbortSignal
  /** Marks the command as a write for the command line. */
  write?: boolean
  /** Extra environment, on top of GIT_ENV */
  env?: Record<string, string>
  /** Stop reading after this many bytes of stdout (big diffs) */
  maxBytes?: number
  /** Also return stdout as bytes (binary blobs) */
  raw?: boolean
}

type Listener = (rec: CommandRecord) => void
const listeners = new Set<Listener>()
let nextId = 1

export function onCommand(l: Listener): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

/**
 * Report a command record (also used by the log stream and blocked commands). Every record passes
 * here, so this is where a token in an address or in git's output is masked (shared/redact.ts).
 */
export function report(rec: CommandRecord): void {
  const safe = { ...rec, args: rec.args.map(redact), ...(rec.stderr ? { stderr: redact(rec.stderr) } : {}) }
  for (const l of listeners) l(safe)
}

export function newCommandId(): number {
  return nextId++
}

export const GIT_ENV = {
  GIT_TERMINAL_PROMPT: '0',
  // ssh must not ask either: no askpass program, and the process has no terminal (detached).
  SSH_ASKPASS_REQUIRE: 'never',
  LANG: 'C',
  LC_ALL: 'C',
  // Reading must not take index.lock and race with the user's terminal.
  GIT_OPTIONAL_LOCKS: '0',
  GIT_PAGER: 'cat'
}

let gitPath: string | undefined

/** 설정 › 일반 › git (M5): the git the app runs. Empty = TAIL_GIT, else `git` on PATH. */
export function setGitPath(p: string | undefined): void {
  gitPath = p?.trim() || undefined
}

export function gitBinary(): string {
  return gitPath || process.env.TAIL_GIT || 'git'
}

export function gitEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  return { ...process.env, ...GIT_ENV, ...(extra ?? {}) }
}

/**
 * `detached` puts git in its own session without a controlling terminal, so nothing it starts
 * (ssh passphrase / host-key prompts, a hook reading the tty) can sit waiting for input even
 * when the app was started from a terminal (`npm run dev`). They fail fast instead.
 */
export function spawnGit(repo: string, args: string[], extraEnv?: Record<string, string>): ChildProcess {
  return spawn(gitBinary(), args, { cwd: repo, env: gitEnv(extraEnv), stdio: ['ignore', 'pipe', 'pipe'], detached: true })
}

/** Kill git and whatever it started (ssh, hooks): the whole process group. */
export function killTree(child: ChildProcess, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (child.pid === undefined) return
  try {
    process.kill(-child.pid, signal)
  } catch {
    child.kill(signal)
  }
}

/** What fits on one command line (macOS: 1 MB, the environment included). */
const ARG_BYTES = 200_000
/** They read their paths from a file; `clean` does not, so it runs in parts. */
const FROM_FILE = new Set(['add', 'restore', 'reset', 'rm', 'checkout', 'stash'])

/** Very many paths: more than a command line takes. null = it fits. */
function tooLong(args: string[]): { head: string[]; paths: string[] } | null {
  if (args.length < 1000) return null
  const at = args.indexOf('--')
  return at > 0 && args.reduce((n, a) => n + Buffer.byteLength(a) + 9, 0) > ARG_BYTES ? { head: args.slice(0, at), paths: args.slice(at + 1) } : null
}

export async function runGit(repo: string, args: string[], opts: RunOptions = {}): Promise<GitResult> {
  const long = tooLong(args)
  if (!long || !(FROM_FILE.has(long.head[0]) || long.head[0] === 'clean')) return runOne(repo, args, opts)
  const shown = [...long.head, '--', ...long.paths.slice(0, 3), `… ${long.paths.length}`]
  if (FROM_FILE.has(long.head[0])) {
    const dir = await mkdtemp(join(tmpdir(), 'tail-paths-'))
    try {
      const file = join(dir, 'paths')
      await writeFile(file, long.paths.join('\0'))
      return await runOne(repo, [...long.head, `--pathspec-from-file=${file}`, '--pathspec-file-nul'], opts, shown)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  let last!: GitResult
  for (let i = 0; i < long.paths.length; i += 1000) {
    last = await runOne(repo, [...long.head, '--', ...long.paths.slice(i, i + 1000)], opts, shown)
    if (last.code !== 0) break
  }
  return last
}

function runOne(repo: string, argv: string[], opts: RunOptions, args = argv): Promise<GitResult> {
  const started = Date.now()
  const t0 = performance.now()
  const id = nextId++
  const rec = (code: number | null, ms: number, extra: Partial<CommandRecord> = {}): CommandRecord => ({
    id,
    repo,
    args,
    code,
    ms,
    startedAt: started,
    ...(opts.write ? { write: true } : {}),
    ...extra
  })
  // Writes show up on the command line while they run; reads only when done.
  if (!opts.quiet && opts.write) report(rec(null, 0, { running: true }))
  return new Promise((resolve) => {
    let settled = false
    let killed: GitResult['killed']
    const out: Buffer[] = []
    const err: Buffer[] = []
    let child: ChildProcess
    try {
      child = spawnGit(repo, argv, opts.env)
    } catch (e) {
      // Never even started (a command line that is too long): a failure like any other.
      const stderr = String((e as Error).message)
      if (!opts.quiet) report(rec(null, 0, { stderr }))
      return resolve({ code: null, stdout: '', stderr, ms: 0 })
    }
    const kill = (why: 'timeout' | 'cancel') => {
      if (settled) return
      killed = why
      killTree(child)
      // A hook may ignore SIGTERM.
      setTimeout(() => !settled && killTree(child, 'SIGKILL'), 2000).unref?.()
    }
    const timeoutMs = opts.timeoutMs ?? 30_000
    const timer = timeoutMs > 0 ? setTimeout(() => kill('timeout'), timeoutMs) : null
    const slow = opts.onSlow ? setTimeout(() => !settled && opts.onSlow?.(), opts.slowMs ?? 30_000) : null
    const onAbort = () => kill('cancel')
    if (opts.signal) {
      if (opts.signal.aborted) onAbort()
      else opts.signal.addEventListener('abort', onAbort, { once: true })
    }
    let size = 0
    let truncated = false
    child.stdout!.on('data', (b: Buffer) => {
      if (truncated) return
      out.push(b)
      size += b.length
      if (opts.maxBytes && size > opts.maxBytes) {
        truncated = true
        killTree(child)
      }
    })
    child.stderr!.on('data', (b: Buffer) => {
      err.push(b)
      opts.onStderr?.(b.toString('utf8'))
    })
    const finish = (code: number | null, extraErr = '') => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (slow) clearTimeout(slow)
      opts.signal?.removeEventListener('abort', onAbort)
      const ms = Math.round(performance.now() - t0)
      // Failure bands show this text: no credential from a remote's address.
      let stderr = redact(Buffer.concat(err).toString('utf8') + extraErr)
      if (killed) stderr += `\nTail: ${killed === 'cancel' ? 'canceled' : 'timeout'}`
      const exit = killed ? null : truncated ? 0 : code
      if (!opts.quiet) report(rec(exit, ms, exit === 0 ? {} : { stderr: stderr.slice(-2000) }))
      const stdout = Buffer.concat(out)
      resolve({
        code: exit,
        stdout: (truncated ? stdout.subarray(0, opts.maxBytes) : stdout).toString('utf8'),
        stderr,
        ms,
        ...(killed ? { killed } : {}),
        ...(truncated ? { truncated } : {}),
        ...(opts.raw ? { raw: stdout } : {})
      })
    }
    child.on('error', (e) => finish(null, String(e.message)))
    child.on('close', (code) => finish(code))
  })
}
