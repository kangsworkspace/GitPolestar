import { describe, expect, it } from 'vitest'
import { rowCheckout } from '../src/renderer/src/actions'
import type { Ref, RefList } from '../src/shared/types'

// Double click on a commit row (결정 2026-12-16) — which checkout it means.
const list = (head: string | null, locals: string[], remotes: string[] = [], detached = false) =>
  ({
    head: { hash: 'h0', branch: head ?? undefined, detached },
    remotes: ['origin'],
    refs: [...locals.map((name) => ({ kind: 'local', name, full: `refs/heads/${name}` })), ...remotes.map((name) => ({ kind: 'remote', name, full: `refs/remotes/${name}` }))]
  }) as unknown as RefList
const row = (...names: string[]) => names.map((n) => ({ kind: n.startsWith('origin/') ? 'remote' : n.startsWith('v') ? 'tag' : 'local', name: n, full: n })) as unknown as Ref[]

describe('커밋 줄 두 번 누르기', () => {
  it('one local branch: switch to it (its synced remote and tags do not count)', () => {
    const v = { refs: list('main', ['main', 'feature/a'], ['origin/feature/a']) }
    expect(rowCheckout(v, 'h1', row('feature/a', 'origin/feature/a', 'v1.0'))).toEqual({ do: 'switch', ref: { kind: 'local', name: 'feature/a' } })
  })
  it('only a remote branch: make the local one that follows it', () => {
    expect(rowCheckout({ refs: list('main', ['main'], ['origin/b']) }, 'h1', row('origin/b'))).toEqual({ do: 'switch', ref: { kind: 'remote', name: 'origin/b' } })
  })
  it('several: choose — the current one is named too', () => {
    const v = { refs: list('main', ['main', 'a', 'b']) }
    expect(rowCheckout(v, 'h1', row('a', 'b'))).toEqual({ do: 'pick', refs: [{ kind: 'local', name: 'a' }, { kind: 'local', name: 'b' }] })
    expect(rowCheckout(v, 'h0', row('main', 'a'))).toEqual({ do: 'pick', refs: [{ kind: 'local', name: 'main' }, { kind: 'local', name: 'a' }] })
  })
  it('no branch: ask — never a silent detached HEAD', () => {
    expect(rowCheckout({ refs: list('main', ['main']) }, 'h1', row('v1.0'))).toEqual({ do: 'ask' })
  })
  it('a remote branch whose local one is elsewhere is not jumped to: ask about this commit', () => {
    expect(rowCheckout({ refs: list('main', ['main'], ['origin/main']) }, 'h1', row('origin/main'))).toEqual({ do: 'ask' })
    expect(rowCheckout({ refs: list('main', ['main'], ['origin/HEAD']) }, 'h1', row('origin/HEAD'))).toEqual({ do: 'ask' })
  })
  it('nothing to do: already there', () => {
    expect(rowCheckout({ refs: list('main', ['main']) }, 'h0', row('main'))).toEqual({ do: 'none' })
    expect(rowCheckout({ refs: list(null, ['main'], [], true) }, 'h0', [])).toEqual({ do: 'none' })
    expect(rowCheckout({}, 'h1', [])).toEqual({ do: 'none' })
  })
  it('detached on a commit that has one branch: go to the branch', () => {
    expect(rowCheckout({ refs: list(null, ['main'], [], true) }, 'h0', row('main'))).toEqual({ do: 'switch', ref: { kind: 'local', name: 'main' } })
  })
})
