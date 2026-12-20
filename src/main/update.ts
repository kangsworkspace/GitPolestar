import { nextUpdate, type UpdateEvent, type UpdateState } from '../shared/update'

/** What does the downloading: electron-updater (updateEngine.ts), or a stand-in in tests. */
export interface UpdateEngine {
  /** Look once; `download` = go on and download what is found. What happens comes through `on`; never rejects. */
  check(download: boolean): void
  /** Download what the last look found */
  download(): void
  /** Stop a download that is running */
  cancel(): void
  /** Quit, install, start again. Only after 「staged」 */
  restart(): void
  on(tell: (e: UpdateEvent) => void): void
}

const FIRST = 15_000
const EVERY = 4 * 60 * 60_000

/**
 * When to look, and what the window is told. It always looks; it downloads by itself only with 자동 업데이트 on,
 * else when the user presses the button. Never restarts by itself, never opens a window.
 */
export class Updates {
  private state: UpdateState
  private engine: UpdateEngine | null = null
  private timers: NodeJS.Timeout[] = []
  private auto = false

  /** `load` null = this copy cannot update itself. */
  constructor(
    private readonly load: (() => Promise<UpdateEngine>) | null,
    private readonly tell: (s: UpdateState) => void
  ) {
    this.state = load ? { phase: 'idle' } : { phase: 'off' }
  }

  get(): UpdateState {
    return this.state
  }

  /** At start: the first look waits until the window is up. */
  start(auto: boolean): void {
    this.auto = auto
    this.arm(FIRST)
  }

  /** 설정 › 일반 › 자동 업데이트 */
  setAuto(auto: boolean): void {
    if (auto === this.auto) return
    this.auto = auto
    // On: look now, and take what is there. Off: what it started by itself stops; what the user asked for goes on.
    if (auto) return this.arm(0)
    if (this.state.phase === 'downloading' && !this.state.manual) this.engine?.cancel()
  }

  async check(manual: boolean): Promise<void> {
    const before = this.state.phase
    this.apply({ type: 'check', manual })
    if ((before !== 'idle' && before !== 'available') || !this.load) return
    try {
      if (!this.engine) {
        this.engine = await this.load()
        this.engine.on((e) => this.apply(e))
      }
      this.engine.check(this.auto)
    } catch {
      this.apply({ type: 'failed' })
    }
  }

  /** 「새 버전 · 업데이트」 */
  download(): void {
    if (this.state.phase !== 'available' || !this.engine) return
    this.apply({ type: 'download' })
    this.engine.download()
  }

  /** The × beside the progress bar */
  cancel(): void {
    if (this.state.phase === 'downloading') this.engine?.cancel()
  }

  restart(): void {
    if (this.state.phase === 'ready') this.engine?.restart()
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
  }

  private arm(first: number): void {
    this.stop()
    if (!this.load) return
    const look = (): void => void this.check(false)
    this.timers = [setTimeout(look, first), setInterval(look, EVERY)]
  }

  private apply(e: UpdateEvent): void {
    const s = nextUpdate(this.state, e)
    if (s === this.state) return
    this.state = s
    this.tell(s)
  }
}
