// 「기록」 panel (plan 「명령 실행기 규칙」): every git command the app ran — args, start time,
// exit code, duration — kept per repository for this session (in memory, not saved).
import type { CommandRecord } from '../../shared/types'

export interface HistoryQuery {
  /** Only writes (and blocked writes) */
  writes?: boolean
  limit?: number
}

export class History {
  private byRepo = new Map<string, CommandRecord[]>()

  constructor(private perRepo = 1000) {}

  /** Add a record, or replace it in place when the same command reports again (running → done). */
  add(rec: CommandRecord): void {
    let list = this.byRepo.get(rec.repo)
    if (!list) {
      list = []
      this.byRepo.set(rec.repo, list)
    }
    // A running write is reported again when it ends; it is near the end, look from there.
    for (let i = list.length - 1; i >= 0 && i >= list.length - 50; i--) {
      if (list[i].id === rec.id) {
        list[i] = rec
        return
      }
    }
    list.push(rec)
    if (list.length > this.perRepo) list.splice(0, list.length - this.perRepo)
  }

  /** Newest first. */
  list(repo: string, q: HistoryQuery = {}): CommandRecord[] {
    const all = this.byRepo.get(repo) ?? []
    const out: CommandRecord[] = []
    for (let i = all.length - 1; i >= 0; i--) {
      const r = all[i]
      if (q.writes && !r.write) continue
      out.push(r)
      if (q.limit && out.length >= q.limit) break
    }
    return out
  }

  clear(repo: string): void {
    this.byRepo.delete(repo)
  }
}
