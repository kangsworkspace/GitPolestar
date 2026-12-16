// GitHub CLI (M4b): PR list and create. No token is stored — the user's logged-in `gh` is used.
// ⛔ Tests never run the real gh: they put a fake `gh` script first on PATH (test/helpers/fakeGh.ts).
import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { t } from '../shared/i18n'
import { createdUrl, noChecksAllowed, parsePrList, prCreateArgs, prListArgs, type GhState, type PrCreated, type PrDraft, type PullRequest } from '../shared/pr'
import { redact } from '../shared/redact'
import type { Result } from '../shared/types'
import { killTree, newCommandId, report } from './git/runGit'

/**
 * Where gh is: TAIL_GH, else PATH, else Homebrew's folders (a Finder-started app has a short PATH).
 * TAIL_GH=none = there is no gh. The visual check (TAIL_SMOKE_OUT) never looks for the real one:
 * it must be given a fake (scripts/fake-gh/gh) or it has none.
 */
export function findGh(env: NodeJS.ProcessEnv = process.env): string | null {
  return findTool('gh', env.TAIL_GH, env)
}

/**
 * Where Homebrew is (「gh 설치」, 12-14): TAIL_BREW, else PATH and Homebrew's folders. Tests · the
 * visual check never look for the real one (TAIL_PROFILE_DIR is a test profile).
 */
export function findBrew(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!env.TAIL_BREW && env.TAIL_PROFILE_DIR) return null
  return findTool('brew', env.TAIL_BREW, env)
}

/** `given` = none → no tool; a path → that file if it can run (a fake gh may appear after 「gh 설치」). */
function findTool(name: string, given: string | undefined, env: NodeJS.ProcessEnv): string | null {
  const runs = (p: string) => {
    try {
      accessSync(p, constants.X_OK)
      return true
    } catch {
      return false
    }
  }
  if (given) return given === 'none' || !runs(given) ? null : given
  if (env.TAIL_SMOKE_OUT || env.TAIL_NO_REAL_GH) return null
  const dirs = [...(env.PATH ?? '').split(delimiter), '/opt/homebrew/bin', '/usr/local/bin']
  for (const d of dirs) {
    if (d && runs(join(d, name))) return join(d, name)
  }
  return null
}

export interface GhRun {
  code: number | null
  stdout: string
  stderr: string
}

export interface GhOptions {
  quiet?: boolean
  /** What the command line shows instead of the real argv (temp files) */
  shown?: string[]
  /** Default 20 s; 0 = no limit (a push — the user can stop it) */
  timeoutMs?: number
  /** A write: on the command line while it runs */
  write?: boolean
  /** 「중단」 */
  signal?: AbortSignal
  env?: Record<string, string>
}

/** Run gh in the repository (detached, no prompts, 20 s), shown on the command line as 「gh …」. */
export function runGh(root: string, args: string[], opts: GhOptions = {}): Promise<GhRun> {
  const bin = findGh()
  if (!bin) return Promise.resolve({ code: null, stdout: '', stderr: 'gh not found' })
  const id = newCommandId()
  const started = Date.now()
  const shown = opts.shown ?? args
  const mark = opts.write ? { write: true } : {}
  if (opts.write && !opts.quiet) report({ id, repo: root, args: shown, code: null, ms: 0, startedAt: started, tool: 'gh', running: true, ...mark })
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      cwd: root,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_SPINNER_DISABLED: '1', NO_COLOR: '1', CLICOLOR: '0', ...opts.env }
    })
    const out: Buffer[] = []
    const err: Buffer[] = []
    let done = false
    const limit = opts.timeoutMs ?? 20_000
    const stop = () => {
      killTree(child)
      // A process started in that very moment misses the signal and keeps our pipe open (the same as runGit).
      setTimeout(() => !done && killTree(child, 'SIGKILL'), 2000).unref?.()
    }
    const timer = limit > 0 ? setTimeout(stop, limit) : undefined
    if (opts.signal?.aborted) stop()
    else opts.signal?.addEventListener('abort', stop, { once: true })
    child.stdout!.on('data', (b: Buffer) => out.push(b))
    child.stderr!.on('data', (b: Buffer) => err.push(b))
    const finish = (code: number | null, extra = '') => {
      if (done) return
      done = true
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', stop)
      const stderr = redact(Buffer.concat(err).toString('utf8') + extra)
      if (!opts.quiet) {
        report({ id, repo: root, args: shown, code, ms: Date.now() - started, startedAt: started, tool: 'gh', ...mark, ...(code === 0 ? {} : { stderr: stderr.slice(-2000) }) })
      }
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr })
    }
    child.on('error', (e) => finish(null, e.message))
    child.on('close', (code) => finish(code))
  })
}

/** Can the PR section work here? */
export async function ghState(root: string): Promise<GhState> {
  if (!findGh()) return { kind: 'missing' }
  const auth = await runGh(root, ['auth', 'status'], { quiet: true })
  if (auth.code !== 0) return { kind: 'login' }
  return { kind: 'ok' }
}

/** The line of a failed gh run worth showing */
export const lastLine = (r: GhRun): string => (r.stderr.trim().split('\n').pop() ?? '').trim() || t('err.ghExit', { code: r.code })

const NOT_GITHUB = /none of the git remotes|not a git repository|no git remotes|could not determine/i

export async function listPrs(root: string): Promise<{ state: GhState; prs: PullRequest[] }> {
  const state = await ghState(root)
  if (state.kind !== 'ok') return { state, prs: [] }
  let r = await runGh(root, prListArgs())
  if (r.code !== 0 && noChecksAllowed(r.stderr)) r = await runGh(root, prListArgs(false))
  if (r.code !== 0) {
    const text = lastLine(r)
    return { state: NOT_GITHUB.test(r.stderr) ? { kind: 'not-github', text } : { kind: 'error', text }, prs: [] }
  }
  try {
    return { state, prs: parsePrList(r.stdout) }
  } catch (e) {
    return { state: { kind: 'error', text: (e as Error).message }, prs: [] }
  }
}

/** `gh pr create` — the body through a temp file (shown as <메시지 파일>). */
export async function createPr(root: string, d: PrDraft): Promise<Result<PrCreated>> {
  const state = await ghState(root)
  if (state.kind === 'missing') return { ok: false, error: t('err.noGh') }
  if (state.kind === 'login') return { ok: false, error: t('pr.err.login') }
  const dir = await mkdtemp(join(tmpdir(), 'tail-msg-'))
  try {
    const file = join(dir, 'pr-body.md')
    await writeFile(file, d.body)
    const r = await runGh(root, prCreateArgs(d, file), { shown: prCreateArgs(d), timeoutMs: 60_000 })
    const url = createdUrl(r.stdout)
    // gh makes the PR first, then asks the reviewers: a URL with an error = made, but not all of it.
    if (r.code !== 0) return url ? { ok: true, value: { url, warn: lastLine(r) } } : { ok: false, error: lastLine(r) }
    return { ok: true, value: { url } }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
