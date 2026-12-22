// Pure parsers for git's machine-readable output. No Node imports — tested directly.
import { logRefs } from './graphView'
import type {
  Worktree,
  BlameLine,
  BranchRef,
  ChangedFile,
  Commit,
  CommitDetail,
  DiffReq,
  FileRev,
  GraphView,
  Ref,
  RefKind,
  RefList,
  StashEntry,
  StatusFile,
  WorkStatus
} from './types'

export const FS = '\x1f' // field separator
export const RS = '\x1e' // record separator

/** Graph log: hash, parents, author, email, author time, decorations (full), subject. */
export const LOG_FORMAT = ['%H', '%P', '%an', '%ae', '%at', '%D', '%s'].join('%x1f') + '%x1e'

/** Arguments for one page of the graph. `--exclude` must come before `--all`. */
export function logArgs(skip: number, limit: number): string[] {
  return [...logBaseArgs(), ...logRefs(undefined), '-n', String(limit), '--skip', String(skip)]
}

/**
 * The whole graph as one stream (M2): no `-n`, read and paused page by page. git sorts the
 * topology once instead of once per page. Stashes are left out and added as their own rows.
 */
export function logStreamArgs(skip: number, view?: GraphView): string[] {
  return [...logBaseArgs(), ...(skip > 0 ? ['--skip', String(skip)] : []), ...logRefs(view), '--']
}

function logBaseArgs(): string[] {
  return [
    '-c',
    'log.showSignature=false',
    'log',
    '--topo-order',
    '--decorate=full',
    '--no-color',
    `--format=${LOG_FORMAT}`
  ]
}

/** Records complete so far in a growing stdout buffer: [records, rest]. */
export function splitRecords(buf: string): [string[], string] {
  const cut = buf.lastIndexOf(RS)
  if (cut < 0) return [[], buf]
  return [buf.slice(0, cut).split(RS), buf.slice(cut + 1)]
}

export const STASH_FORMAT = ['%H', '%P', '%gd', '%at', '%gs'].join('%x1f') + '%x1e'
export const STASH_ARGS = ['-c', 'log.showSignature=false', 'stash', 'list', '--no-color', `--format=${STASH_FORMAT}`]

/** Parse `git stash list` with STASH_FORMAT. 「On main: msg」 / 「WIP on main: abc msg」 */
export function parseStashList(stdout: string): StashEntry[] {
  const out: StashEntry[] = []
  for (let rec of stdout.split(RS)) {
    rec = rec.replace(/^\n+/, '')
    if (!rec) continue
    const [hash, parents, ref, at, ...rest] = rec.split(FS)
    if (!hash || !ref) continue
    const gs = rest.join(FS)
    const m = /^(?:WIP on|On) ([^:]+): ?(.*)$/s.exec(gs)
    out.push({
      hash,
      base: (parents ?? '').split(' ')[0] ?? '',
      ref,
      time: Number(at) || 0,
      message: m ? m[2] : gs,
      branch: m && m[1] !== '(no branch)' ? m[1] : undefined,
      raw: gs
    })
  }
  return out
}

export const SHOW_FORMAT =
  ['%H', '%P', '%an', '%ae', '%at', '%cn', '%ce', '%ct', '%B'].join('%x1f') + '%x1e'

export function showArgs(hash: string): string[] {
  return [
    '-c',
    'log.showSignature=false',
    '-c',
    'log.showRoot=true',
    'show',
    '--no-color',
    '-z',
    '--name-status',
    '--diff-merges=first-parent',
    `--format=${SHOW_FORMAT}`,
    hash,
    '--'
  ]
}

export const STATUS_ARGS = ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all']

export const REF_FORMAT = [
  '%(refname)',
  '%(objectname)',
  '%(*objectname)',
  '%(upstream:short)',
  '%(upstream:track)',
  '%(upstream:remotename)',
  '%(push:remotename)',
  '%(symref)'
].join('%1f')

export const REFS_ARGS = [
  'for-each-ref',
  `--format=${REF_FORMAT}`,
  'refs/heads',
  'refs/remotes',
  'refs/tags'
]

export function shortRefName(full: string): { name: string; kind: RefKind } {
  if (full.startsWith('refs/heads/')) return { name: full.slice(11), kind: 'local' }
  if (full.startsWith('refs/remotes/')) return { name: full.slice(13), kind: 'remote' }
  if (full.startsWith('refs/tags/')) return { name: full.slice(10), kind: 'tag' }
  if (full === 'refs/stash') return { name: 'stash', kind: 'stash' }
  if (full === 'HEAD') return { name: 'HEAD', kind: 'head' }
  return { name: full.replace(/^refs\//, ''), kind: 'other' }
}

/**
 * Parse a `%D` decoration produced with `--decorate=full`, e.g.
 * `HEAD -> refs/heads/main, tag: refs/tags/v1, refs/remotes/origin/main`.
 */
export function parseDecorations(d: string): Ref[] {
  const out: Ref[] = []
  if (!d.trim()) return out
  for (const raw of d.split(', ')) {
    const part = raw.trim()
    if (!part) continue
    if (part.startsWith('HEAD -> ')) {
      const full = part.slice(8)
      const { name, kind } = shortRefName(full)
      out.push({ full, name, kind, isHead: true })
    } else if (part === 'HEAD') {
      out.push({ full: 'HEAD', name: 'HEAD', kind: 'head', isHead: true })
    } else if (part.startsWith('tag: ')) {
      const full = part.slice(5)
      out.push({ full, name: shortRefName(full).name, kind: 'tag' })
    } else {
      const { name, kind } = shortRefName(part)
      // `refs/remotes/origin/HEAD` is a symbolic pointer, not a branch — skip it.
      if (kind === 'remote' && name.endsWith('/HEAD')) continue
      out.push({ full: part, name, kind })
    }
  }
  return out
}

export function parseLog(stdout: string): Commit[] {
  const commits: Commit[] = []
  for (let rec of stdout.split(RS)) {
    rec = rec.replace(/^\n+/, '')
    if (!rec) continue
    const f = rec.split(FS)
    if (f.length < 7) continue
    const [hash, parents, author, email, time, deco] = f
    commits.push({
      hash,
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      author,
      email,
      time: Number(time) || 0,
      refs: parseDecorations(deco),
      // A subject never contains FS, but be defensive and keep the rest.
      subject: f.slice(6).join(FS)
    })
  }
  return commits
}

/** Parse NUL-separated `--name-status -z` output. */
export function parseNameStatusZ(s: string): ChangedFile[] {
  const tok = s.split('\0')
  const files: ChangedFile[] = []
  let i = 0
  while (i < tok.length) {
    const t = tok[i].replace(/^\n+/, '')
    i++
    if (!t) continue
    const status = t[0]
    const score = t.length > 1 ? Number(t.slice(1)) : undefined
    if (status === 'R' || status === 'C') {
      const from = tok[i++]
      const path = tok[i++]
      if (path === undefined) break
      files.push({ status, path, from, score })
    } else {
      const path = tok[i++]
      if (path === undefined) break
      files.push({ status, path })
    }
  }
  return files
}

export function parseShow(stdout: string): CommitDetail {
  const cut = stdout.indexOf(RS)
  const head = cut >= 0 ? stdout.slice(0, cut) : stdout
  const rest = cut >= 0 ? stdout.slice(cut + 1) : ''
  const f = head.split(FS)
  const [hash, parents, author, email, at, committer, cemail, ct] = f
  return {
    hash,
    parents: parents ? parents.split(' ').filter(Boolean) : [],
    author,
    email,
    authorTime: Number(at) || 0,
    committer,
    committerEmail: cemail,
    commitTime: Number(ct) || 0,
    message: f.slice(8).join(FS).replace(/\n+$/, ''),
    files: parseNameStatusZ(rest.replace(/^[\0\n]+/, ''))
  }
}

/** Parse `git status --porcelain=v2 --branch -z`. */
export function parseStatusV2(stdout: string): WorkStatus {
  const st: WorkStatus = { files: [] }
  const tok = stdout.split('\0')
  for (let i = 0; i < tok.length; i++) {
    const line = tok[i]
    if (!line) continue
    if (line.startsWith('# ')) {
      const [key, ...vals] = line.slice(2).split(' ')
      const v = vals.join(' ')
      if (key === 'branch.oid') st.oid = v === '(initial)' ? undefined : v
      else if (key === 'branch.head') st.head = v
      else if (key === 'branch.upstream') st.upstream = v
      else if (key === 'branch.ab') {
        const m = /^\+(\d+) -(\d+)$/.exec(v)
        if (m) {
          st.ahead = Number(m[1])
          st.behind = Number(m[2])
        }
      }
      continue
    }
    const type = line[0]
    if (type === '1') {
      // 1 XY sub mH mI mW hH hI path
      const p = splitN(line, ' ', 9)
      st.files.push({ x: p[1][0], y: p[1][1], path: p[8], kind: 'changed' })
    } else if (type === '2') {
      // 2 XY sub mH mI mW hH hI Xscore path \0 origPath
      const p = splitN(line, ' ', 10)
      const from = tok[++i]
      st.files.push({ x: p[1][0], y: p[1][1], path: p[9], from, kind: 'renamed' })
    } else if (type === 'u') {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const p = splitN(line, ' ', 11)
      st.files.push({ x: p[1][0], y: p[1][1], path: p[10], kind: 'unmerged' })
    } else if (type === '?') {
      st.files.push({ x: '?', y: '?', path: line.slice(2), kind: 'untracked' })
    } else if (type === '!') {
      st.files.push({ x: '!', y: '!', path: line.slice(2), kind: 'ignored' })
    }
  }
  return st
}

/** Split into at most n parts; the last part keeps any remaining separators (paths with spaces). */
function splitN(s: string, sep: string, n: number): string[] {
  const out: string[] = []
  let rest = s
  for (let k = 0; k < n - 1; k++) {
    const j = rest.indexOf(sep)
    if (j < 0) break
    out.push(rest.slice(0, j))
    rest = rest.slice(j + 1)
  }
  out.push(rest)
  return out
}

export function parseRefs(stdout: string, headLine: string, headHash: string): RefList {
  const refs: BranchRef[] = []
  const defaults: Record<string, string> = {}
  for (const line of stdout.split('\n')) {
    if (!line) continue
    const [full, obj, peeled, upstream, track, upRemote, pushRemote, symref] = line.split(FS)
    const { name, kind } = shortRefName(full)
    if (kind === 'remote' && name.endsWith('/HEAD')) {
      // origin/HEAD → refs/remotes/origin/develop
      const remote = name.slice(0, -5)
      const to = `refs/remotes/${remote}/`
      if (symref?.startsWith(to)) defaults[remote] = symref.slice(to.length)
      continue
    }
    refs.push({
      full,
      name,
      kind,
      target: peeled || obj,
      upstream: upstream || undefined,
      upstreamRemote: upRemote || undefined,
      ...(pushRemote && pushRemote !== upRemote ? { pushRemote } : {}),
      track: track || undefined
    })
  }
  const branch = headLine.trim().startsWith('refs/heads/') ? headLine.trim().slice(11) : undefined
  return {
    head: { detached: !branch, branch, hash: headHash.trim() || undefined },
    refs,
    ...(Object.keys(defaults).length ? { defaults } : {})
  }
}

export const WORKTREE_ARGS = ['worktree', 'list', '--porcelain']

/** The folders that have a branch checked out. Blocks of 「worktree <path>」 · 「branch refs/heads/x」, or 「bare」 · 「detached」. */
export function parseWorktrees(stdout: string): Worktree[] {
  return stdout.split('\n\n').flatMap((block) => {
    const lines = block.split('\n')
    const of = (key: string): string | undefined => lines.find((l) => l.startsWith(key))?.slice(key.length)
    const path = of('worktree ')
    const branch = of('branch refs/heads/')
    return path && branch ? [{ path, branch }] : []
  })
}

export function isUnbornError(stderr: string): boolean {
  return /does not have any commits yet|unknown revision|bad default revision 'HEAD'/i.test(stderr)
}

/** Render a git argv for display, quoting only where a shell would need it. */
export function formatCommand(args: string[], tool: 'git' | 'gh' | 'brew' = 'git'): string {
  // Hundreds of files picked: nobody reads them all, and drawing them takes time.
  const shown = args.length > 60 ? [...args.slice(0, 40).map(quoteArg), `… +${args.length - 40}`] : args.map(quoteArg)
  return [tool, ...shown].join(' ')
}

function quoteArg(a: string): string {
  const shown = a.replace(/\x1f/g, '%x1f').replace(/\x1e/g, '%x1e')
  if (/^[\w@%+=:,./{}-]+$/.test(shown)) return shown
  // Placeholders in previews (<이름>, <메시지 파일>) are shown as they are.
  if (/^<[^<>'\n]+>$/.test(shown)) return shown
  return `'${shown.replace(/'/g, `'\\''`)}'`
}

/** Diff output above this many bytes is cut (the view says so). */
export const DIFF_MAX_BYTES = 4 * 1024 * 1024

/** Same flags for every diff the app reads: no colour, no external tools, fixed a/ b/ prefixes. */
const DIFF_FLAGS = ['--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '-U3']

/** git argv for one file's diff (plan: `git diff <a> <b> -- <file>`). */
export function diffArgs(req: DiffReq, ws = false): string[] {
  const flags = ws ? [...DIFF_FLAGS, '-w'] : DIFF_FLAGS
  const c = ['-c', 'core.quotePath=false', '-c', 'diff.noprefix=false']
  if (req.kind === 'commit') {
    c.push('-c', 'log.showSignature=false', '-c', 'log.showRoot=true')
    // `show` handles the root commit and merges (first parent) with one form.
    return [...c, 'show', '--format=', '--diff-merges=first-parent', '-M', ...flags, req.at ?? req.hash, '--', ...(req.from ? [req.from] : []), req.path]
  }
  if (req.kind === 'range') return [...c, 'diff', '-M', ...flags, `${req.base}...${req.tip}`, '--', req.path]
  if (req.kind === 'against') return [...c, 'diff', '-M', ...flags, req.hash, '--', ...(req.from ? [req.from] : []), req.path]
  if (req.untracked) return [...c, 'diff', '--no-index', ...flags, '--', '/dev/null', req.path]
  if (req.staged) return [...c, 'diff', '--cached', '-M', ...flags, '--', ...(req.from ? [req.from] : []), req.path]
  return [...c, 'diff', ...flags, '--', req.path]
}

/** + / − per file of a commit (first parent), to show next to the file list. */
export function numstatArgs(hash: string): string[] {
  return ['-c', 'log.showSignature=false', '-c', 'log.showRoot=true', 'show', '--format=', '--diff-merges=first-parent', '--numstat', '-z', hash, '--']
}

/** Parse `--numstat -z`: 「a\td\tpath\0」 or, for renames, 「a\td\t\0from\0to\0」. Binary: 「-\t-\t」. */
export function parseNumstatZ(s: string): { path: string; from?: string; adds?: number; dels?: number; binary: boolean }[] {
  const tok = s.split('\0')
  const out: { path: string; from?: string; adds?: number; dels?: number; binary: boolean }[] = []
  for (let i = 0; i < tok.length; i++) {
    const t = tok[i].replace(/^\n+/, '')
    if (!t) continue
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(t)
    if (!m) continue
    const binary = m[1] === '-'
    const base = { adds: binary ? undefined : +m[1], dels: binary ? undefined : +m[2], binary }
    if (m[3] === '') {
      const from = tok[++i]
      const path = tok[++i]
      if (path === undefined) break
      out.push({ path, from, ...base })
    } else out.push({ path: m[3], ...base })
  }
  return out
}

/** 「작업 폴더와 비교」: files that differ between a commit and the working tree (untracked ones are not in either). */
export function compareArgs(hash: string, how: '--name-status' | '--numstat'): string[] {
  return ['-c', 'core.quotePath=false', 'diff', '--no-ext-diff', how, '-z', '-M', hash, '--']
}

/** 「파일 기록」: the commits that changed one file, through its renames, newest first. */
export function fileLogArgs(path: string, limit: number, rev?: string): string[] {
  return [
    '-c', 'log.showSignature=false', '-c', 'log.showRoot=true', '-c', 'core.quotePath=false',
    'log', '--follow', '-M', '--name-status', '-z', '--no-color', `-n${limit}`,
    `--format=${['%x1e%H', '%an', '%ae', '%at', '%s', ''].join('%x1f')}`,
    ...(rev ? [rev] : []), '--', path
  ]
}

export function parseFileLog(stdout: string): FileRev[] {
  const out: FileRev[] = []
  for (const rec of stdout.split(RS)) {
    const f = rec.split(FS)
    if (f.length < 6 || !f[0]) continue
    // After the fields: 「\0\n」 and the file this commit changed (under its name back then).
    const file = parseNameStatusZ(f.slice(5).join(FS).replace(/^[\0\n]+/, ''))[0]
    if (!file) continue
    out.push({ hash: f[0], author: f[1], email: f[2], time: Number(f[3]) || 0, subject: f[4], status: file.status, path: file.path, ...(file.from ? { from: file.from } : {}) })
  }
  return out
}

/** 「줄마다 누가」: who wrote each line. Without `rev`: the file as it is on disk. */
export function blameArgs(path: string, rev?: string): string[] {
  return ['-c', 'core.quotePath=false', 'blame', '--porcelain', ...(rev ? [rev] : []), '--', path]
}

/** `git blame --porcelain`: a commit's details come only with its first line. All zeros = not committed yet. */
export function parseBlame(stdout: string): BlameLine[] {
  const seen = new Map<string, { author: string; email: string; time: number; subject: string }>()
  const out: BlameLine[] = []
  let cur: { hash: string; line: number } | null = null
  for (const l of stdout.split('\n')) {
    if (l.startsWith('\t')) {
      if (!cur) continue
      const c = seen.get(cur.hash)!
      out.push({ hash: /^0+$/.test(cur.hash) ? null : cur.hash, line: cur.line, text: l.slice(1), ...c })
      cur = null
      continue
    }
    const h = /^([0-9a-f]{40,64}) \d+ (\d+)/.exec(l)
    if (h && !cur) {
      cur = { hash: h[1], line: Number(h[2]) }
      if (!seen.has(h[1])) seen.set(h[1], { author: '', email: '', time: 0, subject: '' })
      continue
    }
    if (!cur) continue
    const c = seen.get(cur.hash)!
    if (l.startsWith('author ')) c.author = l.slice(7)
    else if (l.startsWith('author-mail ')) c.email = l.slice(12).replace(/^<|>$/g, '')
    else if (l.startsWith('author-time ')) c.time = Number(l.slice(12)) || 0
    else if (l.startsWith('summary ')) c.subject = l.slice(8)
  }
  return out
}

/** Put numstat counts on the files of a commit detail. */
export function mergeNumstat(files: ChangedFile[], stats: ReturnType<typeof parseNumstatZ>): ChangedFile[] {
  const by = new Map(stats.map((x) => [x.path, x]))
  return files.map((f) => {
    const n = by.get(f.path)
    return n ? { ...f, adds: n.adds, dels: n.dels, binary: n.binary } : f
  })
}

export type { StatusFile }
