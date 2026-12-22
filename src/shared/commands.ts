// Write commands — one button is one git command (plan 「기능별 구현」).
// Pure: the renderer uses the same function to show the preview that the main process runs,
// so the command line never shows something different from what is executed.

import { plain, t } from './i18n'
import { rebaseIArgs, summary, todoProblem, type TodoItem } from './rebase'
import { STASH_REF, storeLine } from './stash'

export type PullMode = 'ff-only' | 'merge' | 'rebase'
/** keep = Undo's safe 「hard」: moves HEAD and files, refuses to overwrite local changes. */
export type ResetMode = 'soft' | 'mixed' | 'hard' | 'keep'

export type WriteAction =
  | { kind: 'fetch' }
  | { kind: 'pull'; mode: PullMode }
  /** `exact` (here · force · delete · create · merge · rebase): a tag has the branch's name too, so git is told refs/heads/… (main/git/names.ts) */
  | { kind: 'push'; remote: string; branch: string; setUpstream: boolean; exact?: boolean }
  | { kind: 'push-force'; remote: string; branch: string; exact?: boolean }
  | { kind: 'push-delete'; remote: string; branch: string; exact?: boolean }
  | { kind: 'branch-create'; name: string; start?: string; exact?: boolean }
  | { kind: 'switch'; name: string }
  | { kind: 'switch-track'; remoteRef: string; name: string }
  | { kind: 'switch-detach'; hash: string }
  | { kind: 'branch-delete'; name: string; force: boolean }
  | { kind: 'branch-rename'; from: string; to: string }
  /**
   * Everything, or only `paths`. `tracked` leaves new files where they are · `staged` takes what is
   * staged and nothing else · `aside`: other files are staged, so they step aside meanwhile (git
   * would put them into the stash too).
   */
  | { kind: 'stash-push'; message: string; paths?: string[]; staged?: boolean; tracked?: boolean; aside?: boolean }
  /** `hash` = which stash is meant: stash@{n} moves when a terminal stashes in between (main/git/stash.ts) */
  | { kind: 'stash-pop'; ref?: string; hash?: string; /** What was staged is staged again (Undo of a stash) */ index?: boolean }
  | { kind: 'stash-apply'; ref: string; hash?: string }
  | { kind: 'stash-drop'; ref: string; hash?: string; what?: string }
  | { kind: 'stash-branch'; name: string; ref: string; hash?: string }
  /** git can't rename one: it and the ones above are taken off and put back, so their order stays */
  | { kind: 'stash-rename'; hash: string; message: string; above: { hash: string; message: string }[] }
  /** One file of a stash; the stash stays. `at` = the commit that has it (ChangedFile.at) */
  | { kind: 'stash-file'; hash: string; path: string; from?: string; at?: string }
  | { kind: 'stage'; paths: string[] }
  | { kind: 'stage-all' }
  | { kind: 'unstage'; paths: string[]; unborn: boolean }
  | { kind: 'unstage-all'; unborn: boolean }
  | { kind: 'commit'; message: string; amend: boolean; /** amend: the commit the message was taken from */ of?: string }
  // M3 — partial stage / discard, history edits, and the steps Undo runs
  | { kind: 'apply'; patch: string; to: 'index' | 'worktree'; reverse: boolean; what: string }
  | { kind: 'discard'; paths: string[] }
  | { kind: 'clean'; paths: string[] }
  | { kind: 'cherry-pick'; hash: string; merge: boolean }
  | { kind: 'revert'; hash: string; merge: boolean }
  | { kind: 'reset'; mode: ResetMode; hash: string; files?: number }
  | { kind: 'branch-restore'; name: string; hash: string }
  | { kind: 'stash-store'; hash: string; message: string }
  // M4a — operations that can stop on conflicts, and resolving them
  | { kind: 'merge'; name: string; into?: string; exact?: boolean }
  | { kind: 'rebase'; onto: string; branch?: string; exact?: boolean }
  | { kind: 'seq'; op: SeqOp; step: 'continue' | 'skip' | 'abort'; message?: string; what?: string }
  /** stash pop / apply left conflicts: back to HEAD, the stash stays in the list */
  /** `keep`: what was staged before the pop (a tree on that HEAD) — it comes back; plain `--merge` would drop it */
  | { kind: 'reset-merge'; keep?: { head: string; tree: string } }
  /** A whole file from one side (stage 2 = --ours, 3 = --theirs) */
  | { kind: 'checkout-side'; path: string; flag: '--ours' | '--theirs'; who: string }
  /** The merge view's result: written to the file, then `git add` */
  | { kind: 'resolve-save'; path: string; content: string }
  | { kind: 'resolve-delete'; path: string }
  // M4b — interactive rebase: the app writes the todo (GIT_SEQUENCE_EDITOR), no editor opens
  | { kind: 'rebase-i'; base: string | null; branch?: string; items: TodoItem[]; pushed?: number; what?: string; /** HEAD when the list was read: git would drop what came after */ head?: string }
  // 우클릭 메뉴 (12-16)
  /** With a message it is an annotated tag */
  | { kind: 'tag-create'; name: string; hash: string; message?: string }
  | { kind: 'tag-delete'; name: string }
  /** Undo of tag-delete: `hash` is the tag object itself, so an annotated tag comes back whole */
  | { kind: 'tag-restore'; name: string; hash: string }
  | { kind: 'tag-push'; remote: string; name: string }
  | { kind: 'tag-push-delete'; remote: string; name: string }
  /** Which remote branch a local one follows; null = none */
  | { kind: 'upstream'; branch: string; to: string | null }
  /** Pull for a branch that is not checked out: fast-forward only, no file is touched */
  | { kind: 'pull-into'; remote: string; from: string; branch: string }
  /** The line goes into the top .gitignore; git then says which line ignores `path` */
  | { kind: 'ignore'; pattern: string; path: string }
  /** Same, for a file git already follows: it also leaves the index (the file itself stays) */
  | { kind: 'untrack'; pattern: string; path: string }
  /** The file as it was in that commit. `dirty` = it has changes that would be lost */
  | { kind: 'restore-file'; hash: string; path: string; dirty?: boolean }

export type WriteKind = WriteAction['kind']
export type SeqOp = 'merge' | 'rebase' | 'cherry-pick' | 'revert' | 'am'
const SEQ_OPS: readonly SeqOp[] = ['merge', 'rebase', 'cherry-pick', 'revert', 'am']

/** Placeholder shown in previews for the temporary commit-message file. */
export const msgFile = (): string => t('cmd.file.message')
/** Placeholder for the temporary patch file of a hunk / line stage. */
export const patchFile = (): string => t('cmd.file.patch')
/** Placeholder for the staged state a partial stash puts back (`git write-tree` says its hash). */
export const treeFile = (): string => t('cmd.file.tree')

/** A recorded argv shows the placeholder instead of the app's temp file (message · patch). */
export function shownArg(a: string): string {
  if (!a.includes('tail-msg-')) return a
  return a.endsWith('.patch') ? patchFile() : msgFile()
}

/** 「push · origin/main」 → 「push」: every label is 「verb · what」 in both languages. */
export const verbOf = (label: string): string => label.split(' · ')[0]

export interface CommandSpec {
  args: string[]
  /** Commands around `args`, for the few writes that take more than one (main/git/stash.ts runs them) */
  pre?: string[][]
  more?: string[][]
  /** Short label for the progress band, e.g. 「push · origin/main」 */
  label: string
  /** Talks to a remote: gets --progress, may hit authentication */
  remote: boolean
  /** If set, the band asks for confirmation with this sentence before running */
  danger?: string
  /** Repository rule that can forbid it (RepoRules key) */
  rule?: 'push' | 'forcePush'
  /** The confirmation is a strong warning (reset --hard, discarding changes) */
  severe?: boolean
  /** git may open a commit-message editor: run with GIT_EDITOR=true (the app has no terminal) */
  editor?: boolean
  /** git rebase -i: the app's todo goes in through GIT_SEQUENCE_EDITOR (M4b) */
  sequence?: boolean
}

/**
 * Build the git argv for an action. `msg` is the real temp file for commit; previews
 * pass nothing and get the placeholder. Throws on invalid input (caller shows the message).
 */
export function commandFor(a: WriteAction, msg = msgFile(), patch = patchFile()): CommandSpec {
  switch (a.kind) {
    case 'fetch':
      return { args: ['fetch', '--all', '--prune', '--progress'], label: t('cmd.fetch.label'), remote: true }
    case 'pull': {
      const mode = a.mode === 'ff-only' ? ['--ff-only'] : a.mode === 'merge' ? ['--no-rebase', '--no-edit'] : ['--rebase']
      return { args: ['pull', ...mode, '--progress'], label: `${t('cmd.op.pull')}${a.mode === 'ff-only' ? '' : ` · ${t(`cmd.op.${a.mode}`)}`}`, remote: true }
    }
    case 'push':
      needRef(a.remote, t('cmd.what.remote'))
      needRef(a.branch, t('cmd.what.branch'))
      return {
        args: ['push', ...(a.setUpstream ? ['-u'] : []), '--progress', a.remote, headOf(a, a.branch)],
        label: `${t('cmd.op.push')} · ${a.remote}/${a.branch}`,
        remote: true,
        rule: 'push'
      }
    case 'push-force':
      needRef(a.remote, t('cmd.what.remote'))
      needRef(a.branch, t('cmd.what.branch'))
      // Plan: --force-with-lease only, never --force. The lease is what was fetched last, and the app fetches by itself:
      // --force-if-includes (git 2.30) also asks that this branch has once had what is on the remote.
      return {
        args: ['push', '--force-with-lease', '--force-if-includes', '--progress', a.remote, headOf(a, a.branch)],
        label: t('cmd.pushForce.label', { remote: a.remote, branch: a.branch }),
        remote: true,
        rule: 'forcePush',
        danger: t('cmd.pushForce.danger')
      }
    case 'push-delete':
      needRef(a.remote, t('cmd.what.remote'))
      needRef(a.branch, t('cmd.what.branch'))
      return {
        args: ['push', '--progress', a.remote, '--delete', headOf(a, a.branch)],
        label: t('cmd.pushDelete.label', { remote: a.remote, branch: a.branch }),
        remote: true,
        rule: 'push',
        danger: t('cmd.pushDelete.danger')
      }
    case 'branch-create':
      needBranch(a.name)
      if (a.start !== undefined) needRev(a.start)
      // From a remote branch git would follow it (「origin/develop」), and Pull would bring that one in. Its first Push
      // makes its own — unless it is that very branch.
      return { args: ['switch', '-c', a.name, ...(a.start?.includes('/') && a.start.slice(a.start.indexOf('/') + 1) !== a.name ? ['--no-track'] : []), ...(a.start ? [headOf(a, a.start)] : [])], label: t('cmd.branchCreate.label', { name: a.name }), remote: false }
    case 'switch':
      needBranch(a.name)
      return { args: ['switch', a.name], label: t('cmd.switch.label', { name: a.name }), remote: false }
    case 'switch-track':
      needBranch(a.name)
      needRef(a.remoteRef, t('cmd.what.remoteBranch'))
      return { args: ['switch', '-c', a.name, '--track', a.remoteRef], label: t('cmd.switchTrack.label', { name: a.name, ref: a.remoteRef }), remote: false }
    case 'switch-detach':
      needRev(a.hash)
      return { args: ['switch', '--detach', a.hash], label: t('cmd.detach.label', { hash: a.hash.slice(0, 7) }), remote: false }
    case 'branch-delete':
      needBranch(a.name)
      return {
        args: ['branch', a.force ? '-D' : '-d', a.name],
        label: t('cmd.branchDelete.label', { name: a.name }),
        remote: false,
        danger: a.force
          ? t('cmd.branchDelete.dangerForce')
          : t('cmd.branchDelete.danger')
      }
    case 'branch-rename':
      needBranch(a.from)
      needBranch(a.to)
      return { args: ['branch', '-m', a.from, a.to], label: t('cmd.rename.label', { from: a.from, to: a.to }), remote: false }
    case 'stash-push': {
      if (a.paths) needPaths(a.paths)
      const only = a.paths ? ['--', ...a.paths.map(literal)] : []
      return {
        args: ['stash', 'push', ...(a.staged ? ['--staged'] : a.tracked ? [] : ['-u']), ...(a.message.trim() ? ['-m', a.message.trim()] : []), ...only],
        label: `${t('cmd.op.stash')}${a.paths ? ` · ${fileWord(a.paths)}` : ''}`,
        remote: false,
        ...(a.aside && a.paths
          ? { pre: [['write-tree'], ['restore', '--staged', '--', ':/']], more: [['read-tree', treeFile()], ['reset', '-q', ...only]] }
          : {})
      }
    }
    case 'stash-pop':
      if (a.ref !== undefined) needStash(a.ref)
      return { args: ['stash', 'pop', ...(a.index ? ['--index'] : []), ...(a.ref ? [a.ref] : [])], label: `${t('cmd.op.pop')}${a.ref ? ` · ${a.ref}` : ''}`, remote: false }
    case 'stash-apply':
      needStash(a.ref)
      return { args: ['stash', 'apply', a.ref], label: `${t('cmd.op.apply')} · ${a.ref}`, remote: false }
    case 'stash-drop':
      needStash(a.ref)
      return {
        args: ['stash', 'drop', a.ref],
        label: t('cmd.stashDrop.label', { ref: a.ref }),
        remote: false,
        danger: a.what || a.ref
      }
    case 'stash-branch':
      needBranch(a.name)
      needStash(a.ref)
      return { args: ['stash', 'branch', a.name, a.ref], label: t('cmd.branchCreate.label', { name: a.name }), remote: false }
    case 'stash-rename': {
      if (!a.message.trim()) throw new Error(t('err.noName'))
      const all = [...a.above, { hash: a.hash, message: a.message.trim() }]
      all.forEach((x) => needHash(x.hash))
      const [args, ...more] = [...all.map(() => ['stash', 'drop', 'stash@{0}']), ...all.reverse().map(storeLine)]
      return { args, more, label: t('cmd.stashRename.label'), remote: false }
    }
    case 'stash-file': {
      needHash(a.at ?? a.hash)
      needPaths([a.path])
      const files = [...(a.from ? [a.from] : []), a.path].map(literal)
      return {
        pre: [['-c', 'log.showRoot=true', 'show', '--format=', '--binary', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '--diff-merges=first-parent', a.at ?? a.hash, '--', ...files]],
        args: ['apply', '--whitespace=nowarn', patch],
        label: `${t('cmd.op.apply')} · ${a.path}`,
        remote: false
      }
    }
    case 'stage':
      needPaths(a.paths)
      return { args: ['add', '-A', '--', ...a.paths.map(literal)], label: t('cmd.stage.label', { n: a.paths.length }), remote: false }
    case 'stage-all':
      return { args: ['add', '-A'], label: t('cmd.stageAll.label'), remote: false }
    case 'unstage':
      needPaths(a.paths)
      return a.unborn
        ? { args: ['rm', '--cached', '-r', '-q', '--', ...a.paths.map(literal)], label: t('cmd.unstage.label', { n: a.paths.length }), remote: false }
        : { args: ['restore', '--staged', '--', ...a.paths.map(literal)], label: t('cmd.unstage.label', { n: a.paths.length }), remote: false }
    case 'unstage-all':
      return a.unborn
        ? { args: ['rm', '--cached', '-r', '-q', '--', '.'], label: t('cmd.unstageAll.label'), remote: false }
        : { args: ['restore', '--staged', '--', ':/'], label: t('cmd.unstageAll.label'), remote: false }
    case 'commit':
      if (!a.amend && !a.message.trim()) throw new Error(t('cmd.err.noMessage'))
      // The message goes through a temp file (plan): no quoting problems, any length.
      return {
        args: ['commit', ...(a.amend ? ['--amend'] : []), ...(a.amend && !a.message.trim() ? ['--no-edit'] : ['-F', msg])],
        label: a.amend ? plain(t('commit.amend')) : t('cmd.commit.label'),
        remote: false
      }
    case 'apply': {
      if (!a.patch.trim()) throw new Error(t('cmd.err.noLines'))
      const args = ['apply', ...(a.to === 'index' ? ['--cached'] : []), ...(a.reverse ? ['-R'] : []), '--recount', '--whitespace=nowarn', patch]
      if (a.to === 'worktree') {
        return {
          args,
          label: t('cmd.discard.label', { what: a.what }),
          remote: false,
          severe: true,
          danger: t('cmd.danger.noUndo')
        }
      }
      return { args, label: `${t(a.reverse ? 'cmd.op.unstage' : 'cmd.op.stage')} · ${a.what}`, remote: false }
    }
    case 'discard':
      needPaths(a.paths)
      return {
        args: ['restore', '--worktree', '--', ...a.paths.map(literal)],
        label: t('cmd.discard.files', { n: a.paths.length }),
        remote: false,
        severe: true,
        danger: t('cmd.discard.danger', { what: fileWord(a.paths) })
      }
    case 'clean':
      needPaths(a.paths)
      return {
        args: ['clean', '-f', '-q', '--', ...a.paths.map(literal)],
        label: t('cmd.clean.label', { n: a.paths.length }),
        remote: false,
        severe: true,
        danger: t('cmd.clean.danger', { what: fileWord(a.paths) })
      }
    case 'cherry-pick':
      needHash(a.hash)
      return {
        args: ['cherry-pick', ...(a.merge ? ['-m', '1'] : []), a.hash],
        label: `${t('cmd.op.cherry-pick')} · ${a.hash.slice(0, 7)}`,
        remote: false,
        danger: t('cmd.cherryPick.danger', { more: a.merge ? t('cmd.firstParent') : '' })
      }
    case 'revert':
      needHash(a.hash)
      return {
        args: ['revert', '--no-edit', ...(a.merge ? ['-m', '1'] : []), a.hash],
        label: `${t('cmd.op.revert')} · ${a.hash.slice(0, 7)}`,
        remote: false,
        danger: t('cmd.revert.danger', { more: a.merge ? t('cmd.firstParent') : '' })
      }
    case 'reset': {
      needHash(a.hash)
      const short = a.hash.slice(0, 7)
      const danger =
        a.mode === 'soft'
          ? t('cmd.reset.soft')
          : a.mode === 'mixed'
            ? t('cmd.reset.mixed')
            : a.mode === 'keep'
              ? t('cmd.reset.keep')
              : t('cmd.reset.hard', { files: a.files ? t('cmd.reset.hardFiles', { n: a.files }) : '' })
      return { args: ['reset', `--${a.mode}`, a.hash], label: `${t('cmd.op.reset')} ${a.mode} · ${short}`, remote: false, danger, severe: a.mode === 'hard' }
    }
    case 'branch-restore':
      needBranch(a.name)
      needHash(a.hash)
      return { args: ['branch', a.name, a.hash], label: t('cmd.branchRestore.label', { name: a.name }), remote: false }
    case 'stash-store':
      needHash(a.hash)
      return { args: storeLine(a), label: t('cmd.stashStore.label'), remote: false }
    case 'merge':
      needRef(a.name, t('cmd.what.branch'))
      return {
        // With refs/heads/… git would write that into the message.
        args: ['merge', '--no-edit', ...(a.exact ? ['-m', `Merge branch '${a.name}'${a.into && !/^ma(in|ster)$/.test(a.into) ? ` into ${a.into}` : ''}`] : []), headOf(a, a.name)],
        label: `${t('cmd.op.merge')} · ${a.name}${a.into ? ` → ${a.into}` : ''}`,
        remote: false,
        danger: `${a.name} → ${a.into ?? 'HEAD'}`
      }
    case 'rebase':
      needRev(a.onto)
      return {
        args: ['rebase', headOf(a, a.onto)],
        label: `${t('cmd.op.rebase')} · ${a.branch ?? 'HEAD'} → ${a.onto.length === 40 ? a.onto.slice(0, 7) : a.onto}`,
        remote: false,
        danger: t('cmd.danger.hashes')
      }
    case 'seq': {
      if (!SEQ_OPS.includes(a.op)) throw new Error(t('cmd.err.badOp'))
      const w = t(`cmd.op.${a.op}`)
      const args = [a.op, `--${a.step}`]
      if (a.step === 'continue') return { args, label: t('cmd.continue.label', { op: w }), remote: false, editor: true }
      if (a.step === 'skip')
        return {
          args,
          label: t('cmd.skip.label', { op: w }),
          remote: false,
          editor: true,
          danger: t('cmd.skip.danger', { what: a.what ?? t('cmd.skip.this') })
        }
      return {
        args,
        label: t('cmd.abort.label'),
        remote: false,
        severe: true,
        danger: t('cmd.abort.danger', { op: w })
      }
    }
    case 'reset-merge':
      if (a.keep) [a.keep.head, a.keep.tree].forEach(needHash)
      return {
        // With `keep`: back to a commit that holds the staged work, then only HEAD goes where it was.
        ...(a.keep ? { pre: [['commit-tree', a.keep.tree, '-p', a.keep.head, '-m', 'staged']], more: [['reset', '--soft', a.keep.head]] } : {}),
        args: ['reset', '--merge', ...(a.keep ? [treeFile()] : [])],
        label: t('cmd.abort.label'),
        remote: false,
        severe: true,
        danger: t(a.keep ? 'cmd.resetMerge.danger' : 'cmd.resetMerge.dangerStaged')
      }
    case 'checkout-side':
      needPaths([a.path])
      return {
        args: ['checkout', a.flag, '--', literal(a.path)],
        more: [['add', '--', literal(a.path)]],
        label: t('cmd.takeSide.label', { who: a.who, path: a.path }),
        remote: false,
        danger: t('cmd.takeSide.danger')
      }
    case 'resolve-save':
      needPaths([a.path])
      return { args: ['add', '--', literal(a.path)], label: t('cmd.resolve.label', { path: a.path }), remote: false }
    case 'resolve-delete':
      needPaths([a.path])
      return { args: ['rm', '-q', '--', literal(a.path)], label: t('cmd.resolveDelete.label', { path: a.path }), remote: false }
    case 'rebase-i': {
      if (a.base !== null) needHash(a.base)
      const p = todoProblem(a.items)
      if (p) throw new Error(p)
      const where = a.base ? a.what ?? a.base.slice(0, 7) : t('rebase.firstCommit')
      const pushed = a.pushed ? t('cmd.rebaseI.pushed', { n: a.pushed }) : ''
      return {
        args: rebaseIArgs(a.base),
        label: t('cmd.rebaseI.label', { branch: a.branch ?? 'HEAD' }),
        remote: false,
        editor: true,
        sequence: true,
        danger: t('cmd.rebaseI.danger', { n: a.items.length, where, what: summary(a.items), pushed })
      }
    }
    case 'tag-create': {
      needTag(a.name)
      needRev(a.hash)
      const m = a.message?.trim()
      return { args: ['tag', ...(m ? ['-a', '-m', m] : []), a.name, a.hash], label: t('cmd.tagCreate.label', { name: a.name }), remote: false }
    }
    case 'tag-delete':
      needTag(a.name)
      return { args: ['tag', '-d', a.name], label: t('cmd.tagDelete.label', { name: a.name }), remote: false, danger: t('cmd.tagDelete.danger') }
    case 'tag-restore':
      needTag(a.name)
      needHash(a.hash)
      return { args: ['tag', a.name, a.hash], label: t('cmd.tagRestore.label', { name: a.name }), remote: false }
    case 'tag-push':
      needRef(a.remote, t('cmd.what.remote'))
      needTag(a.name)
      return { args: ['push', '--progress', a.remote, `refs/tags/${a.name}`], label: `${t('cmd.op.push')} · ${a.remote}/${a.name}`, remote: true, rule: 'push' }
    case 'tag-push-delete':
      needRef(a.remote, t('cmd.what.remote'))
      needTag(a.name)
      return {
        args: ['push', '--progress', a.remote, '--delete', `refs/tags/${a.name}`],
        label: t('cmd.tagPushDelete.label', { remote: a.remote, name: a.name }),
        remote: true,
        rule: 'push',
        danger: t('cmd.tagPushDelete.danger')
      }
    case 'upstream':
      needBranch(a.branch)
      if (a.to === null) return { args: ['branch', '--unset-upstream', a.branch], label: t('cmd.upstream.off', { name: a.branch }), remote: false }
      needRef(a.to, t('cmd.what.remoteBranch'))
      return { args: ['branch', `--set-upstream-to=${a.to}`, a.branch], label: t('cmd.upstream.label', { name: a.branch, to: a.to }), remote: false }
    case 'pull-into':
      needRef(a.remote, t('cmd.what.remote'))
      needBranch(a.from)
      needBranch(a.branch)
      // No 「+」: git refuses anything but a fast-forward.
      return {
        args: ['fetch', '--progress', a.remote, `refs/heads/${a.from}:refs/heads/${a.branch}`],
        label: `${t('cmd.op.pull')} · ${a.branch}`,
        remote: true
      }
    case 'ignore':
      needPaths([a.path])
      needPattern(a.pattern)
      return { args: ['check-ignore', '-v', '--', a.path], label: t('cmd.ignore.label', { pattern: a.pattern }), remote: false }
    case 'untrack':
      needPaths([a.path])
      needPattern(a.pattern)
      return {
        args: ['rm', '--cached', '-q', '--', literal(a.path)],
        label: t('cmd.untrack.label', { path: a.path }),
        remote: false,
        danger: t('cmd.untrack.danger', { pattern: a.pattern })
      }
    case 'restore-file':
      needPaths([a.path])
      needHash(a.hash)
      return {
        args: ['restore', `--source=${a.hash}`, '--worktree', '--', literal(a.path)],
        label: t('cmd.restoreFile.label', { path: a.path, hash: a.hash.slice(0, 7) }),
        remote: false,
        severe: a.dirty,
        danger: t(a.dirty ? 'cmd.restoreFile.dirty' : 'cmd.restoreFile.danger')
      }
  }
}

const headOf = (a: { exact?: boolean }, name: string): string => (a.exact ? `refs/heads/${name}` : name)

function needHash(v: string): void {
  if (!/^[0-9a-f]{7,64}$/i.test(v)) throw new Error(t('err.badHash'))
}

function fileWord(paths: string[]): string {
  return paths.length === 1 ? paths[0] : t('common.files', { n: paths.length })
}

/** Branch-name check that mirrors `git check-ref-format --branch` closely enough for the UI. */
export function branchNameProblem(name: string): string | null {
  if (!name) return t('err.noName')
  if (name.startsWith('-')) return t('name.err.dash')
  if (/\s/.test(name)) return t('name.err.space')
  if (/[~^:?*[\\\x00-\x1f\x7f]/.test(name)) return t('name.err.chars')
  if (name.includes('..')) return t('name.err.dots')
  if (name.includes('@{')) return t('name.err.at')
  if (name === '@' || name === 'HEAD') return t('name.err.reserved', { name })
  if (name.endsWith('/') || name.endsWith('.') || name.endsWith('.lock')) return t('name.err.end')
  if (name.startsWith('/') || name.includes('//') || /(^|\/)\./.test(name)) return t('name.err.place')
  return null
}

function needBranch(name: string): void {
  const p = branchNameProblem(name)
  if (p) throw new Error(t('cmd.err.branchName', { why: p }))
}

function needTag(name: string): void {
  const p = branchNameProblem(name)
  if (p) throw new Error(t('cmd.err.tagName', { why: p }))
}

/** One line of .gitignore */
function needPattern(p: string): void {
  if (!p.trim() || /[\r\n\0]/.test(p)) throw new Error(t('cmd.err.emptyPath'))
}

/** Anything that becomes a positional argument must not be mistaken for an option. */
function needRef(v: string, what: string): void {
  if (!v || v.startsWith('-') || /[\s\x00-\x1f]/.test(v)) throw new Error(t('cmd.err.badName', { what }))
}

function needRev(v: string): void {
  if (!/^[0-9a-f]{4,64}$/i.test(v) && branchNameProblem(v.replace(/^refs\/(heads|remotes|tags)\//, ''))) {
    throw new Error(t('cmd.err.badRev'))
  }
}

function needStash(ref: string): void {
  if (!STASH_REF.test(ref)) throw new Error(t('cmd.err.badStash'))
}

/** A path as a pathspec that means that file only (`[id].ts` is a pattern to git). */
export function literal(p: string): string {
  return /[*?[\\]/.test(p) || p.startsWith(':') ? `:(literal)${p}` : p
}

/** Every command a write runs, in order — what previews and the Undo band show. */
export const commandLines = (a: WriteAction): string[][] => {
  const s = commandFor(a)
  return [...(s.pre ?? []), s.args, ...(s.more ?? [])]
}

function needPaths(paths: string[]): void {
  if (!paths.length) throw new Error(t('cmd.err.noFiles'))
  // Paths always follow `--`, so a leading dash is fine; only empty strings are refused.
  if (paths.some((p) => !p)) throw new Error(t('cmd.err.emptyPath'))
}
