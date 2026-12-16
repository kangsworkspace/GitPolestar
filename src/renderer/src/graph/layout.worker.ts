/// <reference lib="webworker" />
import { layoutCommits, type LayoutInput, type LayoutState } from './layout'

export interface LayoutRequest {
  id: number
  commits: LayoutInput[]
  state?: LayoutState
}

self.onmessage = (e: MessageEvent<LayoutRequest>) => {
  const { id, commits, state } = e.data
  const t0 = performance.now()
  const out = layoutCommits(commits, state)
  ;(self as unknown as Worker).postMessage({ id, ...out, ms: performance.now() - t0 })
}
