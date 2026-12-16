// Per-repository work queue (plan 「명령 실행기 규칙」): writes run one at a time per repository,
// reads run at once (they use GIT_OPTIONAL_LOCKS=0 and never take index.lock).
// Different repositories never wait for each other.

export interface QueueState {
  /** Label of the write running now */
  running: string | null
  /** What it is, whatever the language of the label (WriteKind · 'publish') */
  kind?: string
  /** Writes waiting behind it */
  waiting: number
}

type Listener = (state: QueueState) => void

export class RepoQueue {
  private tail: Promise<unknown> = Promise.resolve()
  private runningLabel: string | null = null
  private runningKind: string | undefined
  private waitingCount = 0
  private listeners = new Set<Listener>()

  /** Reads are not queued. Kept as a method so call sites say which kind they are. */
  read<T>(fn: () => Promise<T>): Promise<T> {
    return fn()
  }

  /** Run fn after every write queued before it has finished (success or failure). */
  write<T>(label: string, fn: () => Promise<T>, kind?: string): Promise<T> {
    this.waitingCount++
    this.emit()
    const run = this.tail.then(async () => {
      this.waitingCount--
      this.runningLabel = label
      this.runningKind = kind
      this.emit()
      try {
        return await fn()
      } finally {
        this.runningLabel = null
        this.runningKind = undefined
        this.emit()
      }
    })
    this.tail = run.catch(() => undefined)
    return run
  }

  get state(): QueueState {
    return { running: this.runningLabel, ...(this.runningKind ? { kind: this.runningKind } : {}), waiting: this.waitingCount }
  }

  get busy(): boolean {
    return this.runningLabel !== null || this.waitingCount > 0
  }

  /** Resolves when every write queued so far is done. */
  idle(): Promise<void> {
    return this.tail.then(() => undefined)
  }

  onChange(l: Listener): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  private emit(): void {
    const s = this.state
    for (const l of this.listeners) l(s)
  }
}

export class Queues {
  private map = new Map<string, RepoQueue>()
  private created = new Set<(root: string, q: RepoQueue) => void>()

  get(root: string): RepoQueue {
    let q = this.map.get(root)
    if (!q) {
      q = new RepoQueue()
      this.map.set(root, q)
      for (const c of this.created) c(root, q)
    }
    return q
  }

  onCreate(cb: (root: string, q: RepoQueue) => void): void {
    this.created.add(cb)
  }
}
