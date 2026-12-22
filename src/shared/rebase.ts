// interactive rebase (M4b) — 「여기서부터 다시 정리…」. Pure: the window builds the same todo it
// previews, and the main process writes exactly that file for git (GIT_SEQUENCE_EDITOR copies it in,
// so no editor opens). Order is git's: oldest first, each line applied on top of the one above.
//
// reword: git would open an editor for the new message (and GIT_EDITOR=true would keep the old one).
// So a reworded commit stays `pick` and gets an `exec git commit --amend --only -F <file>` after its
// group — the message the user typed, read from a file, also after a conflict stop and --continue.
// squash keeps git's joined message (comments stripped); fixup drops its own message.

import { t } from './i18n'

export type TodoOp = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop'
export const TODO_OPS: TodoOp[] = ['pick', 'reword', 'squash', 'fixup', 'drop']

/** Keyboard letters in the view (git's own short forms). */
export const TODO_KEYS: Record<string, TodoOp> = { p: 'pick', r: 'reword', s: 'squash', f: 'fixup', d: 'drop' }

export const todoWord = (op: TodoOp): string => t(`rebase.op.${op}`)

export interface TodoItem {
  op: TodoOp
  hash: string
  subject: string
  /** reword: the whole new message (first line = subject) */
  message?: string
}

export interface PlanCommit {
  hash: string
  subject: string
  /** Full message (subject + body) */
  message: string
  author: string
  time: number
  /** Already on a remote branch: rewriting it needs a force push */
  pushed: boolean
}

export interface RebasePlan {
  /** Commit the list is rebuilt on (the parent of the first one), or null = from the root */
  base: string | null
  /** A friendly name for the base (a branch on it, else the short hash) */
  baseName: string
  /** Current branch, or null on a detached HEAD */
  branch: string | null
  head: string
  /** Oldest first */
  commits: PlanCommit[]
  /** Files with uncommitted changes (git refuses to start with them) */
  dirty: number
  /** Why it can't be done from here (merge commits in the range, not an ancestor, …) */
  problem?: string
}

/** Placeholder of the reword message file number n (1-based) in previews. */
export const msgPlaceholder = (n: number) => t('cmd.file.messageN', { n })

const one = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()

/** What is wrong with this list, or null when it can run. */
export function todoProblem(items: TodoItem[]): string | null {
  const kept = items.filter((i) => i.op !== 'drop')
  if (!items.length) return t('rebase.err.empty')
  if (!kept.length) return t('rebase.err.allDropped')
  if (kept[0].op === 'squash' || kept[0].op === 'fixup') return t('rebase.err.noAbove', { hash: kept[0].hash.slice(0, 7) })
  const empty = items.find((i) => i.op === 'reword' && !(i.message ?? '').trim())
  if (empty) return t('rebase.err.noMessage', { hash: empty.hash.slice(0, 7) })
  const seen = new Set<string>()
  for (const i of items) {
    if (!/^[0-9a-f]{7,64}$/i.test(i.hash)) return t('err.badHash')
    if (seen.has(i.hash)) return t('rebase.err.twice')
    seen.add(i.hash)
  }
  return null
}

/** Nothing changes: same order, every line `pick`. */
export function isUnchanged(items: TodoItem[], original: string[]): boolean {
  return items.length === original.length && items.every((it, i) => it.op === 'pick' && it.hash === original[i])
}

/** Reworded commits in todo order (their message files are numbered 1, 2, … in this order). */
export function rewords(items: TodoItem[]): TodoItem[] {
  return items.filter((i) => i.op === 'reword')
}

/** Shell-quote a path for an `exec` line. */
export function shQuote(p: string): string {
  return /^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`
}

/**
 * The todo git runs. `msgFile(n)` is the n-th reword message file (1-based): a real, shell-quoted
 * path in the main process, a placeholder in the preview. With `mark` (what git really runs) the amend happens only
 * when HEAD moved since: after 「건너뛰기」 it would rename the commit before it.
 */
export function buildTodo(items: TodoItem[], msgFile: (n: number) => string = msgPlaceholder, /** Shell-quoted scratch file */ mark?: string): string {
  const out: string[] = []
  let n = 0
  // The amend of a reworded commit goes after its group (the squash / fixup lines melded into it).
  let pendingExec: string | null = null
  const flush = () => {
    if (pendingExec) out.push(pendingExec)
    pendingExec = null
  }
  for (const it of items) {
    const subj = one(it.subject)
    if (it.op === 'drop') {
      out.push(`drop ${it.hash} ${subj}`)
      continue
    }
    if (it.op === 'squash' || it.op === 'fixup') {
      out.push(`${it.op} ${it.hash} ${subj}`)
      continue
    }
    flush()
    const guard = it.op === 'reword' && mark
    if (guard) out.push(`exec git rev-parse -q --verify HEAD > ${mark} || :`)
    out.push(`pick ${it.hash} ${subj}`)
    if (it.op === 'reword') pendingExec = `exec ${guard ? `test "$(cat ${mark})" = "$(git rev-parse HEAD)" || ` : ''}git commit --amend --only -q -F ${msgFile(++n)}`
  }
  flush()
  return out.join('\n') + '\n'
}

/** git rebase argv. base null = rewrite from the root commit. */
export function rebaseIArgs(base: string | null): string[] {
  return ['rebase', '-i', '--no-autosquash', base ?? '--root']
}

export interface ResultCommit {
  subject: string
  /** Subjects melded into it (squash · fixup) */
  folded: { subject: string; op: 'squash' | 'fixup' }[]
  reworded: boolean
  hash: string
}

/** The commits the rebase will leave, newest last (for the 「결과 미리보기」). */
export function resultCommits(items: TodoItem[]): ResultCommit[] {
  const out: ResultCommit[] = []
  for (const it of items) {
    if (it.op === 'drop') continue
    if ((it.op === 'squash' || it.op === 'fixup') && out.length) {
      out[out.length - 1].folded.push({ subject: it.subject, op: it.op })
      continue
    }
    const subject = it.op === 'reword' ? (it.message ?? '').split('\n')[0].trim() || it.subject : it.subject
    out.push({ subject, folded: [], reworded: it.op === 'reword', hash: it.hash })
  }
  return out
}

/** Move one item (drag · ⌥↑ / ⌥↓). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list
  const next = list.slice()
  const [it] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, it)
  return next
}

/** A short sentence of what changes, for the confirm band. `original` = hashes in the old order. */
export function summary(items: TodoItem[], original: string[] = []): string {
  const n = (op: TodoOp) => items.filter((i) => i.op === op).length
  const folds = n('squash') + n('fixup')
  const moved = original.length === items.length && items.some((it, i) => it.hash !== original[i])
  // Korean joins clauses (「…하고 …합니다」): each part has a middle form and an `.end` form.
  const parts: ['order' | 'fold' | 'reword' | 'drop', number][] = []
  if (moved) parts.push(['order', 0])
  if (folds) parts.push(['fold', folds])
  if (n('reword')) parts.push(['reword', n('reword')])
  if (n('drop')) parts.push(['drop', n('drop')])
  if (!parts.length) return t('rebase.sum.same')
  return parts.map(([k, v], i) => t(i === parts.length - 1 ? `rebase.sum.${k}.end` : `rebase.sum.${k}`, { n: v })).join(t('rebase.sum.join'))
}
