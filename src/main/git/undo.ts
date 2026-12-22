// Undo (M3): one level — the last app action of this repository, per session.
//
// Before an app write runs, the state it can change is read (HEAD, branch, the ref it touches);
// after it succeeds, `undoFor` turns before → after into the steps that go back. HEAD moves are
// undone to HEAD@{1} of the reflog (= HEAD before the write, checked), with the safest reset that
// does the job: --soft for a commit / amend / soft reset, --mixed for a mixed reset, --keep where
// files change (it refuses to overwrite work in progress instead of throwing it away).
// Pushes and discards can't be undone: the slot then holds the reason and the button is off.
// Before undoing, the repository must still be as the action left it (nothing else moved HEAD).
import { commandLines, type WriteAction } from '../../shared/commands'
import { formatCommand } from '../../shared/gitParse'
import type { UndoView } from '../../shared/types'
import { runGit } from './runGit'
import { APP_NAME } from '../../shared/brand'
import { plain, t } from '../../shared/i18n'
import { isUnnamed } from '../../shared/stash'
import type { StashEntry } from '../../shared/types'
import { readStashes } from './stash'

export interface HeadState {
  head: string | null
  branch: string | null
}

/** What the write needs read beforehand, beyond HEAD. */
export interface Before extends HeadState {
  /** branch-delete: the branch's commit · tag-delete: what the tag ref holds */
  hash?: string
  /** upstream: what the branch followed (null = nothing) */
  upstream?: string | null
  /** stash pop · drop · rename · branch: the stash it is about */
  stash?: StashEntry
  /** stash-push: refs/stash before it */
  top?: string
  /** stash pop · branch: nothing was uncommitted, so what is there afterwards is the stash */
  clean?: boolean
}

export interface After extends HeadState {
  /** stash-push: refs/stash after it (the new stash) */
  stash?: string
  /** HEAD@{0} reflog subject, e.g. 「commit: feat: x」 */
  reflog?: string
  /** HEAD@{1} hash — must be before.head for a HEAD move */
  prev?: string
}

export interface UndoEntry {
  label: string
  text: string
  steps: WriteAction[]
  /** HEAD must still be here (and on this branch) */
  expect?: HeadState
  /** refs that must still have these values (null = must not exist) */
  checks: { ref: string; want: string | null }[]
  reflog?: string
}

export type UndoSlot = { entry: UndoEntry } | { off: string; /** stopped on conflicts (hub.ts) */ conflict?: boolean }

/** Writes that leave Undo as it was (nothing to undo, nothing lost). */
export function isNeutral(a: WriteAction): boolean {
  switch (a.kind) {
    case 'fetch':
    case 'stage':
    case 'stage-all':
    case 'unstage':
    case 'unstage-all':
    case 'branch-restore':
    case 'stash-store':
    case 'tag-restore':
    // Nothing is lost: a tag · a branch moved on the remote's own commits · a line in .gitignore.
    case 'tag-push':
    case 'pull-into':
    case 'ignore':
    // M4a: resolving files is part of the stopped operation; its Undo is 「그만두기」
    case 'checkout-side':
    case 'resolve-save':
    case 'resolve-delete':
      return true
    case 'apply':
      return a.to === 'index'
    default:
      return false
  }
}

const short = (h: string | null | undefined) => (h ? h.slice(0, 7) : '')

/** Go back to where HEAD was: the branch if there was one, else the commit (detached). */
function backTo(b: HeadState): WriteAction | null {
  if (b.branch) return { kind: 'switch', name: b.branch }
  if (b.head) return { kind: 'switch-detach', hash: b.head }
  return null
}

/**
 * The undo of a successful write. 'neutral' = keep the previous slot.
 * Pure: the git reads happen in readBefore / readAfter.
 */
export function undoFor(a: WriteAction, b: Before, after: After): UndoSlot | 'neutral' {
  if (isNeutral(a)) return 'neutral'
  const moved = b.head !== after.head || b.branch !== after.branch
  const headEntry = (label: string, text: string, steps: WriteAction[]): UndoSlot => ({
    entry: { label, text, steps, expect: { head: after.head, branch: after.branch }, checks: [], reflog: after.reflog }
  })
  const resetBack = (mode: 'soft' | 'mixed' | 'keep'): WriteAction[] => [{ kind: 'reset', mode, hash: b.head! }]

  switch (a.kind) {
    case 'commit':
      if (!b.head) return { off: t('undo.off.firstCommit') }
      return a.amend
        ? headEntry(plain(t('commit.amend')), t('undo.text.amend', { hash: short(b.head) }), resetBack('soft'))
        : headEntry(t('cmd.commit.label'), t('undo.text.commit', { hash: short(b.head) }), resetBack('soft'))
    case 'reset':
      if (!b.head || !moved) return 'neutral'
      if (a.mode === 'soft') return headEntry(t('cmd.op.reset'), t('undo.text.resetSoft', { hash: short(b.head) }), resetBack('soft'))
      if (a.mode === 'mixed')
        return headEntry(t('cmd.op.reset'), t('undo.text.resetMixed', { hash: short(b.head) }), resetBack('mixed'))
      return headEntry(
        t('cmd.op.reset'),
        t('undo.text.resetHard', { hash: short(b.head) }),
        resetBack('keep')
      )
    case 'revert':
    case 'cherry-pick':
    case 'pull':
      if (!b.head || !moved) return 'neutral'
      return headEntry(
        t(`cmd.op.${a.kind}`),
        a.kind === 'pull'
          ? t('undo.text.pull', { hash: short(b.head) })
          : `HEAD → ${short(b.head)}`,
        resetBack('keep')
      )
    case 'merge':
    case 'rebase':
    case 'rebase-i':
      // Finished without conflicts (a stop is handled by the hub: Undo = 그만두기 until it ends).
      if (!b.head || !moved) return 'neutral'
      return headEntry(
        a.kind === 'rebase-i' ? t('cmd.rebaseI.verb') : t(`cmd.op.${a.kind}`),
        a.kind === 'merge'
          ? t('undo.text.merge', { hash: short(b.head), name: a.name })
          : t('undo.text.rebase', { what: a.kind === 'rebase-i' ? t('cmd.rebaseI.verb') : t('cmd.op.rebase'), hash: short(b.head) }),
        resetBack('keep')
      )
    case 'switch':
    case 'switch-detach': {
      if (!moved) return 'neutral'
      const back = backTo(b)
      if (!back) return { off: t('undo.off.nowhere') }
      return headEntry(t('undo.label.checkout'), t('undo.text.switch', { name: b.branch ?? short(b.head) }), [back])
    }
    case 'branch-create':
    case 'switch-track': {
      const back = backTo(b)
      const steps: WriteAction[] = [...(back ? [back] : []), { kind: 'branch-delete', name: a.name, force: true }]
      const s = headEntry(t('undo.label.branchCreate'), t('undo.text.branchCreate', { back: b.branch ?? short(b.head), name: a.name }), steps)
      if ('entry' in s) s.entry.checks.push({ ref: `refs/heads/${a.name}`, want: after.head })
      return s
    }
    case 'branch-delete':
      if (!b.hash) return { off: t('undo.off.branchHash') }
      return {
        entry: {
          label: t('undo.label.branchDelete'),
          text: t('undo.text.branchDelete', { name: a.name, hash: short(b.hash) }),
          steps: [{ kind: 'branch-restore', name: a.name, hash: b.hash }, ...(b.upstream ? [{ kind: 'upstream' as const, branch: a.name, to: b.upstream }] : [])],
          checks: [{ ref: `refs/heads/${a.name}`, want: null }]
        }
      }
    case 'branch-rename':
      return {
        entry: {
          label: t('undo.label.rename'),
          text: `${a.to} → ${a.from}`,
          steps: [{ kind: 'branch-rename', from: a.to, to: a.from }],
          checks: [{ ref: `refs/heads/${a.from}`, want: null }]
        }
      }
    case 'tag-create':
      return {
        entry: {
          label: t('undo.label.tagCreate'),
          text: t('cmd.tagDelete.label', { name: a.name }),
          steps: [{ kind: 'tag-delete', name: a.name }],
          checks: []
        }
      }
    case 'tag-delete':
      if (!b.hash) return 'neutral'
      return {
        entry: {
          label: t('undo.label.tagDelete'),
          text: t('cmd.tagRestore.label', { name: a.name }),
          steps: [{ kind: 'tag-restore', name: a.name, hash: b.hash }],
          checks: [{ ref: `refs/tags/${a.name}`, want: null }]
        }
      }
    case 'upstream':
      if (b.upstream === undefined || b.upstream === a.to) return 'neutral'
      return {
        entry: {
          label: t('undo.label.upstream'),
          text: `${a.branch} → ${b.upstream ?? t('common.none')}`,
          steps: [{ kind: 'upstream', branch: a.branch, to: b.upstream }],
          checks: []
        }
      }
    case 'stash-push':
      // 「No local changes to save」: the one on top is an older one.
      if (!after.stash || after.stash === b.top) return 'neutral'
      return {
        entry: {
          label: t('cmd.op.stash'),
          text: t('cmd.op.pop'),
          steps: [{ kind: 'stash-pop', ref: 'stash@{0}', index: true }],
          checks: [{ ref: 'refs/stash', want: after.stash }]
        }
      }
    case 'stash-drop':
      if (!b.stash) return { off: t('undo.off.noStash') }
      return {
        entry: {
          label: t('undo.label.stashDrop'),
          text: t('undo.text.stashDrop', { hash: short(b.stash.hash) }),
          steps: [{ kind: 'stash-store', hash: b.stash.hash, message: b.stash.raw || t('undo.stashMessage', { app: APP_NAME }) }],
          checks: []
        }
      }
    case 'stash-rename':
      if (!b.stash) return 'neutral'
      return {
        entry: {
          label: t('cmd.stashRename.label'),
          text: b.stash.raw,
          steps: [{ ...a, message: b.stash.raw }],
          checks: []
        }
      }
    case 'stash-pop':
    case 'stash-branch': {
      // Back into a stash, edits made since included — nothing is thrown away. With other work in the
      // folder beforehand there is no telling them apart.
      if (!b.clean || !b.stash) return { off: t('undo.off.stashPop') }
      const again: WriteAction = { kind: 'stash-push', message: isUnnamed(b.stash) ? '' : b.stash.message }
      const back = a.kind === 'stash-branch' ? backTo(b) : null
      return headEntry(
        a.kind === 'stash-branch' ? t('undo.label.branchCreate') : t('cmd.op.pop'),
        t('cmd.op.stash'),
        [again, ...(back ? [back] : []), ...(a.kind === 'stash-branch' ? [{ kind: 'branch-delete' as const, name: a.name, force: true }] : [])]
      )
    }
    case 'stash-apply':
    case 'stash-file':
      return { off: t('undo.off.stashPop') }
    case 'push':
    case 'push-force':
    case 'push-delete':
    case 'tag-push-delete':
      return { off: t('undo.off.push') }
    case 'untrack':
      return { off: t('undo.off.untrack') }
    case 'restore-file':
      return a.dirty ? { off: t('undo.off.discard') } : 'neutral'
    case 'apply':
    case 'discard':
    case 'clean':
      return { off: t('undo.off.discard') }
    default:
      return 'neutral'
  }
}

/** The view the toolbar shows. */
export function undoView(slot: UndoSlot | null): UndoView {
  if (!slot) return { off: t('undo.off.none') }
  if ('off' in slot) return { off: slot.off }
  const e = slot.entry
  return {
    label: e.label,
    text: e.text,
    steps: e.steps.flatMap((s) => commandLines(s).map((x) => formatCommand(x))),
    reflog: e.reflog
  }
}

// ---------- git reads ----------

export async function readHead(root: string): Promise<HeadState> {
  const [h, b] = await Promise.all([
    runGit(root, ['rev-parse', '-q', '--verify', 'HEAD'], { quiet: true }),
    runGit(root, ['symbolic-ref', '-q', '--short', 'HEAD'], { quiet: true })
  ])
  return { head: h.code === 0 ? h.stdout.trim() : null, branch: b.code === 0 ? b.stdout.trim() : null }
}

async function revParse(root: string, ref: string): Promise<string | null> {
  const r = await runGit(root, ['rev-parse', '-q', '--verify', `${ref}^{commit}`], { quiet: true })
  return r.code === 0 ? r.stdout.trim() : null
}

export async function readBefore(root: string, a: WriteAction): Promise<Before> {
  const b: Before = await readHead(root)
  if (a.kind === 'branch-delete') b.hash = (await revParse(root, `refs/heads/${a.name}`)) ?? undefined
  if (a.kind === 'tag-delete') {
    const r = await runGit(root, ['rev-parse', '-q', '--verify', `refs/tags/${a.name}`], { quiet: true })
    if (r.code === 0) b.hash = r.stdout.trim()
  }
  if (a.kind === 'stash-push') b.top = (await revParse(root, 'refs/stash')) ?? undefined
  if (a.kind === 'branch-delete') {
    const [up, track] = (await runGit(root, ['for-each-ref', '--format=%(upstream:short)%09%(upstream:track)', `refs/heads/${a.name}`], { quiet: true })).stdout.trim().split('\t')
    if (up && track !== '[gone]') b.upstream = up
  }
  if (a.kind === 'upstream') {
    const r = await runGit(root, ['for-each-ref', '--format=%(upstream:short)', `refs/heads/${a.branch}`], { quiet: true })
    if (r.code === 0) b.upstream = r.stdout.trim() || null
  }
  if (a.kind === 'stash-drop' || a.kind === 'stash-pop' || a.kind === 'stash-branch' || a.kind === 'stash-rename') {
    const list = await readStashes(root)
    b.stash = a.kind === 'stash-rename' ? list.find((s) => s.hash === a.hash) : list.find((s) => s.ref === (a.ref ?? 'stash@{0}'))
  }
  if (a.kind === 'stash-pop' || a.kind === 'stash-branch') {
    const s = await runGit(root, ['status', '--porcelain'], { quiet: true })
    b.clean = s.code === 0 && !s.stdout.trim()
  }
  return b
}

export async function readAfter(root: string, a: WriteAction): Promise<After> {
  const after: After = await readHead(root)
  if (a.kind === 'stash-push') after.stash = (await revParse(root, 'refs/stash')) ?? undefined
  const r = await runGit(root, ['reflog', '-n', '2', '--format=%H%x1f%gs', 'HEAD', '--'], { quiet: true })
  if (r.code === 0) {
    const [cur, prev] = r.stdout.split('\n').filter(Boolean)
    if (cur) after.reflog = `HEAD@{0}: ${cur.split('\x1f')[1] ?? ''}`
    if (prev) after.prev = prev.split('\x1f')[0]
  }
  return after
}

/** Is the repository still as the action left it? null = yes, else why not. */
export async function stillValid(root: string, e: UndoEntry): Promise<string | null> {
  if (e.expect) {
    const now = await readHead(root)
    if (now.head !== e.expect.head || now.branch !== e.expect.branch) {
      return t('undo.off.headMoved', { now: now.branch ?? short(now.head) ?? t('common.none') })
    }
  }
  for (const c of e.checks) {
    const v = await revParse(root, c.ref)
    if (v !== c.want) return t('undo.off.refMoved', { ref: c.ref.replace(/^refs\/(heads\/)?/, '') })
  }
  return null
}
