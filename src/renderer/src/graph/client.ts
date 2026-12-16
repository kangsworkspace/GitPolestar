// Runs layoutCommits in a Web Worker (plan: lane computation off the UI thread).
import type { LayoutInput, LayoutRow, LayoutState } from './layout'
import { layoutCommits } from './layout'

type Reply = { id: number; rows: LayoutRow[]; state: LayoutState; ms: number }

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, (r: Reply) => void>()

function getWorker(): Worker | null {
  if (worker) return worker
  try {
    worker = new Worker(new URL('./layout.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<Reply>) => {
      const cb = pending.get(e.data.id)
      pending.delete(e.data.id)
      cb?.(e.data)
    }
    return worker
  } catch {
    return null
  }
}

export function layoutAsync(commits: LayoutInput[], state?: LayoutState): Promise<Reply> {
  const w = getWorker()
  if (!w) {
    const t0 = performance.now()
    const out = layoutCommits(commits, state)
    return Promise.resolve({ id: 0, ...out, ms: performance.now() - t0 })
  }
  const id = ++seq
  return new Promise((resolve) => {
    pending.set(id, resolve)
    w.postMessage({ id, commits, state })
  })
}
