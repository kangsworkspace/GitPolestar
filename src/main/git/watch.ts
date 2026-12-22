// .git watcher (plan: chokidar on HEAD · refs · index · packed-refs) → 「read again」, debounced.
//
// The app's own writes also change .git. While a write runs, events are dropped, and for a short
// settle time after it ends too (fs events arrive late); the app then reloads exactly once itself.
// So a write never causes two reloads, and a commit made in a terminal still causes one.
import { watch, type FSWatcher } from 'chokidar'
import { basename, join, relative, sep } from 'node:path'

export interface WatchOptions {
  /** Quiet time before firing (trailing debounce). Default 300 ms. */
  debounceMs?: number
  /** Fire at least this often during a long burst (external rebase). Default 2 s. */
  maxWaitMs?: number
  /** Ignore events for this long after one of our own writes ends. Default 600 ms. */
  settleMs?: number
  /** What the repository looks like now (refs): tells someone else's change in the settle time from our own late events */
  look?: () => Promise<string>
}

/** Top-level files in the git dir that mean 「the graph or the work tree status changed」. */
const TOP = new Set(['HEAD', 'index', 'packed-refs', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'ORIG_HEAD'])

export function isInteresting(gitDir: string, commonDir: string, path: string): boolean {
  if (path.endsWith('.lock')) return false
  const name = basename(path)
  if (path.startsWith(join(commonDir, 'refs') + sep) || path === join(commonDir, 'refs')) return true
  if (/^worktrees\/[^/]+(\/HEAD)?$/.test(relative(commonDir, path))) return true
  const relG = relative(gitDir, path)
  const relC = relative(commonDir, path)
  if (TOP.has(relG) || TOP.has(relC)) return true
  // Rebase state folders (M4 reads them; reloading when they appear / vanish is right already).
  if (/^rebase-(merge|apply)(\/|$)/.test(relG)) return name === 'rebase-merge' || name === 'rebase-apply' || name === 'done'
  return false
}

export class RepoWatcher {
  private w: FSWatcher | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private firstEventAt = 0
  private writing = 0
  private quietUntil = 0
  private mark: Promise<string> | undefined
  private late: ReturnType<typeof setTimeout> | null = null
  /** Something changed while a write ran */
  missed = false
  /** Events seen / fired / dropped — for tests and the status bar. */
  stats = { events: 0, fired: 0, dropped: 0 }

  constructor(
    private gitDir: string,
    private commonDir: string,
    private onChange: () => void,
    private opts: WatchOptions = {}
  ) {}

  async start(): Promise<void> {
    const targets = [
      ...[...TOP].map((f) => join(this.gitDir, f)),
      join(this.commonDir, 'packed-refs'),
      join(this.commonDir, 'refs'),
      join(this.gitDir, 'rebase-merge'),
      join(this.gitDir, 'rebase-apply'),
      // Other folders of this repository: one comes, goes, or switches its branch.
      join(this.commonDir, 'worktrees')
    ]
    this.w = watch([...new Set(targets)], {
      ignoreInitial: true,
      persistent: true,
      // Lock files come and go around every write; they are never interesting on their own.
      ignored: (p: string) => p.endsWith('.lock') || this.elsewhere(p)
    })
    const on = (path: string) => this.event(path)
    this.w.on('add', on).on('change', on).on('unlink', on).on('addDir', on).on('unlinkDir', on)
    await new Promise<void>((resolve) => this.w!.once('ready', () => resolve()))
  }

  /** Inside another worktree's git dir only its HEAD says something here. */
  private elsewhere(path: string): boolean {
    if (this.gitDir !== this.commonDir && path.startsWith(this.gitDir + sep)) return false
    return /^worktrees\/[^/]+\/(?!HEAD$)/.test(relative(this.commonDir, path))
  }

  private event(path: string): void {
    if (!isInteresting(this.gitDir, this.commonDir, path)) return
    this.stats.events++
    if (this.writing > 0 || Date.now() < this.quietUntil) {
      this.stats.dropped++
      if (this.writing > 0) this.missed = true
      else this.lookLater()
      return
    }
    const now = Date.now()
    if (!this.timer) this.firstEventAt = now
    if (this.timer) clearTimeout(this.timer)
    const maxWait = this.opts.maxWaitMs ?? 2000
    const wait = Math.max(0, Math.min(this.opts.debounceMs ?? 300, this.firstEventAt + maxWait - now))
    this.timer = setTimeout(() => this.fire(), wait)
  }

  /** An event right after our own write: most likely its own, arriving late. Once it is quiet, see if refs moved since. */
  private lookLater(): void {
    const mark = this.mark
    if (this.late || !mark || !this.opts.look) return
    this.late = setTimeout(() => {
      this.late = null
      void Promise.all([mark, this.opts.look!()]).then(([was, now]) => {
        if (was !== now && this.w && this.mark === mark && !this.writing) this.fire()
      })
    }, Math.max(0, this.quietUntil - Date.now()))
  }

  private fire(): void {
    this.timer = null
    if (this.writing > 0) return
    this.stats.fired++
    this.onChange()
  }

  /** An app write starts: drop events (the app reloads once when it ends). */
  beginWrite(): void {
    if (!this.writing++) this.missed = false
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  endWrite(): void {
    this.writing = Math.max(0, this.writing - 1)
    this.quietUntil = Date.now() + (this.opts.settleMs ?? 600)
    this.mark = this.w ? this.opts.look?.() : undefined
  }

  async close(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    if (this.late) clearTimeout(this.late)
    this.timer = this.late = null
    await this.w?.close()
    this.w = null
  }
}
