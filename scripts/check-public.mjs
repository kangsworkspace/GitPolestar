#!/usr/bin/env node
// Nothing private goes into this repository: what is pushed once stays in history, forks and caches.
//   node scripts/check-public.mjs             every file git would publish (tracked + not ignored)
//   node scripts/check-public.mjs --staged    the staged content + who is committing (pre-commit)
//   node scripts/check-public.mjs --message F a commit message (commit-msg)
//   … --list      also print every file · --images   only the pictures (their pixels can't be read here: open them)
//
// Exit 0 = clean · 1 = hits · 2 = could not check. Only file:line and the rule are printed, never what matched.
//
// Words of your own (names, employers, other projects) are never written here. One per line in
// ~/.config/gitpolestar/forbidden.txt (or GITPOLESTAR_FORBIDDEN=<file>); without it the built-in rules still run.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from 'node:fs'
import { homedir, hostname, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const MAX = 5 * 1024 * 1024
const IMAGE = /\.(png|jpe?g|gif|webp|icns|ico|svg|avif|bmp|tiff?)$/i
const RASTER = /\.(png|jpe?g|gif|webp|icns|ico|avif|bmp|tiff?)$/i

/** False alarms, by file + rule. Say why. */
const ALLOW = [
  { file: /^package-lock\.json$/, rule: 'entropy', why: 'npm integrity hashes' },
  { file: /^package-lock\.json$/, rule: 'email', why: 'contact lines npm packages publish themselves' },
  { file: /^test\/fixtures\/[\w-]+\.log$/, rule: 'entropy', why: 'made-up commit hashes' }
]

// ---------- rules on a path ----------
const PATHS = [
  ['env-file', /(^|\/)\.env(\.(?!example$)[^/]*)?$/],
  ['key-file', /(\.(pem|p12|pfx|key|keychain|mobileprovision)|(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?)$/i],
  ['build-output', /(^|\/)(node_modules|release|out|dist|[^/]+\.app)\/|\.(dmg|app|pkg|zip|asar)$/i],
  ['log-file', /^(?!test\/fixtures\/).*\.(log|sqlite3?|db)$/i]
]

// ---------- rules on a line ----------
const SECRETS = [
  ['token', /\bgh[opsur]_[A-Za-z0-9]{16,}|\bgithub_pat_[A-Za-z0-9_]{16,}|\bglpat-[\w-]{16,}/],
  ['token', /\bsk-[A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{12,}|\bxox[abprs]-[\w-]{8,}|\bAIza[\w-]{30,}/],
  ['private-key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['assigned-secret', /\b[\w-]*(password|passwd|token|secret|api[_-]?key)["']?\s*[:=]\s*(["'`])(?!\$\{)[^"'`\s]{8,}\2/i],
  ['assigned-secret', /^\s*(export\s+)?[A-Z_]*(PASSWORD|TOKEN|SECRET|API_KEY)=(?!["']?\$)["']?[^\s"']{8,}/],
  ['url-login', /\bhttps?:\/\/[^\s/@:'"`$<{]+:(?!pw@)[^\s/@'"`$<{]+@/i]
]
// Reserved domains (RFC 2606) and GitHub's noreply are not anyone's address.
const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}/g
const EMAIL_OK = /@((.+\.)?(test|example|invalid|localhost)|(.+\.)?example\.(com|org|net)|users\.noreply\.github\.com|host\.local)$|^(git|noreply)@|^user@host\.|@[\d.x]+\.(png|svg)$/i
/** https://mina@host is a login in an address (rule url-login), not a mail address. */
const LOGIN_PART = /\bhttps?:\/\/[^\s/@]+@/gi
const PHONE = /(?<![\d.])(\+82[ -]?)?0?1[016789][- .]\d{3,4}[- .]\d{4}(?!\d)|(?<![\d.\w])01[016789]\d{7,8}(?![\d\w])/
const HOME = /\/(?:Users|home)\/(?!Shared\b|you\b|me\b|runner\b|name\b)[A-Za-z0-9._-]+/
const HOST = /\b[\w-]*(MacBook|iMac|Mac-?mini|Mac-?Studio)[\w-]*\.local\b|\b[\w-]+-Mac(Book)?\b/i
/** The file name electron-updater asks for: not a Mac's name. */
const UPDATE_FILE = /\blatest-ma[c]\.yml\b/g

const entropy = (s) => {
  const n = {}
  for (const c of s) n[c] = (n[c] ?? 0) + 1
  return Object.values(n).reduce((e, k) => e - (k / s.length) * Math.log2(k / s.length), 0)
}
const random = (line) => (line.match(/[A-Za-z0-9+/_=-]{32,}/g) ?? []).some((s) => /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s) && entropy(s) > 4.4)

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A word → a matcher. Latin words stand alone (「anim」 does not hit 「animation」), others match anywhere. */
export function wordRule(word) {
  const w = word.normalize('NFC').trim()
  const edge = /^[\x20-\x7e]+$/.test(w)
  return new RegExp(edge ? `(?<![A-Za-z0-9])${escape(w)}(?![A-Za-z0-9])` : escape(w), 'i')
}
export function readWords(file) {
  if (!existsSync(file)) return null
  return readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

/** The address of this repository in the README (both languages; its version badge too) is the one place an account name belongs. */
const REPO_URL = /\bgithub(?:\.com[/:]|\/v\/release\/)[\w-]+\/gitpolestar\b/gi
/** The website's address, in the README too: the domain it sits on carries another project's name. This host and no other. */
const SITE_HOST = /(?<![\w.-])gitpolestar\.health[y]code\.ai\.kr(?![.-]?[A-Za-z0-9])/gi
const README = /^README(\.en)?\.md$/

export function scanLine(line, words, file = '') {
  const out = []
  for (const [rule, re] of SECRETS) if (re.test(line)) out.push(rule)
  if (random(line)) out.push('entropy')
  if ((line.replace(LOGIN_PART, '').match(EMAIL) ?? []).some((m) => !EMAIL_OK.test(m))) out.push('email')
  if (PHONE.test(line)) out.push('phone')
  if (HOME.test(line)) out.push('home-path')
  if (HOST.test(line.replace(UPDATE_FILE, ''))) out.push('host-name')
  const text = (README.test(file) ? line.replace(REPO_URL, '').replace(SITE_HOST, '') : line).normalize('NFC')
  if (words.some((w) => w.test(text))) out.push('forbidden-word')
  return [...new Set(out)]
}

/** PNG text · EXIF chunks can carry a name, a place or the program's file path. */
function imageMeta(buf) {
  if (buf.length < 24 || buf.toString('latin1', 1, 4) !== 'PNG') return false
  for (let i = 8; i + 8 <= buf.length; ) {
    const type = buf.toString('latin1', i + 4, i + 8)
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') return true
    i += 12 + buf.readUInt32BE(i)
  }
  return false
}

/** One file → [{ line, rule }] (line 0 = the file itself). */
export function scanFile(path, buf, words) {
  const hits = []
  for (const [rule, re] of PATHS) if (re.test(path)) hits.push({ line: 0, rule })
  if (words.some((w) => w.test(path.normalize('NFC')))) hits.push({ line: 0, rule: 'forbidden-word' })
  if (buf.length > MAX) hits.push({ line: 0, rule: 'over-5MB' })
  const binary = buf.subarray(0, 8000).includes(0)
  if (binary) {
    if (!RASTER.test(path)) hits.push({ line: 0, rule: 'binary' })
    if (imageMeta(buf)) hits.push({ line: 0, rule: 'image-text' })
    const text = buf.toString('utf8')
    if (HOME.test(text) || words.some((w) => w.source.length > 12 && w.test(text))) hits.push({ line: 0, rule: 'text-in-binary' })
  } else {
    buf.toString('utf8').split('\n').forEach((l, i) => {
      for (const rule of scanLine(l, words, path)) hits.push({ line: i + 1, rule })
    })
  }
  return hits.filter((h) => !ALLOW.some((a) => a.file.test(path) && a.rule === h.rule))
}

// ---------- which files ----------
const git = (root, args, env = {}) => execFileSync('git', args, { cwd: root, encoding: 'buffer', maxBuffer: 1 << 28, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
const names = (b) => b.toString('utf8').split('\0').filter(Boolean)

/** Every file git would publish. Not a repository yet: asked through an empty git folder in temp (nothing is written here). */
function publishable(root) {
  if (existsSync(join(root, '.git'))) return names(git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])).filter((f) => lstatSync(join(root, f), { throwIfNoEntry: false }))
  const d = mkdtempSync(join(tmpdir(), 'check-public-'))
  try {
    const env = { GIT_DIR: join(d, 'g'), GIT_WORK_TREE: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    execFileSync('git', ['init', '-q', '--bare', env.GIT_DIR], { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } })
    return names(git(root, ['ls-files', '-z', '--others', '--exclude-standard'], env))
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
}

function main(argv) {
  const opt = (n) => argv.includes(n)
  const root = resolve(opt('--root') ? argv[argv.indexOf('--root') + 1] : '.')
  const list = process.env.GITPOLESTAR_FORBIDDEN || join(homedir(), '.config/gitpolestar/forbidden.txt')
  const own = readWords(list)
  if (!own && !process.env.CI) console.warn('! 금지어 목록 없음 — 내장 규칙만 검사')
  // This machine's name, when it has one of its own: never in a file.
  const host = process.env.CI ? '' : hostname().replace(/\.(local|lan)$/i, '')
  const words = [...(own ?? []), ...(host.length > 5 && host !== 'localhost' ? [host] : [])].map(wordRule)
  const mask = (p) => words.reduce((s, w) => s.replace(new RegExp(w.source, 'gi'), '***'), p.normalize('NFC'))

  const found = []
  const add = (path, hits) => hits.forEach((h) => found.push({ path, ...h }))
  let files = []
  let bytes = 0

  if (opt('--message')) {
    const f = argv[argv.indexOf('--message') + 1]
    files = ['commit message']
    add('commit message', scanFile('commit-message', Buffer.from(readFileSync(f, 'utf8').split('\n').filter((l) => !l.startsWith('#')).join('\n')), words))
  } else if (opt('--staged')) {
    files = names(git(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z']))
    for (const f of files) {
      const b = git(root, ['cat-file', 'blob', `:${f}`])
      bytes += b.length
      add(f, scanFile(f, b, words))
    }
    for (const who of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
      let id = git(root, ['var', who]).toString('utf8').replace(/ \d+ [+-]\d{4}\s*$/, '')
      // A noreply address holds the account name, which the repository's own address shows anyway.
      const login = /<(?:\d+\+)?([\w-]+)@users\.noreply\.github\.com>/.exec(id)?.[1]
      if (login) id = id.replaceAll(login, '')
      const rules = scanLine(id, words)
      add(who, rules.map((rule) => ({ line: 0, rule })))
    }
  } else {
    files = publishable(root)
    if (!files.length) {
      console.error('검사할 파일 없음')
      return 2
    }
    for (const f of files) {
      const p = join(root, f)
      const st = lstatSync(p)
      const b = st.isSymbolicLink() ? Buffer.from(readlinkSync(p)) : readFileSync(p)
      bytes += b.length
      add(f, scanFile(f, b, words))
    }
  }

  if (opt('--images')) {
    for (const f of files.filter((x) => IMAGE.test(x)).sort()) console.log(mask(f))
    return 0
  }
  if (opt('--list')) for (const f of [...files].sort()) console.log(mask(f))
  for (const h of found) console.log(`${mask(h.path)}${h.line ? `:${h.line}` : ''}  ${h.rule}`)
  const images = files.filter((f) => IMAGE.test(basename(f))).length
  console.log(`${found.length ? '✕' : '✓'} ${found.length}건 · 파일 ${files.length} · ${(bytes / 1024 / 1024).toFixed(1)}MB · 그림 ${images} · 금지어 목록 ${own ? `${own.length}개` : '없음'}`)
  return found.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (e) {
    // Could not check is not 「clean」. The message may hold a path, so only its kind is printed.
    console.error(`검사 못 함 · ${e?.code ?? e?.status ?? e?.name}`)
    process.exitCode = 2
  }
}
