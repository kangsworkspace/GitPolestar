// 계정 연결 (12-14). The account is the user's GitHub account, through gh — GitPolestar has no
// server, no sign-up, and never sees the token (gh keeps it in the keychain).
//   · state: is gh here · logged in · who (`gh api user`)
//   · login: `gh auth login --web …` with no terminal → parse the one-time code · URL it prints →
//     wait for it to finish → `gh auth setup-git` so HTTPS push · pull use the same login
//   · git name · email: `git config --global user.name / user.email` (shown on the command line)
//   · gh 설치: `brew install gh` · first repository: `gh repo list` → `git clone` · `git init`
// ⛔ Tests and the visual check only ever run the fake gh / brew (scripts/fake-gh · scripts/fake-brew).
import { spawn, type ChildProcess } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve as resolvePath } from 'node:path'
import {
  identityArgs,
  LOGIN_ARGS,
  LOGOUT_ARGS,
  parseIdentity,
  parseLogin,
  parseRepoList,
  parseUser,
  REPO_LIST_ARGS,
  SETUP_GIT_ARGS,
  STATUS_ARGS,
  USER_ARGS,
  type GhAuth,
  type GhRepo,
  type Identity,
  type LoginEvent
} from '../shared/account'
import { parseProgress, type Progress } from '../shared/gitErrors'
import { t } from '../shared/i18n'
import type { Result } from '../shared/types'
import { INIT_ARGS } from '../shared/frame'
import { findBrew, findGh, runGh } from './gh'
import { killTree, newCommandId, report, runGit } from './git/runGit'

const GH_ENV = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_SPINNER_DISABLED: '1', NO_COLOR: '1', CLICOLOR: '0' }

/** Where account commands run: the open repository (so they show on its command line), else home. */
const where = (repo?: string) => repo || homedir()

export async function accountState(repo?: string): Promise<GhAuth> {
  if (!findGh()) return { kind: 'missing', brew: !!findBrew() }
  const st = await runGh(where(repo), STATUS_ARGS, { quiet: true })
  if (st.code !== 0) return { kind: 'login' }
  const u = await runGh(where(repo), USER_ARGS, { quiet: true })
  try {
    return { kind: 'ok', user: u.code === 0 ? parseUser(u.stdout) : undefined }
  } catch {
    return { kind: 'ok' }
  }
}

/** How long gh may take to print the code before the app gives up (it would be waiting for input). */
const CODE_WAIT_MS = Number(process.env.TAIL_LOGIN_CODE_MS) || 20_000
/** The device code lives 15 minutes. */
const LOGIN_MAX_MS = 15 * 60_000

let current: { child: ChildProcess; canceled: boolean } | null = null

/**
 * `gh auth login --web` without a terminal. Events: starting → code → done | fail | canceled.
 * Resolves with the last event. A second call while one runs cancels the first.
 */
export function login(repo: string | undefined, emit: (e: LoginEvent) => void): Promise<LoginEvent> {
  cancelLogin()
  const bin = findGh()
  if (!bin) {
    const e: LoginEvent = { phase: 'fail', line: t('err.noGh') }
    emit(e)
    return Promise.resolve(e)
  }
  const cwd = where(repo)
  const id = newCommandId()
  const started = Date.now()
  report({ id, repo: cwd, args: LOGIN_ARGS, code: null, ms: 0, startedAt: started, tool: 'gh', running: true, write: true })
  emit({ phase: 'starting' })
  return new Promise((resolve) => {
    // stdin closed: gh cannot prompt; with no terminal it takes the web flow and only prints.
    const child = spawn(bin, LOGIN_ARGS, { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...GH_ENV } })
    const me = { child, canceled: false }
    current = me
    let text = ''
    let shown = false
    let settled = false
    const noCode = setTimeout(() => !shown && killTree(child), CODE_WAIT_MS)
    const tooLong = setTimeout(() => killTree(child), LOGIN_MAX_MS)
    const take = (b: Buffer) => {
      text += b.toString('utf8')
      const p = parseLogin(text)
      if (!shown && p.code && p.url) {
        shown = true
        emit({ phase: 'code', code: p.code, url: p.url })
      }
    }
    child.stdout!.on('data', take)
    child.stderr!.on('data', take)
    const finish = async (code: number | null, extra = '') => {
      if (settled) return
      settled = true
      clearTimeout(noCode)
      clearTimeout(tooLong)
      if (current === me) current = null
      text += extra
      const p = parseLogin(text)
      const lines = text.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim()).filter(Boolean)
      report({ id, repo: cwd, args: LOGIN_ARGS, code, ms: Date.now() - started, startedAt: started, tool: 'gh', write: true, ...(code === 0 ? {} : { stderr: lines.slice(-6).join('\n') }) })
      let e: LoginEvent
      if (me.canceled) e = { phase: 'canceled' }
      else if (code === 0) {
        // HTTPS push · pull through the same login. A failure here does not undo the login.
        await runGh(cwd, SETUP_GIT_ARGS)
        e = { phase: 'done', login: p.login }
      } else if (!shown) e = { phase: 'fail', line: lines.at(-1) ?? t('account.err.noCode'), prompt: p.prompt || code === null }
      else e = { phase: 'fail', line: lines.at(-1) ?? t('err.ghExit', { code }) }
      emit(e)
      resolve(e)
    }
    child.on('error', (err) => void finish(null, `\n${err.message}`))
    child.on('close', (code) => void finish(code))
  })
}

export function cancelLogin(): void {
  if (!current) return
  current.canceled = true
  killTree(current.child)
  current = null
}

export async function logout(repo?: string): Promise<Result<void>> {
  const r = await runGh(where(repo), LOGOUT_ARGS)
  return r.code === 0 ? { ok: true, value: undefined } : { ok: false, error: lastLine(r.stderr) || t('err.ghExit', { code: r.code }) }
}

/** What git would sign commits with in `repo` (or globally), and where each value comes from. */
export async function readIdentity(repo?: string): Promise<Identity> {
  const r = await runGit(where(repo), ['config', '--show-scope', '--get-regexp', '^user\\.(name|email)$'], { quiet: true, timeoutMs: 5000 })
  return parseIdentity(r.code === 0 ? r.stdout : '', process.env)
}

/** `git config --global user.name · user.email` — on the command line like any write. */
export async function writeIdentity(name: string, email: string, repo?: string): Promise<Result<Identity>> {
  for (const args of identityArgs(name, email)) {
    const r = await runGit(where(repo), args, { write: true, timeoutMs: 10_000 })
    if (r.code !== 0) return { ok: false, error: lastLine(r.stderr) || t('err.gitExit', { code: r.code }) }
  }
  return { ok: true, value: await readIdentity(repo) }
}

/** 「gh 설치」: `brew install gh`, running on the command line until it ends. */
export function installGh(repo?: string, onLine?: (line: string) => void): Promise<Result<void>> {
  const brew = findBrew()
  if (!brew) return Promise.resolve({ ok: false, error: t('err.noBrew') })
  const args = ['install', 'gh']
  const cwd = where(repo)
  const id = newCommandId()
  const started = Date.now()
  report({ id, repo: cwd, args, code: null, ms: 0, startedAt: started, tool: 'brew', running: true, write: true })
  return new Promise((resolve) => {
    const child = spawn(brew, args, { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: '1', HOMEBREW_NO_ENV_HINTS: '1', NONINTERACTIVE: '1' } })
    let out = ''
    const take = (b: Buffer) => {
      out += b.toString('utf8')
      const l = out.trim().split('\n').pop()?.trim()
      if (l) onLine?.(l)
    }
    child.stdout!.on('data', take)
    child.stderr!.on('data', take)
    const timer = setTimeout(() => killTree(child), 10 * 60_000)
    let done = false
    const finish = (code: number | null, extra = '') => {
      if (done) return
      done = true
      clearTimeout(timer)
      out += extra
      report({ id, repo: cwd, args, code, ms: Date.now() - started, startedAt: started, tool: 'brew', write: true, ...(code === 0 ? {} : { stderr: out.slice(-2000) }) })
      resolve(code === 0 ? { ok: true, value: undefined } : { ok: false, error: lastLine(out) || t('err.brewExit', { code }) })
    }
    child.on('error', (e) => finish(null, e.message))
    child.on('close', (code) => finish(code))
  })
}

/** 「내 GitHub 저장소에서 복제」: what the logged-in account can see. */
export async function repoList(repo?: string): Promise<Result<GhRepo[]>> {
  const r = await runGh(where(repo), REPO_LIST_ARGS, { timeoutMs: 30_000 })
  if (r.code !== 0) return { ok: false, error: lastLine(r.stderr) || t('err.ghExit', { code: r.code }) }
  try {
    return { ok: true, value: parseRepoList(r.stdout) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** `git clone --progress <url> <dir>` into a folder that must not exist yet. */
export async function cloneRepo(parent: string, url: string, folder: string, onProgress?: (p: Progress) => void): Promise<Result<string>> {
  const dir = join(parent, folder)
  const there = await readdir(dir).then(
    () => true,
    () => false
  )
  if (there) return { ok: false, error: t('clone.err.exists', { dir }) }
  const r = await runGit(parent, ['clone', '--progress', url, dir], {
    write: true,
    timeoutMs: 0,
    onStderr: (c) => {
      const p = parseProgress(c)
      if (p) onProgress?.(p)
    }
  })
  return r.code === 0 ? { ok: true, value: dir } : { ok: false, error: lastLine(r.stderr) || t('err.gitExit', { code: r.code }) }
}

/** 「새 저장소」: `git init` only in a folder the user picked that is empty (a stray .DS_Store is fine). */
export async function initRepo(dir: string): Promise<Result<string>> {
  let names: string[]
  try {
    names = (await readdir(dir)).filter((n) => n !== '.DS_Store')
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  if (names.length) return { ok: false, error: t('open.notEmpty'), code: 'not-empty' }
  const r = await runGit(dir, INIT_ARGS, { write: true, timeoutMs: 10_000 })
  return r.code === 0 ? { ok: true, value: dir } : { ok: false, error: lastLine(r.stderr) || t('err.gitExit', { code: r.code }) }
}

/**
 * 「git init」 on the band (결정 2026-12-15): in a folder that already has files. Nothing is committed. Never the home folder or the disk root.
 */
export async function initHere(dir: string): Promise<Result<string>> {
  const d = resolvePath(dir)
  if (d === '/' || d === resolvePath(homedir())) return { ok: false, error: t('open.err.notHere') }
  const r = await runGit(d, INIT_ARGS, { write: true, timeoutMs: 10_000 })
  return r.code === 0 ? { ok: true, value: d } : { ok: false, error: lastLine(r.stderr) || t('err.gitExit', { code: r.code }) }
}

/** The remote's URL (fail band: does 「GitHub 로그인」 fix this?). */
export async function remoteUrl(repo: string, remote: string): Promise<string | null> {
  const r = await runGit(repo, ['remote', 'get-url', remote], { quiet: true, timeoutMs: 5000 })
  return r.code === 0 ? r.stdout.trim() : null
}

function lastLine(s: string): string {
  return (s.trim().split('\n').pop() ?? '').trim()
}
