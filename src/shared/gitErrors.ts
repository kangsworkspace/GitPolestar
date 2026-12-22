// Turn a failed git command into one human line.
// The app never asks for or stores passwords. An auth failure on an HTTPS github.com remote offers
// 「GitHub 로그인」 (gh auth login --web + setup-git, 계정 12-14); other remotes (SSH key, other hosts)
// keep 「터미널」 — log in there once and the app works too.
import type { WriteKind } from './commands'
import { maybe, t } from './i18n'

export type FailKind =
  | 'auth' //         credentials missing / rejected
  | 'ssh-host' //     unknown host key
  | 'behind' //       push rejected: remote has commits we don't
  | 'stale-lease' //  --force-with-lease refused
  | 'unseen' //       --force-if-includes refused: fetched, but never part of this branch
  | 'protected' //    remote protected-branch rule
  | 'remote-rejected' // other server-side hook
  | 'diverged' //     pull --ff-only cannot fast-forward
  | 'conflict' //     merge / rebase / stash pop stopped on conflicts
  | 'dirty' //        local changes would be overwritten
  | 'not-merged' //   branch -d refused
  | 'no-upstream' //  nothing to pull from / push target unknown
  | 'no-remote' //    remote missing or not a repository
  | 'network' //      DNS, connection
  | 'locked' //       another git holds index.lock
  | 'sign' //         gpg / ssh signing failed
  | 'identity' //     no user.name / user.email and git could not make one up (12-14)
  | 'hook' //         a local hook refused (pre-commit, commit-msg …)
  | 'nothing' //      nothing to commit / no stash
  | 'exists' //       branch already exists
  | 'timeout' //      waited too long (killed)
  | 'canceled' //     user pressed 중단
  | 'moved' //        HEAD is not the commit the action was made for (not run)
  | 'blocked' //      repository rule (not run)
  | 'other'

export interface Failure {
  kind: FailKind
  /** One plain line, shown bold on the band */
  title: string
  /** Optional second sentence */
  hint?: string
}

/** The line on the band and the tooltip: `fail.<kind>` · `fail.<kind>.hint` in src/locales. */
export function failWords(kind: FailKind): Pick<Failure, 'title' | 'hint'> {
  return { title: t(`fail.${kind}`), hint: maybe(`fail.${kind}.hint`) }
}

const RULES: [FailKind, RegExp][] = [
  ['canceled', /^Tail: canceled/m],
  ['timeout', /^Tail: timeout/m],
  ['ssh-host', /Host key verification failed/i],
  [
    'auth',
    /could not read (Username|Password)|terminal prompts disabled|Authentication failed|Permission denied \((publickey|keyboard)|Invalid username or (password|token)|HTTP Basic: Access denied|returned error: 40[13]|Repository not found|Please make sure you have the correct access rights/i
  ],
  ['identity', /Please tell me who you are|Author identity unknown|Committer identity unknown|empty ident name|unable to auto-detect email address/i],
  ['protected', /protected branch|GH006|GH013/i],
  ['stale-lease', /\(stale info\)/],
  ['unseen', /\(remote ref updated since checkout\)/],
  ['behind', /\[rejected\][^\n]*\((fetch first|non-fast-forward)\)|Updates were rejected because the (remote contains work|tip of your current branch is behind)/],
  ['remote-rejected', /\[remote rejected\]|pre-receive hook declined/],
  ['diverged', /Not possible to fast-forward|Diverging branches can't be fast-forwarded|have diverged/i],
  ['dirty', /would be overwritten by|could not restore untracked files from stash|Please commit your changes or stash them|cannot (pull|rebase) with (rebase|unstaged changes)|You have unstaged changes/i],
  ['conflict', /^CONFLICT \(|Automatic merge failed|could not apply|Merge conflict in|resolve all conflicts|unmerged files|you need to resolve your current index first/im],
  ['not-merged', /is not fully merged/],
  ['exists', /already exists/],
  ['no-upstream', /has no upstream branch|There is no tracking information|no such ref was fetched/i],
  ['no-remote', /does not appear to be a git repository|No such remote|No configured push destination|repository '.*' not found/i],
  ['network', /Could not resolve host|Connection (refused|timed out|reset)|Failed to connect|Network is unreachable|Operation timed out|unable to access/i],
  ['locked', /index\.lock'?: File exists|Unable to create '.*\.lock'|another git process seems to be running/i],
  ['sign', /gpg failed to sign|failed to write commit object|error: Couldn't load public key|ssh-keygen.*sign/i],
  ['nothing', /nothing to commit|no changes added to commit|No stash entries found|No local changes to save|nothing added to commit/i]
]

/** Classify a failed command. stdout matters too: `git commit` prints 「nothing to commit」 there. */
export function classifyFailure(stderr: string, stdout = '', kind?: WriteKind): Failure {
  const text = `${stderr}\n${stdout}`
  let k: FailKind = 'other'
  for (const [name, re] of RULES) {
    if (re.test(text)) {
      k = name
      break
    }
  }
  // A local commit that fails without any of the known messages almost always means a hook
  // (pre-commit / commit-msg exit non-zero; git itself prints nothing).
  if (k === 'other' && kind === 'commit') k = 'hook'
  // Pulling a branch that is not checked out: git says 「rejected」, but nothing was pushed.
  if (k === 'behind' && kind === 'pull-into') k = 'diverged'
  return { kind: k, ...failWords(k) }
}

/** The most useful line of git's output for a band: the last `error:` / `fatal:` / `!` line. */
export function keyLine(stderr: string): string {
  const lines = stderr.split(/\r?\n|\r/).map((l) => l.trim()).filter(Boolean)
  const pick = [...lines].reverse().find((l) => /^(fatal|error):|^! |\[(remote )?rejected\]/.test(l))
  return pick ?? lines[lines.length - 1] ?? ''
}

export interface Progress {
  /** e.g. 「Writing objects」 */
  phase: string
  percent?: number
  /** e.g. 「12/19」 */
  count?: string
}

/** Parse git's `--progress` lines (they are separated by \r). Returns the latest one. */
export function parseProgress(chunk: string): Progress | null {
  const parts = chunk.split(/\r|\n/).map((s) => s.trim()).filter(Boolean)
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = /^(?:remote: )?([A-Za-z][A-Za-z ]+?):\s+(\d+)% \((\d+\/\d+)\)/.exec(parts[i])
    if (m) return { phase: m[1], percent: Number(m[2]), count: m[3] }
    const n = /^(?:remote: )?([A-Za-z][A-Za-z ]+?):\s+(\d+)(?:,|$)/.exec(parts[i])
    if (n) return { phase: n[1], count: n[2] }
  }
  return null
}
