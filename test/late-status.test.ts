// `git status` answering while the graph is being laid out: neither 「already here」 nor 「still to come」, and the
// changed files were gone for good (0.1.12). With many files its answer lands just there.
import { beforeEach, expect, it, vi } from 'vitest'

const ROOT = '/repo'
let answer: () => void = () => undefined
let hold: Promise<void> | undefined
const st = { files: [{ path: 'a.ts', x: '.', y: 'M', kind: 'changed' }] }
const head = { hash: 'c1', parents: [], author: 'mina', email: '', time: 1, refs: [], subject: 'one' }
const tail = {
  status: () => new Promise((r) => (answer = () => r({ ok: true, value: st }))),
  refs: async () => ({ ok: true, value: { head: { hash: 'c1', branch: 'main', detached: false }, refs: [], remotes: [], stashes: [] } }),
  log: async () => ({ ok: true, value: { commits: [head], end: true } }),
  show: async () => ({ ok: true, value: {} }),
  conflict: async () => null
}
vi.stubGlobal('window', { tail, addEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }) })
vi.mock('../src/renderer/src/graph/client', () => ({
  layoutAsync: async (list: unknown[]) => {
    await hold
    return { rows: list.map(() => ({ color: 0, edges: [] })), state: {}, ms: 0 }
  }
}))

const { useStore, WIP } = await import('../src/renderer/src/store')
const now = () => useStore.getState().tabs[0]
const settle = () => new Promise((r) => setTimeout(r, 20))

beforeEach(() => {
  hold = undefined
  useStore.setState({ tabs: [{ root: ROOT, gen: 1, selected: WIP, commits: [head], list: [{ ...head, hash: WIP }, head], index: new Map(), rows: [], wip: true, status: st }] as never, active: ROOT })
})

it('the answer lands during the layout: the row is there and stays selected', async () => {
  let go: () => void = () => undefined
  hold = new Promise((r) => (go = r))
  const done = useStore.getState().reload(ROOT, true)
  await settle()
  answer()
  await settle()
  go()
  await done
  await settle()
  expect([now().selected, now().wip, now().list.map((c) => c.hash)]).toEqual([WIP, true, [WIP, 'c1']])
})

it('it lands after the graph: the same', async () => {
  const done = useStore.getState().reload(ROOT, true)
  await done
  // What was known stays on screen meanwhile.
  expect([now().selected, now().list.map((c) => c.hash)]).toEqual([WIP, [WIP, 'c1']])
  answer()
  await settle()
  expect([now().selected, now().wip, now().list.map((c) => c.hash)]).toEqual([WIP, true, [WIP, 'c1']])
})
