// Ties one repository's write queue, .git watcher, log stream and auto-fetch together.
// No Electron imports: tests drive it directly; main/index.ts wires its events to the window.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { commandFor, verbOf, type CommandSpec, type WriteAction } from '../../shared/commands'
import { fetchDue, fetchMinutes, ruleBlock } from '../../shared/rules'
import { classifyFailure, keyLine, parseProgress, type Progress } from '../../shared/gitErrors'
import type { ChangeReason, RepoRules, RepoState, WriteResult } from '../../shared/types'
import { bytesOf } from './bytes'
import { shellPathReady } from '../shellPath'
import { LogReader } from './logStream'
import { Queues } from './queue'
import { newCommandId, report, runGit } from './runGit'
import { RepoWatcher, type WatchOptions } from './watch'
import { isNeutral, readAfter, readBefore, readHead, stillValid, undoFor, undoView, type HeadState, type UndoSlot } from './undo'
import { exactName } from './names'
import { hasOwnContent, isStashSteps, locate, readStashes, runStashSteps, stagedTree } from './stash'
import { continueConfig, messageFile, readConflictState, readMergeDoc, takeSide, writeWorkFile } from './conflict'
import { addIgnore } from './ignore'
import { buildTodo, rewords, shQuote } from '../../shared/rebase'
import type { ConflictState, MergeDoc } from '../../shared/conflict'
import { t } from '../../shared/i18n'
import type { Result } from '../../shared/types'

/** Undo while stopped on conflicts: the only way back is 「그만두기」 (the window turns Undo into it). */
const conflictUndo = (): UndoSlot => ({ off: t('undo.off.conflict'), conflict: true })
const isConflictUndo = (u: UndoSlot | null): boolean => !!u && 'off' in u && !!u.conflict
/** Writes that may stop on conflicts and leave the repository mid-operation. */
const STOPPERS = new Set(['merge', 'rebase', 'rebase-i', 'cherry-pick', 'revert', 'pull', 'stash-pop', 'stash-apply', 'seq'])

export type { WriteResult }
export type HubState = RepoState

export interface HubEvents {
  /** Read the repository again. reason: our own write finished, .git changed outside, or an automatic fetch brought something. */
  changed(root: string, reason: ChangeReason): void
  state(root: string, state: HubState): void
}

export interface HubOptions {
  watch?: WatchOptions
  /** Milliseconds before a write counts as slow (default 30 s, plan). */
  slowMs?: number
  logIdleMs?: number
  /** How often the auto-fetch clock looks at the repositories (default 1 min) */
  fetchTickMs?: number
}

interface Session {
  watcher?: RepoWatcher
  abort?: AbortController
  slow: boolean
  progress?: Progress
  progressAt: number
  autoFetchError?: string
  /** … because the network was away: that passes by itself, so the clock goes on */
  offline?: boolean
  /** The clock's own fetch runs · when the one before it was · it was stopped for a click */
  autoFetching?: boolean
  fetchedBefore: number
  gaveWay?: boolean
  /** Its tab is closed; a write is still being finished */
  left?: boolean
  /** Undo slot: the last app action that changed something (M3) */
  undo: UndoSlot | null
  /** How `undo` was made, to say it again in another language */
  undoFrom?: { slot: UndoSlot; again: () => UndoSlot | 'neutral' }
  /** The app's stash pop / apply that stopped on conflicts (git leaves no file for it) */
  stashHint?: string
  /** That pop's stash: git keeps it on a conflict, so it is offered for dropping once they are resolved */
  popped?: string
  stashLeft?: RepoState['stashLeft']
  /** A stash pop / apply stopped on conflicts: what was staged before it */
  keep?: ConflictState['keep']
  /** An app operation stopped on conflicts: HEAD before it, to undo it once it is finished */
  pending?: { before: HeadState; label: string }
  /** Last fetch (app or automatic) or when the tab opened — auto-fetch counts from here */
  lastFetch: number
  /** interactive rebase: folder with the todo and reword messages, kept until the rebase ends */
  rebaseTmp?: string
}

/** HEAD and every ref, as one string: did anything move? */
async function refsNow(root: string): Promise<string> {
  const [h, r] = await Promise.all([readHead(root), runGit(root, ['for-each-ref', '--format=%(objectname)%(refname)'], { quiet: true })])
  return `${h.branch}\n${h.head}\n${r.stdout}`
}

export class Hub {
  readonly queues = new Queues()
  readonly log: LogReader
  private sessions = new Map<string, Session>()
  private fetchTimer: ReturnType<typeof setInterval> | null = null
  private fetchDefault = 0
  private fetchRoots: () => string[] = () => []

  constructor(
    private events: HubEvents,
    private rules: (root: string) => Promise<RepoRules | undefined> = async () => undefined,
    private opts: HubOptions = {}
  ) {
    this.log = new LogReader({ idleMs: opts.logIdleMs })
    this.queues.onCreate((root, q) => q.onChange(() => this.emitState(root)))
  }

  private session(root: string): Session {
    let s = this.sessions.get(root)
    if (!s) {
      s = { slow: false, progressAt: 0, undo: null, lastFetch: Date.now(), fetchedBefore: 0 }
      this.sessions.set(root, s)
    }
    return s
  }

  private emitState(root: string): void {
    const s = this.session(root)
    this.events.state(root, {
      ...this.queues.get(root).state,
      // The clock's own fetch keeps no button waiting: it gives way.
      ...(s.autoFetching ? { running: null, auto: true } : {}),
      slow: s.slow,
      progress: s.progress,
      autoFetchError: s.autoFetchError,
      undo: undoView(s.undo),
      stashLeft: s.stashLeft
    })
    s.stashLeft = undefined
  }

  /** Start watching .git for a repository shown in a tab. */
  async open(root: string): Promise<void> {
    const s = this.session(root)
    s.left = false
    if (s.watcher) return
    const r = await runGit(root, ['rev-parse', '--git-dir', '--git-common-dir'], { quiet: true })
    if (r.code !== 0) return
    const [g, c] = r.stdout.trim().split('\n')
    const abs = (p: string) => (isAbsolute(p) ? p : resolve(root, p))
    const w = new RepoWatcher(abs(g), abs(c ?? g), () => this.external(root), { ...this.opts.watch, look: () => refsNow(root) })
    s.watcher = w
    await w.start()
  }

  async close(root: string): Promise<void> {
    const s = this.sessions.get(root)
    this.log.close(root)
    if (!s) return
    // First: the tab may be opened again while this waits.
    const w = s.watcher
    s.watcher = undefined
    s.left = true
    await w?.close()
    // Half a commit · rebase is worse than one more second of work nobody sees.
    if (this.keeps(root)) await this.queues.get(root).idle()
    else if (s.left) s.abort?.abort()
    if (s.left) this.sessions.delete(root)
  }

  /** Is a write under way here that should not be cut off? (A fetch can be: nothing is lost.) */
  private keeps(root: string): boolean {
    const q = this.queues.get(root)
    return q.busy && q.state.kind !== 'fetch'
  }

  writing(): boolean {
    return [...this.sessions.keys()].some((r) => this.keeps(r))
  }

  /** Before quitting: let what is being written finish, for at most `ms`. */
  async settle(ms: number): Promise<void> {
    const all = Promise.all([...this.sessions.keys()].filter((r) => this.keeps(r)).map((r) => this.queues.get(r).idle()))
    await Promise.race([all, new Promise((r) => setTimeout(r, ms))])
  }

  async closeAll(): Promise<void> {
    if (this.fetchTimer) clearInterval(this.fetchTimer)
    this.fetchTimer = null
    for (const s of this.sessions.values()) s.abort?.abort()
    await Promise.all([...this.sessions.keys()].map((r) => this.close(r)))
    this.log.closeAll()
  }

  private external(root: string): void {
    // The log stream holds an old snapshot of the refs; the reload starts a new one.
    this.log.close(root)
    this.events.changed(root, 'external')
    void this.recheckUndo(root)
  }

  /** After a change from outside: is the undo still possible? (Turns the button off if not.) */
  async recheckUndo(root: string): Promise<void> {
    const s = this.sessions.get(root)
    if (!s?.undo || !('entry' in s.undo)) return
    const why = await stillValid(root, s.undo.entry)
    if (why) {
      s.undo = { off: why }
      this.emitState(root)
    }
  }

  /** The language changed: the Undo words are made again and every window state goes out again. */
  relabel(): void {
    for (const [root, s] of this.sessions) {
      if (isConflictUndo(s.undo)) s.undo = conflictUndo()
      else if (s.undoFrom && s.undoFrom.slot === s.undo) {
        const next = s.undoFrom.again()
        if (next !== 'neutral') s.undo = s.undoFrom.slot = next
      }
      this.emitState(root)
    }
  }

  undoState(root: string): UndoSlot | null {
    return this.sessions.get(root)?.undo ?? null
  }

  /**
   * Undo the last app action (toolbar Undo · ⌘Z). Checks the repository is still as the action
   * left it, then runs the steps through the queue. One level: afterwards there is nothing to undo.
   */
  async undo(root: string): Promise<WriteResult> {
    const s = this.session(root)
    const slot = s.undo
    const no = (title: string): WriteResult => ({
      ok: false, args: [], code: null, ms: 0, stdout: '', stderr: '', failure: { kind: 'other', title }, line: title
    })
    if (!slot) return no(t('undo.off.none'))
    if ('off' in slot) return no(slot.off)
    const why = await stillValid(root, slot.entry)
    if (why) {
      s.undo = { off: why }
      this.emitState(root)
      return no(why)
    }
    let last: WriteResult = no(t('undo.err.noSteps'))
    for (const step of slot.entry.steps) {
      last = await this.write(root, step, { undoing: true })
      if (!last.ok) break
    }
    s.undo = last.ok ? { off: t('undo.off.done', { what: slot.entry.label }) } : { off: t('undo.off.halfway') }
    this.emitState(root)
    return last
  }

  /** What is stopped on conflicts now (M4a), or null. Also forgets hints that no longer apply. */
  async conflict(root: string): Promise<ConflictState | null> {
    const s = this.session(root)
    const c = await readConflictState(root, { stash: s.stashHint })
    if (!c) {
      const had = !!s.pending || isConflictUndo(s.undo)
      const popped = s.popped
      const stash = !!s.stashHint
      s.stashHint = undefined
      s.popped = undefined
      s.keep = undefined
      s.pending = undefined
      // Resolved, not given up in a terminal: then nothing of the stash would be in the folder.
      if (popped && (await runGit(root, ['diff', '--quiet', 'HEAD'], { quiet: true })).code === 1) {
        const left = (await readStashes(root)).find((x) => x.hash === popped)
        if (left) s.stashLeft = { ref: left.ref, hash: left.hash }
      }
      if (had && isConflictUndo(s.undo)) s.undo = { off: t(stash ? 'undo.off.stashPop' : 'undo.off.outside') }
      if (had || s.stashLeft) this.emitState(root)
    } else if (!isConflictUndo(s.undo)) {
      // Stopped (also when started in a terminal): Undo means 「그만두기」 until it ends.
      s.undo = conflictUndo()
      this.emitState(root)
    }
    // HEAD moved meanwhile: what was staged belongs to the old one.
    if (s.keep && c && !c.key.startsWith(`stash:${s.keep.head}:`)) s.keep = undefined
    return c && s.keep ? { ...c, keep: s.keep } : c
  }

  /** The 3-way document of one conflicted file. */
  async mergeDoc(root: string, path: string): Promise<Result<MergeDoc>> {
    const c = await this.conflict(root)
    return readMergeDoc(root, path, c ?? { mine: { name: '', stage: 2 }, incoming: { name: '', stage: 3 } })
  }

  watcherStats(root: string): RepoWatcher['stats'] | undefined {
    return this.sessions.get(root)?.watcher?.stats
  }

  /** Stop the running write of this repository (「중단」). */
  cancel(root: string): void {
    this.sessions.get(root)?.abort?.abort()
  }

  /**
   * Something other than one git write that must not overlap with them (「GitHub에 올리기」: gh, or
   * remote add + push). Same queue, progress, 「중단」 and reload as a write. `undoOff` = why Undo stops here.
   */
  async job<T>(root: string, label: string, fn: (ctl: { signal: AbortSignal; progress: (chunk: string) => void }) => Promise<T>, undoOff?: (r: T) => string | null): Promise<T> {
    this.passFetch(root)
    return this.queues.get(root).write(label, async () => {
      const s = this.session(root)
      const abort = new AbortController()
      s.abort = abort
      s.slow = false
      s.progress = undefined
      s.watcher?.beginWrite()
      const progress = (chunk: string) => {
        const p = parseProgress(chunk)
        if (!p) return
        s.progress = p
        const now = Date.now()
        if (now - s.progressAt > 100) {
          s.progressAt = now
          this.emitState(root)
        }
      }
      try {
        const r = await fn({ signal: abort.signal, progress })
        const off = undoOff?.(r)
        if (off) s.undo = { off }
        return r
      } finally {
        s.abort = undefined
        s.progress = undefined
        s.watcher?.endWrite()
        this.log.close(root)
        this.emitState(root)
      }
    }, 'publish').finally(() => this.events.changed(root, 'self'))
  }

  /** Run one write through the repository queue. Never throws. */
  async write(root: string, action: WriteAction, opt: { auto?: boolean; undoing?: boolean } = {}): Promise<WriteResult> {
    let spec: CommandSpec
    try {
      spec = commandFor(action)
    } catch (e) {
      const msg = (e as Error).message
      return { ok: false, args: [], code: null, ms: 0, stdout: '', stderr: msg, failure: { kind: 'other', title: msg }, line: msg }
    }
    const rules = spec.rule ? await this.rules(root) : undefined
    const why = ruleBlock(action, rules)
    if (why) {
      // Plan: a forbidden button runs nothing; the command line says 「실행 안 함」.
      report({ id: newCommandId(), repo: root, args: spec.args, code: null, ms: 0, startedAt: Date.now(), blocked: why, write: true })
      return {
        ok: false,
        args: spec.args,
        code: null,
        ms: 0,
        stdout: '',
        stderr: '',
        failure: { kind: 'blocked', title: t('err.blocked', { why }) }
      }
    }

    const q = this.queues.get(root)
    if (!opt.auto) this.passFetch(root)
    let was = ''
    return q.write(spec.label, async (): Promise<WriteResult> => {
      const s = this.session(root)
      s.autoFetching = !!opt.auto
      s.gaveWay = false
      if (opt.auto) this.emitState(root)
      // Its hooks need the terminal's PATH (opened from Finder: read at start).
      await shellPathReady()
      const at = await locate(root, action)
      const there = at && (await exactName(root, at))
      if (!there) {
        const msg = t('err.stashGone')
        return { ok: false, args: spec.args, code: null, ms: 0, stdout: '', stderr: '', failure: { kind: 'other', title: msg } }
      }
      if (there !== action) {
        action = there
        spec = commandFor(action)
      }
      const since = action.kind === 'rebase-i' ? action.head : action.kind === 'commit' && action.amend ? action.of : undefined
      if (since) {
        // Made for the commit that was on top then. Another one now (a terminal, an agent): it would be dropped · overwritten.
        const now = await readHead(root)
        if (now.head !== since || (action.kind === 'rebase-i' && (now.branch || undefined) !== action.branch)) {
          return { ok: false, args: spec.args, code: null, ms: 0, stdout: '', stderr: '', failure: { kind: 'moved', title: t('err.headMoved') } }
        }
      }
      if (action.kind === 'restore-file' && !action.dirty && (await hasOwnContent(root, action.path))) {
        // Asked as if nothing were lost: the window asks again, with the strong warning.
        return { ok: false, args: spec.args, code: null, ms: 0, stdout: '', stderr: '', failure: { kind: 'dirty', title: t('cmd.restoreFile.dirty') } }
      }
      if (action.kind === 'fetch') was = await refsNow(root)
      const abort = new AbortController()
      s.abort = abort
      if (s.gaveWay) abort.abort()
      s.slow = false
      s.progress = undefined
      s.watcher?.beginWrite()
      let dir: string | null = null
      let args = spec.args
      let env: Record<string, string> | undefined
      // Undo: read what the write can change before it runs (inside the queue, so nothing slips in).
      const track = !opt.undoing && !isNeutral(action)
      try {
        const before = track ? await readBefore(root, action) : null
        const staged = action.kind === 'stash-pop' || action.kind === 'stash-apply' ? await stagedTree(root) : undefined
        if (action.kind === 'commit' && args.includes('-F')) {
          dir = await mkdtemp(join(tmpdir(), 'tail-msg-'))
          const file = join(dir, 'COMMIT_EDITMSG')
          await writeFile(file, action.message.endsWith('\n') ? action.message : action.message + '\n')
          args = commandFor(action, file).args
        } else if (action.kind === 'apply') {
          dir = await mkdtemp(join(tmpdir(), 'tail-msg-'))
          const file = join(dir, 'hunk.patch')
          await writeFile(file, bytesOf(action.patch))
          args = commandFor(action, undefined, file).args
        } else if (action.kind === 'rebase-i') {
          // The todo the window previewed, copied in by GIT_SEQUENCE_EDITOR; reword messages as files
          // for the `exec git commit --amend -F` lines (kept until the rebase ends — a stop may come first).
          await this.dropRebaseTmp(s)
          s.rebaseTmp = await mkdtemp(join(tmpdir(), 'tail-rebase-'))
          const files: string[] = []
          for (const [i, it] of rewords(action.items).entries()) {
            const f = join(s.rebaseTmp, `msg-${i + 1}.txt`)
            const m = (it.message ?? '').trim()
            await writeFile(f, m + '\n')
            files.push(f)
          }
          const todo = join(s.rebaseTmp, 'git-rebase-todo')
          await writeFile(todo, buildTodo(action.items, (n) => shQuote(files[n - 1]), shQuote(join(s.rebaseTmp, 'at'))))
          env = { GIT_SEQUENCE_EDITOR: `cp -- ${shQuote(todo)}` }
        } else if (action.kind === 'resolve-save') {
          // The merge view's result goes into the working file, then `git add` marks it resolved.
          try {
            await writeWorkFile(root, action.path, action.content)
          } catch (e) {
            const msg = t('merge.err.write', { why: (e as Error).message })
            const fail: WriteResult = { ok: false, args: spec.args, code: null, ms: 0, stdout: '', stderr: msg, failure: { kind: 'other', title: msg }, line: msg }
            return fail
          }
        } else if (action.kind === 'ignore') {
          // The line first; the command that follows is git's own check that it works.
          try {
            await addIgnore(root, action.pattern)
          } catch (e) {
            const msg = t('merge.err.write', { why: (e as Error).message })
            const fail: WriteResult = { ok: false, args: spec.args, code: null, ms: 0, stdout: '', stderr: msg, failure: { kind: 'other', title: msg }, line: msg }
            return fail
          }
        } else if (action.kind === 'seq' && action.step === 'continue' && action.message !== undefined && action.message.trim()) {
          // An edited message: git reads it from here (the editor is skipped with GIT_EDITOR=true).
          const f = await messageFile(root, action.op)
          if (f) {
            await writeFile(f, action.message.endsWith('\n') ? action.message : action.message + '\n')
            args = [...continueConfig(action.message), ...args]
          }
        }
        const exec = (argv: string[]) => runGit(root, argv, {
          write: true,
          env: spec.editor || env ? { ...(spec.editor ? { GIT_EDITOR: 'true' } : {}), ...env } : undefined,
          timeoutMs: 0,
          // Several commands that belong together: stopping between them would leave half of it.
          signal: spec.more ? undefined : abort.signal,
          slowMs: this.opts.slowMs,
          onSlow: () => {
            s.slow = true
            this.emitState(root)
          },
          onStderr: spec.remote
            ? (chunk) => {
                const p = parseProgress(chunk)
                if (!p) return
                s.progress = p
                const now = Date.now()
                if (now - s.progressAt > 100) {
                  s.progressAt = now
                  this.emitState(root)
                }
              }
            : undefined
        })
        if (action.kind === 'stash-file') dir = await mkdtemp(join(tmpdir(), 'tail-msg-'))
        const r = isStashSteps(action) ? await runStashSteps(root, action, exec, dir ?? '') : action.kind === 'checkout-side' ? await takeSide(root, action, exec) : await exec(args)
        // The file left the index; now the line that keeps it out.
        if (action.kind === 'untrack' && r.code === 0) await addIgnore(root, action.pattern).catch((e: Error) => Object.assign(r, { code: 1, stderr: t('merge.err.write', { why: e.message }) }))
        const ok = r.code === 0
        const shown = dir ? spec.args : args
        const res: WriteResult = { ok, args: shown, code: r.code, ms: r.ms, stdout: r.stdout, stderr: r.stderr }
        if (!ok) {
          res.failure = classifyFailure(r.stderr, r.stdout, action.kind)
          res.line = keyLine(r.stderr || r.stdout)
        } else {
          const n = /No local changes to save|nothing to commit/i.exec(r.stdout + r.stderr)
          if (n) res.notice = n[0]
        }
        if (opt.auto && s.gaveWay) s.lastFetch = s.fetchedBefore
        else if (opt.auto) {
          s.autoFetchError = ok ? undefined : res.failure?.title
          s.offline = !ok && res.failure?.kind === 'network'
        }
        else if (action.kind === 'fetch' && ok) s.autoFetchError = undefined
        // A fetch / pull by hand restarts this repository's auto-fetch clock (the clock sets its own).
        if ((action.kind === 'fetch' || action.kind === 'pull') && !opt.auto) s.lastFetch = Date.now()
        if (before && ok) {
          const after = await readAfter(root, action)
          const next = undoFor(action, before, after)
          if (next !== 'neutral') {
            s.undo = next
            s.undoFrom = { slot: next, again: () => undoFor(action, before, after) }
          }
        }
        if (!opt.undoing) await this.afterConflictWrite(root, action, res, before, staged)
        return res
      } finally {
        if (dir) await rm(dir, { recursive: true, force: true })
        s.abort = undefined
        s.autoFetching = false
        s.slow = false
        s.progress = undefined
        s.watcher?.endWrite()
        this.log.close(root)
        this.emitState(root)
      }
    }, action.kind).then(async (res) => {
      // One reload per write — the watcher stays quiet about our own changes.
      // An automatic fetch that brought nothing new does not reload at all.
      const fetchedNothing = action.kind === 'fetch' && res.ok && !/->/.test(res.stderr)
      if (!fetchedNothing) this.events.changed(root, opt.auto ? 'auto' : 'self')
      // … unless something else happened meanwhile (a commit in a terminal): the watcher kept quiet about that too.
      else if (this.sessions.get(root)?.watcher?.missed || (await refsNow(root)) !== was) this.external(root)
      return res
    })
  }

  /**
   * Conflicts and Undo (M4a). A write that stops on conflicts remembers HEAD before it; while
   * stopped, Undo is 「그만두기」. When --continue finishes the operation, Undo goes back to that HEAD
   * with `reset --keep` (for a merge started in a terminal: ORIG_HEAD, which git set to the same).
   */
  private async afterConflictWrite(root: string, action: WriteAction, res: WriteResult, before: HeadState | null, staged?: string): Promise<void> {
    const s = this.session(root)
    if (!STOPPERS.has(action.kind) && action.kind !== 'reset-merge') return
    // The rebase todo / messages are needed only while a rebase is under way.
    if (s.rebaseTmp && !(await readConflictState(root, { stash: s.stashHint }))) await this.dropRebaseTmp(s)
    if (!res.ok) {
      // A rebase -i also stops without a conflict (an `exec` amend refused by a hook): same stop.
      const stopped = res.failure?.kind === 'conflict' || (action.kind === 'rebase-i' && !!(await readConflictState(root)))
      if (!stopped) return
      if (action.kind === 'stash-pop' || action.kind === 'stash-apply') s.keep = staged && before?.head ? { head: before.head, tree: staged } : undefined
      if (action.kind === 'stash-pop') {
        s.stashHint = action.ref ?? 'stash@{0}'
        s.popped = (await readStashes(root)).find((x) => x.ref === s.stashHint)?.hash
      }
      if (action.kind === 'stash-apply') {
        s.stashHint = action.ref
        s.popped = undefined
      }
      if (before && !s.pending && action.kind !== 'stash-pop' && action.kind !== 'stash-apply' && action.kind !== 'seq') {
        s.pending = { before, label: verbOf(commandFor(action).label) }
      }
      s.undo = conflictUndo()
      return
    }
    if (action.kind === 'reset-merge' || (action.kind === 'seq' && action.step === 'abort')) {
      s.pending = undefined
      s.stashHint = undefined
      s.popped = undefined
      s.keep = undefined
      s.undo = { off: t('undo.off.aborted') }
      return
    }
    if (action.kind !== 'seq') return
    // continue / skip: stopped again (next rebase commit)? Then nothing changes yet.
    if (await readConflictState(root, { stash: s.stashHint })) {
      s.undo = conflictUndo()
      return
    }
    const after = await readHead(root)
    let base = s.pending?.before.head ?? null
    if (!base && (action.op === 'merge' || action.op === 'rebase')) base = (await runGit(root, ['rev-parse', '-q', '--verify', 'ORIG_HEAD'], { quiet: true })).stdout.trim() || null
    const label = s.pending?.label ?? action.op
    s.pending = undefined
    if (!base || !after.head || base === after.head) {
      s.undo = { off: t('undo.off.noStart', { what: label }) }
      return
    }
    s.undo = {
      entry: {
        label,
        text: t('undo.text.keep', { what: label, hash: base.slice(0, 7) }),
        steps: [{ kind: 'reset', mode: 'keep', hash: base }],
        expect: { head: after.head, branch: after.branch },
        checks: []
      }
    }
  }

  private async dropRebaseTmp(s: Session): Promise<void> {
    if (!s.rebaseTmp) return
    const d = s.rebaseTmp
    s.rebaseTmp = undefined
    await rm(d, { recursive: true, force: true })
  }

  /**
   * Plan: fetch every N minutes (0 = off). The app default comes from here; a repository can set its
   * own (설정 › 저장소 › 자동 fetch: 끔 · 5 · 15 · 30분, M4b). A clock looks once a minute; a
   * repository is fetched when its own interval has passed since its last fetch (or since it opened).
   * Skips busy repositories and ones whose last auto fetch failed for a reason that stays (a login, no such remote).
   */
  setAutoFetch(minutes: number, roots: () => string[]): void {
    this.fetchDefault = Math.max(0, minutes || 0)
    this.fetchRoots = roots
    if (this.fetchTimer) return
    this.fetchTimer = setInterval(() => void this.tickAutoFetch(), this.opts.fetchTickMs ?? 60_000)
    this.fetchTimer.unref?.()
  }

  /** One look of the auto-fetch clock (tests call it directly). Returns the repositories fetched. */
  async tickAutoFetch(now = Date.now()): Promise<string[]> {
    const due: string[] = []
    for (const root of this.fetchRoots()) {
      const s = this.session(root)
      if (this.queues.get(root).busy || (s.autoFetchError && !s.offline)) continue
      const m = fetchMinutes(await this.rules(root), this.fetchDefault)
      if (!fetchDue(s.lastFetch, m, now)) continue
      if (!(await this.hasRemote(root))) continue
      s.fetchedBefore = s.lastFetch
      s.lastFetch = now
      due.push(root)
      void this.write(root, { kind: 'fetch' }, { auto: true })
    }
    return due
  }

  /** The clock's own fetch on a slow line must not keep a click waiting: it stops, and comes again. */
  private passFetch(root: string): void {
    const s = this.sessions.get(root)
    if (!s?.autoFetching) return
    s.gaveWay = true
    s.abort?.abort()
  }

  private async hasRemote(root: string): Promise<boolean> {
    const r = await runGit(root, ['remote'], { quiet: true })
    return r.code === 0 && r.stdout.trim().length > 0
  }
}
