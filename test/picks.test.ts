// Several files picked in 바뀐 파일 (⌘ · ⇧ click): what one action does to all of them, and where the
// keyboard goes when the rows it was on leave. Through the app: test/e2e-picks.test.ts.
import { describe, expect, it } from 'vitest'
import { nextRow, pickedActions, type Picked } from '../src/renderer/src/picks'
import type { StatusFile } from '../src/shared/types'

const file = (path: string, xy: string, o: Partial<StatusFile> = {}): StatusFile => ({ path, x: xy[0], y: xy[1], kind: 'changed', ...o }) as StatusFile
const u = (f: StatusFile): Picked => ({ key: `u:${f.path}`, f })
const s = (f: StatusFile): Picked => ({ key: `s:${f.path}`, f })
const fresh = (path: string) => file(path, '??', { kind: 'untracked' })

describe('pickedActions', () => {
  it('one command takes them all', () => {
    const a = pickedActions([u(file('a.ts', '.M')), u(file('b.ts', '.D'))], false)
    expect(a).toEqual({ stage: { kind: 'stage', paths: ['a.ts', 'b.ts'] }, unstage: null, discard: [{ kind: 'discard', paths: ['a.ts', 'b.ts'] }] })
  })

  it('a renamed file goes with its old name', () => {
    const a = pickedActions([s(file('new.ts', 'R.', { from: 'old.ts' })), s(file('c.ts', 'A.'))], true)
    expect(a).toEqual({ stage: null, unstage: { kind: 'unstage', paths: ['new.ts', 'old.ts', 'c.ts'], unborn: true }, discard: [] })
  })

  it('both lists: each command only takes its own rows', () => {
    const both = file('both.ts', 'MM')
    const a = pickedActions([u(both), s(both), s(file('c.ts', 'M.'))], false)
    expect(a.stage).toEqual({ kind: 'stage', paths: ['both.ts'] })
    expect(a.unstage).toEqual({ kind: 'unstage', paths: ['both.ts', 'c.ts'], unborn: false })
    expect(a.discard).toEqual([{ kind: 'discard', paths: ['both.ts'] }])
  })

  it('new files are deleted, changed ones put back: two commands', () => {
    expect(pickedActions([u(fresh('n.ts')), u(file('a.ts', '.M'))], false).discard).toEqual([
      { kind: 'discard', paths: ['a.ts'] },
      { kind: 'clean', paths: ['n.ts'] }
    ])
  })

  it('a conflicted file among them: nothing is thrown away', () => {
    expect(pickedActions([u(file('x.ts', 'UU', { kind: 'unmerged' })), u(file('a.ts', '.M'))], false).discard).toEqual([])
  })
})

describe('nextRow', () => {
  const order = ['u:a', 'u:b', 'u:c', 's:d']
  it('the next one of the same list, else the one before', () => {
    expect(nextRow(order, ['u:a'])).toBe('u:b')
    expect(nextRow(order, ['u:a', 'u:b'])).toBe('u:c')
    expect(nextRow(order, ['u:c'])).toBe('u:b')
    expect(nextRow(order, ['u:a', 'u:c'])).toBe('u:b')
  })
  it('never the other list: the same key there does the opposite', () => {
    expect(nextRow(order, ['u:a', 'u:b', 'u:c'])).toBeUndefined()
    expect(nextRow(order, ['s:d'])).toBeUndefined()
  })
})
