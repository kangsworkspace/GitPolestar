// 「편집기에서 열기」 (M5). Which editor: 설정 › 일반 › 편집기 → $VISUAL → $EDITOR → VS Code → the Mac's
// default text editor (`open -t`). A terminal editor (vim · nano · emacs …) opens in Terminal.
// No Electron imports: test/editor.test.ts runs it with a fake editor.
import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { basename, delimiter, isAbsolute, join, normalize, sep } from 'node:path'
import { t } from '../shared/i18n'
import { shQuote } from '../shared/rebase'

export interface EditorPick {
  /** What the settings sheet shows */
  name: string
  cmd: string
  /** Arguments before the file */
  args: string[]
  /** How to name the line: `code -g file:12` · `subl file:12` · `vim +12 file` · none */
  line: 'goto' | 'colon' | 'plus' | 'none'
  /** Runs inside Terminal (vim, nano …) */
  terminal: boolean
  /** Where it came from */
  from: 'setting' | 'VISUAL' | 'EDITOR' | 'vscode' | 'default'
}

const TERMINAL = new Set(['vi', 'vim', 'nvim', 'nano', 'pico', 'emacs', 'micro', 'hx', 'helix', 'kak', 'ne', 'joe', 'mg', 'ed'])
const GOTO = new Set(['code', 'code-insiders', 'codium', 'cursor', 'windsurf'])
const COLON = new Set(['subl', 'zed', 'mate', 'atom', 'fleet'])
const NAMES: Record<string, string> = { code: 'VS Code', 'code-insiders': 'VS Code Insiders', codium: 'VSCodium', cursor: 'Cursor', subl: 'Sublime Text', zed: 'Zed', mate: 'TextMate', nvim: 'Neovim', vim: 'Vim', vi: 'vi', nano: 'nano', emacs: 'Emacs' }

/** VS Code's command line tool, also when it was never put on PATH. */
const VSCODE_BINS = [
  '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
  '/usr/local/bin/code',
  '/opt/homebrew/bin/code'
]

/** Split a command the way a shell would for simple cases: spaces, '…' and "…" quotes. */
export function splitCommand(s: string): string[] {
  const out: string[] = []
  let cur = ''
  let q: '"' | "'" | null = null
  let any = false
  for (const ch of s.trim()) {
    if (q) {
      if (ch === q) q = null
      else cur += ch
    } else if (ch === '"' || ch === "'") {
      q = ch
      any = true
    } else if (/\s/.test(ch)) {
      if (cur || any) out.push(cur)
      cur = ''
      any = false
    } else cur += ch
  }
  if (cur || any) out.push(cur)
  return out
}

export function which(bin: string, path = process.env.PATH ?? ''): string | null {
  if (bin.includes('/')) return isExec(bin) ? bin : null
  for (const dir of path.split(delimiter)) {
    if (!dir) continue
    const p = join(dir, bin)
    if (isExec(p)) return p
  }
  return null
}

function isExec(p: string): boolean {
  try {
    accessSync(p, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function fromCommand(raw: string, from: EditorPick['from']): EditorPick | null {
  const parts = splitCommand(raw)
  if (!parts.length) return null
  const [cmd, ...args] = parts
  const b = basename(cmd)
  return {
    name: NAMES[b] ?? b,
    cmd,
    // Don't wait for the window to close: the app keeps going (`code --wait` would hold a process).
    args: args.filter((a) => a !== '--wait' && a !== '-w'),
    line: GOTO.has(b) ? 'goto' : COLON.has(b) ? 'colon' : TERMINAL.has(b) ? 'plus' : 'none',
    terminal: TERMINAL.has(b),
    from
  }
}

export function pickEditor(o: { setting?: string; env: NodeJS.ProcessEnv; exists?: (p: string) => boolean; which?: (bin: string) => string | null }): EditorPick {
  const exists = o.exists ?? existsSync
  const find = o.which ?? ((b: string) => which(b, o.env.PATH))
  for (const [raw, from] of [
    [o.setting, 'setting'],
    [o.env.VISUAL, 'VISUAL'],
    [o.env.EDITOR, 'EDITOR']
  ] as const) {
    const p = raw?.trim() ? fromCommand(raw, from) : null
    if (p) return p
  }
  const code = find('code') ?? VSCODE_BINS.find((b) => exists(b))
  if (code) return { name: 'VS Code', cmd: code, args: [], line: 'goto', terminal: false, from: 'vscode' }
  return { name: t('editor.default'), cmd: 'open', args: ['-t'], line: 'none', terminal: false, from: 'default' }
}

/** argv for one file (absolute path) at an optional line. */
export function editorArgv(e: EditorPick, file: string, line?: number): string[] {
  const at = line && line > 0 ? Math.floor(line) : 0
  if (!at || e.line === 'none') return [...e.args, file]
  if (e.line === 'goto') return [...e.args, '-g', `${file}:${at}`]
  if (e.line === 'colon') return [...e.args, `${file}:${at}`]
  return [...e.args, `+${at}`, file]
}

/** A repository-relative path that stays inside the repository, or null. */
export function insideRepo(root: string, rel: string): string | null {
  if (!rel || rel.includes('\0') || isAbsolute(rel)) return null
  const full = normalize(join(root, rel))
  const base = normalize(root).replace(/[\\/]+$/, '') + sep
  return full.startsWith(base) ? full : null
}

/**
 * Open the file. GUI editors start detached; terminal editors run in a new Terminal window
 * (`osascript … do script`). Resolves when the process has started (or failed to).
 */
export function openInEditor(root: string, rel: string, o: { line?: number; setting?: string; env?: NodeJS.ProcessEnv } = {}): Promise<{ ok: true; editor: string } | { ok: false; error: string }> {
  const env = o.env ?? process.env
  const file = insideRepo(root, rel)
  if (!file) return Promise.resolve({ ok: false, error: t('err.noFile') })
  const e = pickEditor({ setting: o.setting, env })
  const argv = editorArgv(e, file, o.line)
  let cmd = e.cmd
  let args = argv
  if (e.terminal) {
    const line = `cd ${shQuote(root)} && ${[e.cmd, ...argv].map(shQuote).join(' ')}`
    cmd = 'osascript'
    args = ['-e', `tell application "Terminal" to do script ${JSON.stringify(line)}`, '-e', 'tell application "Terminal" to activate']
  }
  return new Promise((resolve) => {
    let done = false
    const end = (v: { ok: true; editor: string } | { ok: false; error: string }) => {
      if (done) return
      done = true
      resolve(v)
    }
    try {
      const p = spawn(cmd, args, { cwd: root, env, detached: true, stdio: 'ignore' })
      p.once('error', (err) => end({ ok: false, error: `${e.name} · ${err.message}` }))
      p.once('spawn', () => {
        p.unref()
        end({ ok: true, editor: e.name })
      })
    } catch (err) {
      end({ ok: false, error: `${e.name} · ${(err as Error).message}` })
    }
  })
}
