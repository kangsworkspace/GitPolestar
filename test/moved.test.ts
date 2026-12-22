// HEAD moves (a terminal, an agent) while something is prepared in the window: 「마지막 커밋 수정」 · the rebase list · the merge view.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildResult, keepEol, type ChunkPick, type ThreeWay } from '../src/shared/conflict'
import type { RefList } from '../src/shared/types'

const ROOT = '/repo'
const asked: string[] = []
let conflict: unknown = null
let plan: unknown
const tail = {
  conflict: async () => conflict,
  mergeDoc: async (_r: string, p: string) => (asked.push(p), { ok: false, error: { kind: 'x', message: '' } }),
  rebasePlan: async () => plan
}
vi.stubGlobal('window', { tail, addEventListener: () => {}, matchMedia: () => ({ matches: false, addEventListener: () => {} }) })
const { useStore, unamend } = await import('../src/renderer/src/store')
const { useConflict } = await import('../src/renderer/src/conflict')
const { useRebase } = await import('../src/renderer/src/rebase')
const { pushAction, pushRemote } = await import('../src/renderer/src/actions')

beforeEach(() => void (asked.length = 0))

it('amend goes off: the message it took goes, one that was edited stays', () => {
  const d = { summary: 'one', body: 'two', amend: true, of: 'a' }
  expect(unamend({ ...d, filled: 'one\ntwo' })).toEqual({ summary: '', body: '', amend: false })
  expect(unamend({ ...d, filled: 'one' })).toEqual({ summary: 'one', body: 'two', amend: false })
})

it('the merge view: the next stop reads the same file again', async () => {
  const at = (key: string) => ({ op: 'rebase', key, incoming: { name: 'x' }, mine: { name: 'y' } })
  useStore.setState({ tabs: [{ root: ROOT, gen: 1, selected: '__wip__', list: [], status: { files: [{ path: 'a.ts', kind: 'unmerged', x: 'U', y: 'U' }] } }] as never })
  conflict = at('1')
  await useConflict.getState().refresh(ROOT)
  await useConflict.getState().openMerge(ROOT, 'a.ts')
  await useConflict.getState().refresh(ROOT)
  expect(asked).toEqual(['a.ts'])
  conflict = at('2')
  await useConflict.getState().refresh(ROOT)
  expect(asked).toEqual(['a.ts', 'a.ts'])
})

describe('the rebase list follows HEAD', () => {
  const c = (hash: string) => ({ hash, subject: hash, message: hash, pushed: false })
  const P = (head: string, hashes: string[], branch = 'main') => ({ ok: true, value: { base: 'b', baseName: 'b', branch, head, commits: hashes.map(c) } })
  const ops = () => useRebase.getState().edits[ROOT]?.items.map((i) => `${i.op} ${i.hash}`)
  const move = async (hash: string) => {
    useStore.setState({ tabs: [{ root: ROOT, list: [], refs: { head: { hash, branch: 'main' }, refs: [] } }] as never })
    await new Promise((r) => setTimeout(r, 5))
  }
  beforeEach(async () => {
    await move('2')
    plan = P('2', ['1', '2'])
    await useRebase.getState().open(ROOT, '1')
    useRebase.getState().setOp(ROOT, 1, 'fixup')
  })
  it('a new commit is added, what was chosen stays', async () => {
    plan = P('3', ['1', '2', '3'])
    await move('3')
    expect(ops()).toEqual(['pick 1', 'fixup 2', 'pick 3'])
  })
  it('rewritten: starts over · another branch: closes', async () => {
    plan = P('9', ['1', '9'])
    await move('9')
    expect(ops()).toEqual(['pick 1', 'pick 9'])
    plan = P('8', ['1', '8'], 'other')
    await move('8')
    expect(ops()).toBeUndefined()
  })
  it('another branch on the same commit: closes', async () => {
    plan = P('2', ['1', '2'], 'y')
    useStore.setState({ tabs: [{ root: ROOT, list: [], refs: { head: { hash: '2', branch: 'y' }, refs: [] } }] as never })
    await new Promise((r) => setTimeout(r, 5))
    expect(ops()).toBeUndefined()
  })
})

describe('where a push goes', () => {
  const refs = (br: object) => ({ head: { branch: 'x', detached: false }, remotes: ['fork', 'origin'], refs: [{ full: 'refs/heads/x', name: 'x', kind: 'local', target: 'a', ...br }] }) as unknown as RefList
  const tab = (br: object) => ({ root: ROOT, refs: refs(br) }) as never
  it('a branch that follows one here goes to a remote, and follows it there', () => {
    expect(pushRemote(tab({ upstream: 'main', upstreamRemote: '.' }), 'x')).toBe('origin')
    expect(pushAction(tab({ upstream: 'main', upstreamRemote: '.' }))).toMatchObject({ remote: 'origin', setUpstream: true })
  })
  it('remote.pushDefault: there', () => {
    expect(pushAction(tab({ upstream: 'origin/x', upstreamRemote: 'origin', pushRemote: 'fork' }))).toMatchObject({ remote: 'fork', setUpstream: false })
  })
})

describe('the end of the lines in a merge result', () => {
  const w: ThreeWay = { chunks: [{ k: 'same', lines: ['a\r'] }, { k: 'conflict', base: [], mine: ['m\r'], inc: ['i\r'] }], finalNewline: true, noEol: { m: false, i: true } } as never
  it('typed text gets them back; the last line ends as in the side it came from', () => {
    expect(keepEol('a\nb\n', w)).toBe('a\r\nb\r\n')
    expect(keepEol('a\n', { ...w, chunks: [{ k: 'same', lines: ['a', 'b'] }] })).toBe('a\n')
    const inc: ChunkPick = { m: [false], i: [true], first: 'm', decided: true }
    expect(buildResult(w, [inc]).endsWith('i\r')).toBe(true)
  })
})
