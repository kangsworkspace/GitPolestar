// A stop found before `git status` answered: the conflict list must still open when the WIP row comes.
import { beforeEach, expect, it, vi } from 'vitest'

const ROOT = '/repo'
const stop = { op: 'merge', key: 'k1' }
let conflict: unknown = stop
vi.stubGlobal('window', { tail: { conflict: async () => conflict }, addEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }) })

const { useStore, WIP } = await import('../src/renderer/src/store')
const { useConflict } = await import('../src/renderer/src/conflict')

const show = (list: string[], selected: string | null): void =>
  useStore.setState({ tabs: [{ root: ROOT, gen: 1, selected, list: list.map((hash) => ({ hash })) }] as never })
const selected = (): string | null => useStore.getState().tabs[0].selected
const refresh = (): Promise<void> => useConflict.getState().refresh(ROOT)

beforeEach(() => {
  conflict = stop
  const select = async (root: string, hash: string | null): Promise<void> =>
    useStore.setState((s) => ({ tabs: s.tabs.map((t) => (t.root === root ? { ...t, selected: hash } : t)) }))
  useStore.setState({ select: select as never })
  useConflict.setState({ repos: {}, merge: {} })
})

it('selects the WIP row at once when it is there', async () => {
  show([WIP, 'a'], 'a')
  await refresh()
  expect(selected()).toBe(WIP)
})

it('selects the WIP row when it comes after the stop was found', async () => {
  show(['a'], 'a')
  await refresh()
  expect(selected()).toBe('a')
  show([WIP, 'a'], 'a')
  await refresh()
  expect(selected()).toBe(WIP)
})

it('only once for a stop: a commit picked after that stays', async () => {
  show([WIP, 'a'], 'a')
  await refresh()
  show([WIP, 'a'], 'a')
  await refresh()
  expect(selected()).toBe('a')
})

it('a stop that ended before the row came leaves the selection alone', async () => {
  show(['a'], 'a')
  await refresh()
  conflict = null
  show([WIP, 'a'], 'a')
  await refresh()
  expect(selected()).toBe('a')
})
