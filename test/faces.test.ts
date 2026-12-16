// Whose commits these are, shown on the graph only where it says something new.
import { describe, expect, it } from 'vitest'
import type { Commit, Ref } from '@shared/types'
import { FACE_EVERY, facesOf } from '../src/renderer/src/graph/faces'
import { layoutCommits } from '../src/renderer/src/graph/layout'

const c = (hash: string, parents: string[], author: string, more: Partial<Commit> = {}): Commit =>
  ({ hash, parents, author, email: author && `${author}@shop-web.test`, time: 0, subject: hash, refs: [], ...more }) as Commit
const shown = (list: Commit[], head?: string) => {
  const f = facesOf(list, layoutCommits(list).rows, head)
  return list.filter((_, i) => f[i]).map((x) => x.hash)
}

describe('그래프 위의 작성자', () => {
  it('one person in a row: the first only', () => {
    expect(shown([c('d', ['c'], 'mina'), c('c', ['b'], 'mina'), c('b', ['a'], 'mina'), c('a', [], 'mina')])).toEqual(['d'])
  })
  it('again where the person changes', () => {
    expect(shown([c('d', ['c'], 'mina'), c('c', ['b'], 'jun'), c('b', ['a'], 'jun'), c('a', [], 'mina')])).toEqual(['d', 'c', 'a'])
  })
  it('one person by e-mail, however the name is written', () => {
    expect(shown([c('b', ['a'], 'mina'), c('a', [], 'Mina K', { email: 'Mina@shop-web.test' })])).toEqual(['b'])
  })
  it('a merge keeps its ring; the line it brought in begins with a face', () => {
    const list = [c('m', ['b', 'y'], 'mina'), c('y', ['x'], 'jun'), c('x', ['a'], 'jun'), c('b', ['a'], 'mina'), c('a', [], 'mina')]
    expect(shown(list)).toEqual(['y', 'b'])
  })
  it('a new line in a lane used before begins with a face too', () => {
    const list = [
      c('m2', ['m1', 'y'], 'mina'), c('y', ['m1'], 'jun'), // lane 1, then free again
      c('m1', ['a', 'x'], 'mina'), c('x', ['a'], 'jun'), c('a', [], 'mina')
    ]
    expect(shown(list)).toEqual(['y', 'x', 'a'])
  })
  it('the polestar, a tag, a stash and 작업 중 keep their own marks', () => {
    const tag = { kind: 'tag', name: 'v1', full: 'refs/tags/v1' } as Ref
    const list = [c('WIP', ['h'], ''), c('h', ['t'], 'mina'), c('t', ['a'], 'mina', { refs: [tag] }), c('a', [], 'mina')]
    expect(shown(list, 'h')).toEqual(['a'])
    expect(shown([c('s', ['a'], 'mina', { stash: 'stash@{0}' }), c('a', [], 'mina')])).toEqual(['a'])
  })
  it('a long run shows it again, so one is always in sight', () => {
    const n = FACE_EVERY * 2 + 1
    const list = Array.from({ length: n }, (_, i) => c(`c${i}`, i + 1 < n ? [`c${i + 1}`] : [], 'mina'))
    expect(shown(list)).toEqual(['c0', `c${FACE_EVERY}`, `c${FACE_EVERY * 2}`])
  })
})
