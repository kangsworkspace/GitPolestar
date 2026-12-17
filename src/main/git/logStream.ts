// Deep scrolling without paying git's topology sort on every page (M1: 0.5 s per page on git.git).
//
// M1 ran `git log --topo-order -n 500 --skip N` per page; git re-walks and re-sorts the whole
// graph each time, so every page costs as much as the first. Here one `git log` (no -n) stays
// open per repository; we read its stdout until we have a page, then pause the pipe. When the
// pipe is paused git blocks on write — it keeps its sorted state and costs no CPU. The next page
// is just parsing. A request that does not continue where the stream is (reload, another
// position) restarts it with --skip. An idle stream is closed after a while to free memory.
import { StringDecoder } from 'node:string_decoder'
import type { ChildProcess } from 'node:child_process'
import { isUnbornError, logStreamArgs, parseLog, splitRecords } from '../../shared/gitParse'
import { dropHidden } from '../../shared/graphView'
import type { Commit, GraphView, LogPage, Result } from '../../shared/types'
import { killTree, newCommandId, report, spawnGit } from './runGit'

export interface StreamOptions {
  /** Close an idle stream after this many ms (default 60 s). */
  idleMs?: number
}

class LogStream {
  readonly started = Date.now()
  private child: ChildProcess
  private decoder = new StringDecoder('utf8')
  private buf = ''
  private ready: Commit[] = []
  private want = 0
  private done = false
  private exitCode: number | null = null
  private stderr = ''
  private waiters: (() => void)[] = []
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private id = newCommandId()
  private t0 = performance.now()
  private args: string[]
  private reported = false
  /** Commits handed out so far, counted from the start of history (includes the initial skip). */
  pos: number
  closed = false

  constructor(
    readonly repo: string,
    skip: number,
    private opts: StreamOptions,
    readonly view?: GraphView
  ) {
    this.pos = skip
    this.args = logStreamArgs(skip, view)
    this.child = spawnGit(repo, this.args)
    this.child.stdout!.on('data', (b: Buffer) => this.onData(this.decoder.write(b)))
    this.child.stderr!.on('data', (b: Buffer) => (this.stderr += b.toString('utf8')))
    this.child.on('close', (code) => {
      this.onData(this.decoder.end())
      if (this.buf.trim()) this.ready.push(...parseLog(this.buf))
      this.buf = ''
      this.done = true
      this.exitCode = code
      this.wake()
    })
    this.child.on('error', (e) => {
      this.stderr += String(e.message)
      this.done = true
      this.wake()
    })
  }

  private onData(s: string): void {
    if (!s) return
    this.buf += s
    const [recs, rest] = splitRecords(this.buf)
    this.buf = rest
    if (recs.length) this.ready.push(...parseLog(recs.join('\x1e')))
    // Keep one page in hand; pause git once it is there.
    if (this.ready.length >= this.want && !this.child.stdout!.isPaused()) this.child.stdout!.pause()
    this.wake()
  }

  private wake(): void {
    const w = this.waiters
    this.waiters = []
    for (const f of w) f()
  }

  async read(n: number): Promise<Result<LogPage>> {
    this.touch()
    this.want = n
    while (this.ready.length < n && !this.done) {
      if (this.child.stdout!.isPaused()) this.child.stdout!.resume()
      await new Promise<void>((r) => this.waiters.push(r))
    }
    if (this.done && this.exitCode !== 0 && this.ready.length === 0) {
      if (this.closed) return { ok: false, error: 'closed' }
      if (isUnbornError(this.stderr)) {
        this.reportOnce(0)
        return { ok: true, value: { commits: [], end: true } }
      }
      this.reportOnce(this.exitCode)
      return { ok: false, error: this.stderr.trim() || 'git log failed' }
    }
    const commits = dropHidden(this.ready.splice(0, n), this.view)
    this.reportOnce(0)
    this.pos += commits.length
    // Read ahead the next page while the user looks at this one.
    if (!this.done && this.child.stdout!.isPaused()) this.child.stdout!.resume()
    const end = this.done && this.ready.length === 0
    this.touch()
    return { ok: true, value: { commits, end } }
  }

  /** The command line gets one record per stream: time to the first page (later pages are ~free). */
  private reportOnce(code: number | null): void {
    if (this.reported) return
    this.reported = true
    report({
      id: this.id,
      repo: this.repo,
      args: this.args,
      code,
      ms: Math.round(performance.now() - this.t0),
      startedAt: this.started,
      stderr: code === 0 ? undefined : this.stderr.slice(-2000)
    })
  }

  private touch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => this.close(), this.opts.idleMs ?? 60_000)
    this.idleTimer.unref?.()
  }

  get finished(): boolean {
    return this.done
  }

  close(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    if (this.closed) return
    this.closed = true
    if (!this.done) killTree(this.child)
    this.wake()
  }
}

/** One stream per repository; page requests are served in order. */
export class LogReader {
  private streams = new Map<string, LogStream>()
  private chain = new Map<string, Promise<unknown>>()
  /** Number of `git log` processes started — the benchmark and tests read this. */
  spawned = 0

  constructor(private opts: StreamOptions = {}) {}

  page(repo: string, skip: number, limit: number, view?: GraphView): Promise<Result<LogPage>> {
    const prev = this.chain.get(repo) ?? Promise.resolve()
    const next = prev.then(() => this.pageNow(repo, skip, limit, view))
    this.chain.set(
      repo,
      next.catch(() => undefined)
    )
    return next
  }

  private async pageNow(repo: string, skip: number, limit: number, view?: GraphView): Promise<Result<LogPage>> {
    let s = this.streams.get(repo)
    if (!s || s.closed || s.pos !== skip || JSON.stringify(s.view) !== JSON.stringify(view)) {
      s?.close()
      s = new LogStream(repo, skip, this.opts, view)
      this.spawned++
      this.streams.set(repo, s)
    }
    const r = await s.read(limit)
    if (r.ok && r.value.end) {
      s.close()
      this.streams.delete(repo)
    }
    return r
  }

  /** Drop the stream (tab closed, or the repository changed). */
  close(repo: string): void {
    this.streams.get(repo)?.close()
    this.streams.delete(repo)
  }

  closeAll(): void {
    for (const s of this.streams.values()) s.close()
    this.streams.clear()
  }

  /** For tests: is a git log process open for this repo? */
  isOpen(repo: string): boolean {
    const s = this.streams.get(repo)
    return !!s && !s.closed && !s.finished
  }
}
