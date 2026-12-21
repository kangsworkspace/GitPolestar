// 바깥 작업 재생 (12-21): what changed in a repository while the app was not the one changing it —
// a commit, merge or push made in a terminal (often by an agent), or what an automatic fetch brought.
// Two reads of the refs, one list of commits → the things to show, in the order they are shown.
import { describe, expect, it } from 'vitest'
import { enqueue, inTabOrder, replayEvents, type ReplayEvent } from '../src/renderer/src/replay'
import type { BranchRef, Commit, RefList, StashEntry } from '../src/shared/types'

const c = (hash: string, ...parents: string[]): Commit => ({ hash, parents, author: 'mina', email: 'mina@shop-web.test', time: 1, refs: [], subject: `subject ${hash}` })
const ref = (kind: 'local' | 'remote' | 'tag', name: string, target: string, more: Partial<BranchRef> = {}): BranchRef => ({
  full: `refs/${kind === 'local' ? 'heads' : kind === 'remote' ? 'remotes' : 'tags'}/${name}`,
  name,
  kind,
  target,
  ...more
})
const refs = (head: string | null, ...r: BranchRef[]): RefList => ({ head: head ? { detached: false, branch: head, hash: r.find((x) => x.kind === 'local' && x.name === head)?.target } : { detached: true }, refs: r })
const known = (...h: string[]) => new Set(h)
/** kind · ref · what it is about, short enough to read in a row */
const brief = (events: ReplayEvent[]) => events.map((e) => [e.kind, e.ref, e.hash ?? e.n].filter((x) => x !== undefined).join(' '))

describe('replayEvents — what happened outside the app', () => {
  it('nothing on the first read, nothing when nothing moved', () => {
    const now = refs('main', ref('local', 'main', 'a'))
    expect(replayEvents(undefined, now, [c('a')], known())).toEqual([])
    expect(replayEvents(now, now, [c('a')], known('a'))).toEqual([])
    expect(replayEvents(now, undefined, [c('a')], known('a'))).toEqual([])
  })

  it('a commit on the branch: who, what, where', () => {
    const got = replayEvents(refs('main', ref('local', 'main', 'a')), refs('main', ref('local', 'main', 'b')), [c('b', 'a'), c('a')], known('a'))
    expect(got).toEqual([{ kind: 'commit', ref: 'main', refKind: 'local', hash: 'b', subject: 'subject b', author: 'mina', email: 'mina@shop-web.test' }])
  })

  it('several commits come oldest first; one with two parents is a merge, after what it brought', () => {
    const list = [c('m', 'b', 'x'), c('x', 'a'), c('b', 'a'), c('a')]
    const got = replayEvents(refs('main', ref('local', 'main', 'a')), refs('main', ref('local', 'main', 'm')), list, known('a'))
    expect(brief(got)).toEqual(['commit main b', 'commit main x', 'merge main m'])
  })

  it('more than five on one branch: the older ones are one line, the newest four are shown', () => {
    const list = [...Array.from({ length: 9 }, (_, i) => c(`n${i}`, i === 8 ? 'a' : `n${i + 1}`)), c('a')]
    const got = replayEvents(refs('main', ref('local', 'main', 'a')), refs('main', ref('local', 'main', 'n0')), list, known('a'))
    expect(brief(got)).toEqual(['more main 5', 'commit main n3', 'commit main n2', 'commit main n1', 'commit main n0'])
  })

  it('a new branch, with the commits made on it; a commit is shown once, under the current branch first', () => {
    const before = refs('main', ref('local', 'main', 'a'))
    expect(brief(replayEvents(before, refs('main', ref('local', 'main', 'a'), ref('local', 'feature/pay', 'a')), [c('a')], known('a')))).toEqual(['branch feature/pay'])
    const after = refs('main', ref('local', 'feature/pay', 'c'), ref('local', 'main', 'b'))
    expect(brief(replayEvents(before, after, [c('c', 'b'), c('b', 'a'), c('a')], known('a')))).toEqual(['commit main b', 'branch feature/pay', 'commit feature/pay c'])
  })

  it('a branch · tag that is gone, a new tag', () => {
    const before = refs('main', ref('local', 'main', 'a'), ref('local', 'old', 'a'), ref('remote', 'origin/old', 'a'), ref('tag', 'v1', 'a'))
    const after = refs('main', ref('local', 'main', 'a'), ref('tag', 'v2', 'a'))
    expect(replayEvents(before, after, [c('a')], known('a'))).toEqual([
      { kind: 'tag', ref: 'v2', refKind: 'tag' },
      { kind: 'delete', ref: 'old', refKind: 'local' },
      { kind: 'delete', ref: 'origin/old', refKind: 'remote' },
      { kind: 'delete', ref: 'v1', refKind: 'tag' }
    ])
  })

  it('moved back = rewind; moved aside = rewritten (rebase · amend); moved ahead onto commits already here = forward', () => {
    const list = [c('c', 'b'), c('b', 'a'), c('a')]
    const at = (h: string) => refs('main', ref('local', 'main', h))
    expect(brief(replayEvents(at('c'), at('a'), [c('a')], known('a', 'b', 'c')))).toEqual(['rewind main'])
    // amend: the new commit does not come after the old one
    expect(brief(replayEvents(at('b'), at('b2'), [c('b2', 'a'), c('a')], known('a', 'b')))).toEqual(['rewrite main 1'])
    // a fast-forward to what a fetch had already brought
    const ff = replayEvents(refs('main', ref('local', 'main', 'a'), ref('remote', 'origin/main', 'c')), refs('main', ref('local', 'main', 'c'), ref('remote', 'origin/main', 'c')), list, known('a', 'b', 'c'))
    expect(brief(ff)).toEqual(['forward main 2'])
  })

  it('push: the remote branch comes to where the local one already was', () => {
    const list = [c('b', 'a'), c('a')]
    const before = refs('main', ref('local', 'main', 'b', { upstream: 'origin/main' }), ref('remote', 'origin/main', 'a'))
    const after = refs('main', ref('local', 'main', 'b', { upstream: 'origin/main' }), ref('remote', 'origin/main', 'b'))
    expect(replayEvents(before, after, list, known('a', 'b'))).toEqual([{ kind: 'push', ref: 'origin/main', refKind: 'remote' }])
    // the first push of a new branch: no upstream yet, the name says it
    const first = replayEvents(refs('pay', ref('local', 'pay', 'b')), refs('pay', ref('local', 'pay', 'b'), ref('remote', 'origin/pay', 'b')), list, known('a', 'b'))
    expect(brief(first)).toEqual(['push origin/pay'])
  })

  it('what a fetch brought: the commits under the remote branch — a PR merged on GitHub is a merge', () => {
    const list = [c('m', 'a', 'x'), c('x', 'a'), c('a')]
    const before = refs('main', ref('local', 'main', 'a'), ref('remote', 'origin/main', 'a'))
    const after = refs('main', ref('local', 'main', 'a'), ref('remote', 'origin/main', 'm'))
    const got = replayEvents(before, after, list, known('a'))
    expect(brief(got)).toEqual(['commit origin/main x', 'merge origin/main m'])
    expect(got[0].refKind).toBe('remote')
  })

  it('local and remote moved together to new commits: shown once, and neither push nor pull is claimed', () => {
    const before = refs('main', ref('local', 'main', 'a'), ref('remote', 'origin/main', 'a'))
    const after = refs('main', ref('local', 'main', 'b'), ref('remote', 'origin/main', 'b'))
    expect(brief(replayEvents(before, after, [c('b', 'a'), c('a')], known('a')))).toEqual(['commit main b'])
  })

  it('another branch is checked out; a stash is put away · taken out', () => {
    const two = [ref('local', 'main', 'a'), ref('local', 'pay', 'a')]
    expect(replayEvents(refs('main', ...two), refs('pay', ...two), [c('a')], known('a'))).toEqual([{ kind: 'switch', ref: 'pay', refKind: 'local' }])
    const stash = (n: number): StashEntry[] => Array.from({ length: n }, (_, i) => ({ hash: `s${i}`, base: 'a', ref: `stash@{${i}}`, time: 1, message: 'wip', raw: 'On main: wip' }))
    const withStash = (n: number): RefList => ({ ...refs('main', ...two), stashes: stash(n) })
    expect(brief(replayEvents(withStash(0), withStash(1), [c('a')], known('a')))).toEqual(['stash'])
    expect(brief(replayEvents(withStash(2), withStash(1), [c('a')], known('a')))).toEqual(['pop'])
  })

  it('a side branch that was made, worked on and merged: its commits are told under it, then the merge', () => {
    const before = refs('main', ref('local', 'main', 'a'))
    const after = refs('main', ref('local', 'main', 'm'), ref('local', 'pay', 'p2'))
    const got = replayEvents(before, after, [c('m', 'a', 'p2'), c('p2', 'p1'), c('p1', 'a'), c('a')], known('a'))
    expect(brief(got)).toEqual(['branch pay', 'commit pay p1', 'commit pay p2', 'merge main m'])
    // a branch put on the commit just made comes after it
    const kept = replayEvents(before, refs('main', ref('local', 'main', 'b'), ref('local', 'keep', 'b')), [c('b', 'a'), c('a')], known('a'))
    expect(brief(kept)).toEqual(['commit main b', 'branch keep'])
  })

  it('the order: checkout, the current branch, other branches, remote branches, tags, what is gone, stash', () => {
    const before: RefList = { ...refs('main', ref('local', 'main', 'a'), ref('local', 'old', 'a'), ref('remote', 'origin/main', 'a')), stashes: [] }
    const after: RefList = {
      ...refs('pay', ref('local', 'main', 'a'), ref('local', 'pay', 'b'), ref('remote', 'origin/main', 'r'), ref('tag', 'v1', 'b')),
      stashes: [{ hash: 's', base: 'a', ref: 'stash@{0}', time: 1, message: 'wip', raw: 'On main: wip' }]
    }
    const got = replayEvents(before, after, [c('r', 'a'), c('b', 'a'), c('a')], known('a'))
    expect(brief(got)).toEqual(['switch pay', 'branch pay', 'commit pay b', 'commit origin/main r', 'tag v1', 'delete old', 'stash'])
  })
})

describe('enqueue — repositories one after another', () => {
  const e = (hash: string): ReplayEvent => ({ kind: 'commit', ref: 'main', refKind: 'local', hash })

  it('a new repository is a new group; more of the last one joins it; nothing adds nothing', () => {
    const one = enqueue([], '/r/shop', [e('a')])
    expect(one).toEqual([{ root: '/r/shop', events: [e('a')] }])
    const two = enqueue(one, '/r/shop', [e('b')])
    expect(two).toEqual([{ root: '/r/shop', events: [e('a'), e('b')] }])
    const three = enqueue(two, '/r/api', [e('c')])
    expect(three.map((g) => [g.root, g.events.length])).toEqual([['/r/shop', 2], ['/r/api', 1]])
    // shop again, after api: it is told again at the end, in the order things happened
    expect(enqueue(three, '/r/shop', [e('d')]).map((g) => g.root)).toEqual(['/r/shop', '/r/api', '/r/shop'])
    expect(enqueue(three, '/r/api', [])).toBe(three)
    // the earlier lists are not touched
    expect(one[0].events).toEqual([e('a')])
  })

  it('when the window opens, the repositories are told in the order of their tabs — one group each', () => {
    const e = (subject: string): ReplayEvent => ({ kind: 'commit', ref: 'main', refKind: 'local', hash: subject, subject })
    const came = [
      { root: '/r/api', events: [e('a')] },
      { root: '/r/shop', events: [e('b')] },
      { root: '/r/api', events: [e('c')] },
      { root: '/r/gone', events: [e('d')] }
    ]
    const told = inTabOrder(came, ['/r/shop', '/r/api'])
    // a tab closed meanwhile comes last
    expect(told.map((g) => [g.root, g.events.map((x) => x.subject).join('')])).toEqual([['/r/shop', 'b'], ['/r/api', 'ac'], ['/r/gone', 'd']])
  })
})
