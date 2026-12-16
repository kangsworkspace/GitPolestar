// M4a: conflicts — the 3-way model (pure) and every stop on real temp repositories:
// merge · rebase (n/m, skip) · cherry-pick · revert · stash pop · one made in a terminal ·
// delete/modify · binary, resolving (save → git add · whole file · delete), continue / skip / abort,
// and Undo around them.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { commandFor, type WriteAction } from '../src/shared/commands'
import {
  buildResult,
  checkoutFlag,
  cleanMessage,
  conflictKind,
  conflictTitle,
  emptyPicks,
  parseMerged,
  quickPick,
  remaining,
  resultRows,
  swapOrder,
  toggleLine,
  toggleSide,
  withMarkers,
  type ConflictState
} from '../src/shared/conflict'
import { formatCommand } from '../src/shared/gitParse'
import { Hub } from '../src/main/git/hub'
import type { RepoState } from '../src/shared/types'
import { cleanup, git, repo, sleep, tmp } from './helpers/repo'

afterAll(cleanup)

const M = (c: string) => c.repeat(31)
const pv = (a: WriteAction) => formatCommand(commandFor(a).args)

// ---------- pure ----------

describe('3-way model (git merge-file --diff3 output)', () => {
  const out = [
    'a',
    `${M('<')} tail-mine`,
    'B-mine',
    `${M('|')} tail-base`,
    'b',
    M('='),
    'B-inc',
    'B-inc2',
    `${M('>')} tail-incoming`,
    'c',
    '<<<<<<< not a marker (short)',
    `${M('<')} tail-mine`,
    'E-mine',
    `${M('|')} tail-base`,
    M('='),
    `${M('>')} tail-incoming`,
    ''
  ].join('\n')
  const w = parseMerged(out)

  it('splits same text and conflicts; short markers in the file stay text', () => {
    expect(w.finalNewline).toBe(true)
    expect(w.chunks.map((c) => c.k)).toEqual(['same', 'conflict', 'same', 'conflict'])
    expect(w.chunks[1]).toEqual({ k: 'conflict', mine: ['B-mine'], base: ['b'], inc: ['B-inc', 'B-inc2'] })
    expect(w.chunks[2]).toEqual({ k: 'same', lines: ['c', '<<<<<<< not a marker (short)'] })
    expect(w.chunks[3]).toEqual({ k: 'conflict', mine: ['E-mine'], base: [], inc: [] })
  })

  it('hunk picks · both (order) · lines · nothing; undecided conflicts are gaps', () => {
    let p = emptyPicks(w)
    expect(remaining(p)).toBe(2)
    expect(resultRows(w, p).filter((r) => 'gap' in r)).toHaveLength(2)
    // incoming box first, then mine box → incoming first
    p[0] = toggleSide(toggleSide(p[0], 'i'), 'm')
    expect(buildResult(w, [p[0], quickPick(p[1], 'none')])).toBe('a\nB-inc\nB-inc2\nB-mine\nc\n<<<<<<< not a marker (short)\n')
    p[0] = swapOrder(p[0])
    expect(buildResult(w, [p[0], quickPick(p[1], 'mine')])).toBe('a\nB-mine\nB-inc\nB-inc2\nc\n<<<<<<< not a marker (short)\nE-mine\n')
    // one line of incoming only
    p = emptyPicks(w)
    p[0] = toggleLine(p[0], 'i', 1)
    p[1] = quickPick(p[1], 'none')
    expect(remaining(p)).toBe(0)
    expect(buildResult(w, p)).toBe('a\nB-inc2\nc\n<<<<<<< not a marker (short)\n')
    // a hunk box with some lines on turns them all on; again turns them off
    p[0] = toggleSide(p[0], 'i')
    expect(p[0].i).toEqual([true, true])
    p[0] = toggleSide(p[0], 'i')
    expect(p[0].i).toEqual([false, false])
  })

  it('markers for 「편집기에서」 and a file without a final newline', () => {
    const v = parseMerged(`x\n${M('<')} m\n1\n${M('|')} b\n0\n${M('=')}\n2\n${M('>')} i`)
    expect(v.finalNewline).toBe(false)
    expect(withMarkers(v)).toBe('x\n<<<<<<< mine\n1\n=======\n2\n>>>>>>> incoming')
    expect(buildResult(v, [quickPick(emptyPicks(v)[0], 'incoming')])).toBe('x\n2')
  })

  it('words: rebase swaps which side 「지움」 belongs to; whole-file flag follows the stages', () => {
    expect(conflictKind('UD', 'merge')).toBe('들어오는 쪽에서 지움')
    expect(conflictKind('UD', 'rebase')).toBe('내 쪽에서 지움')
    const reb = { mine: { name: 'feat', stage: 3 as const }, incoming: { name: 'main', stage: 2 as const } }
    expect(checkoutFlag('mine', reb)).toBe('--theirs')
    expect(checkoutFlag('incoming', reb)).toBe('--ours')
    expect(cleanMessage("Merge branch 'x'\n\n# Conflicts:\n#\tf.txt\n")).toBe("Merge branch 'x'")
  })

  it('commands (previews = what runs)', () => {
    expect(pv({ kind: 'merge', name: 'feature/refund', into: 'main' })).toBe('git merge --no-edit feature/refund')
    expect(pv({ kind: 'rebase', onto: 'main', branch: 'feat' })).toBe('git rebase main')
    expect(pv({ kind: 'seq', op: 'rebase', step: 'skip' })).toBe('git rebase --skip')
    expect(pv({ kind: 'seq', op: 'merge', step: 'abort' })).toBe('git merge --abort')
    expect(commandFor({ kind: 'seq', op: 'merge', step: 'abort' }).severe).toBe(true)
    expect(commandFor({ kind: 'seq', op: 'merge', step: 'continue' }).editor).toBe(true)
    expect(pv({ kind: 'checkout-side', path: 'a b.ts', flag: '--theirs', who: '들어오는 쪽' })).toBe("git checkout --theirs -- 'a b.ts'")
    expect(pv({ kind: 'resolve-save', path: 'f.txt', content: 'x' })).toBe('git add -- f.txt')
    expect(pv({ kind: 'resolve-delete', path: 'f.txt' })).toBe('git rm -q -- f.txt')
    expect(pv({ kind: 'reset-merge' })).toBe('git reset --merge')
    expect(() => commandFor({ kind: 'merge', name: '--force' })).toThrow()
  })
})

// ---------- temp repositories ----------

function hub() {
  const states: RepoState[] = []
  const changed: string[] = []
  const h = new Hub({ changed: (_r, why) => changed.push(why), state: (_r, s) => states.push(s) }, async () => undefined, { watch: { debounceMs: 50, settleMs: 100 } })
  return { h, states, changed, last: () => states[states.length - 1] }
}

const BASE = 'a\nb\nc\nd\ne\n'
/** main and feat both change line 2 (and feat line 5): one text conflict in f.txt. */
function forked(): string {
  const d = repo()
  writeFileSync(join(d, 'f.txt'), BASE)
  git(d, 'add', '.')
  git(d, 'commit', '-qm', 'base')
  git(d, 'switch', '-qc', 'feat')
  writeFileSync(join(d, 'f.txt'), 'a\nB-feat\nc\nd\nE-feat\n')
  git(d, 'commit', '-qam', 'feat: 1')
  git(d, 'switch', '-q', 'main')
  writeFileSync(join(d, 'f.txt'), 'a\nB-main\nc\nd\ne\nf\n')
  git(d, 'commit', '-qam', 'main: 1')
  return d
}
const head = (d: string) => git(d, 'rev-parse', 'HEAD').trim()
const unmerged = (d: string) => git(d, 'ls-files', '-u').trim()

describe('merge: stop → 3-way → save → continue → Undo', () => {
  it('runs end to end like the app', async () => {
    const d = forked()
    const { h, last } = hub()
    const before = head(d)
    const r = await h.write(d, { kind: 'merge', name: 'feat', into: 'main' })
    expect(r.ok).toBe(false)
    expect(r.failure?.kind).toBe('conflict')

    const c = (await h.conflict(d)) as ConflictState
    expect(c).toMatchObject({ op: 'merge', mine: { name: 'main', stage: 2 }, incoming: { name: 'feat', stage: 3 }, canContinue: true, canSkip: false })
    expect(conflictTitle(c)).toBe('merge 충돌 · feat → main')
    expect(c.message).toBe("Merge branch 'feat'")
    // While stopped, Undo is off and says 「그만두기」.
    expect(last().undo?.off).toContain('그만두기')

    const doc = await h.mergeDoc(d, 'f.txt')
    expect(doc.ok).toBe(true)
    if (!doc.ok) return
    expect(doc.value).toMatchObject({ kind: 'text', xy: 'UU', count: 2 })
    const w = doc.value.merged!
    let picks = emptyPicks(w)
    picks = [quickPick(picks[0], 'both'), quickPick(picks[1], 'incoming')]
    const text = buildResult(w, picks)
    expect(text).toBe('a\nB-main\nB-feat\nc\nd\nE-feat\n')

    expect((await h.write(d, { kind: 'resolve-save', path: 'f.txt', content: text })).ok).toBe(true)
    expect(unmerged(d)).toBe('')
    expect(readFileSync(join(d, 'f.txt'), 'utf8')).toBe(text)
    // Still merging (MERGE_HEAD) until continue.
    expect((await h.conflict(d))?.op).toBe('merge')

    const cont = await h.write(d, { kind: 'seq', op: 'merge', step: 'continue', message: 'Merge feat: 둘 다 씀\n\n본문' })
    expect(cont.ok).toBe(true)
    expect(await h.conflict(d)).toBeNull()
    expect(git(d, 'log', '-1', '--format=%P').trim().split(' ')).toHaveLength(2)
    expect(git(d, 'log', '-1', '--format=%B').trim()).toBe('Merge feat: 둘 다 씀\n\n본문')

    // Undo = back to before the merge (reset --keep).
    const u = last().undo!
    expect(u.off).toBeUndefined()
    expect(u.steps?.[0]).toBe(`git reset --keep ${before}`)
    expect((await h.undo(d)).ok).toBe(true)
    expect(head(d)).toBe(before)
    await h.closeAll()
  })

  it('abort goes back; a merge without conflicts is undone with reset --keep', async () => {
    const d = forked()
    const { h, last } = hub()
    const before = head(d)
    await h.write(d, { kind: 'merge', name: 'feat' })
    expect((await h.write(d, { kind: 'seq', op: 'merge', step: 'abort' })).ok).toBe(true)
    expect(await h.conflict(d)).toBeNull()
    expect(head(d)).toBe(before)
    expect(last().undo?.off).toContain('그만둠')

    git(d, 'switch', '-qc', 'side', 'HEAD~1')
    writeFileSync(join(d, 'g.txt'), 'g\n')
    git(d, 'add', '.')
    git(d, 'commit', '-qm', 'side')
    git(d, 'switch', '-q', 'main')
    expect((await h.write(d, { kind: 'merge', name: 'side' })).ok).toBe(true)
    expect(last().undo?.steps?.[0]).toBe(`git reset --keep ${before}`)
    await h.closeAll()
  })
})

describe('rebase: n/m, sides flipped, whole file, skip', () => {
  it('stops per commit and finishes', async () => {
    const d = forked()
    // a second conflicting commit on feat
    git(d, 'switch', '-q', 'feat')
    writeFileSync(join(d, 'f.txt'), 'a\nB-feat2\nc\nd\nE-feat\n')
    git(d, 'commit', '-qam', 'feat: 2')
    const { h } = hub()
    const r = await h.write(d, { kind: 'rebase', onto: 'main', branch: 'feat' })
    expect(r.failure?.kind).toBe('conflict')
    const c = (await h.conflict(d)) as ConflictState
    expect(c).toMatchObject({ op: 'rebase', branch: 'feat', mine: { name: 'feat', stage: 3 }, incoming: { name: 'main', stage: 2 }, step: { n: 1, m: 2, subject: 'feat: 1' }, canSkip: true })
    expect(conflictTitle(c)).toBe('rebase 충돌 · feat → main')

    // 「파일 통째로 내 것」 = my commit = --theirs while rebasing
    const flag = checkoutFlag('mine', c)
    expect(flag).toBe('--theirs')
    expect((await h.write(d, { kind: 'checkout-side', path: 'f.txt', flag, who: '내 것' })).ok).toBe(true)
    expect((await h.write(d, { kind: 'stage', paths: ['f.txt'] })).ok).toBe(true)
    expect(readFileSync(join(d, 'f.txt'), 'utf8')).toBe('a\nB-feat\nc\nd\nE-feat\n')
    // …then edited by hand in the result pane (so feat: 2 conflicts again)
    expect((await h.write(d, { kind: 'resolve-save', path: 'f.txt', content: 'a\nB-hand\nc\nd\nE-feat\nf\n' })).ok).toBe(true)

    const cont = await h.write(d, { kind: 'seq', op: 'rebase', step: 'continue', message: 'feat: 1 (고쳐 씀)' })
    // the next commit conflicts again
    expect(cont.ok).toBe(false)
    const c2 = (await h.conflict(d)) as ConflictState
    expect(c2.step).toMatchObject({ n: 2, m: 2, subject: 'feat: 2' })
    expect(c2.key).not.toBe(c.key)

    expect((await h.write(d, { kind: 'seq', op: 'rebase', step: 'skip' })).ok).toBe(true)
    expect(await h.conflict(d)).toBeNull()
    expect(git(d, 'symbolic-ref', '--short', 'HEAD').trim()).toBe('feat')
    expect(git(d, 'log', '--format=%s', '-3').trim().split('\n')).toEqual(['feat: 1 (고쳐 씀)', 'main: 1', 'base'])
    await h.closeAll()
  })
})

describe('cherry-pick · revert · stash pop', () => {
  it('cherry-pick stops, can be aborted', async () => {
    const d = forked()
    const { h } = hub()
    const feat = git(d, 'rev-parse', 'feat').trim()
    const before = head(d)
    expect((await h.write(d, { kind: 'cherry-pick', hash: feat, merge: false })).failure?.kind).toBe('conflict')
    const c = (await h.conflict(d)) as ConflictState
    expect(c.op).toBe('cherry-pick')
    expect(c.incoming.name).toBe(`${feat.slice(0, 7)} feat: 1`)
    expect(c.canSkip).toBe(true)
    expect((await h.write(d, { kind: 'seq', op: 'cherry-pick', step: 'abort' })).ok).toBe(true)
    expect(head(d)).toBe(before)
    expect(await h.conflict(d)).toBeNull()
    await h.closeAll()
  })

  it('revert stops, continue with the prepared message', async () => {
    const d = repo()
    writeFileSync(join(d, 'f.txt'), BASE)
    git(d, 'add', '.')
    git(d, 'commit', '-qm', 'base')
    writeFileSync(join(d, 'f.txt'), 'a\nB1\nc\nd\ne\n')
    git(d, 'commit', '-qam', 'one')
    const one = head(d)
    writeFileSync(join(d, 'f.txt'), 'a\nB2\nc\nd\ne\n')
    git(d, 'commit', '-qam', 'two')
    const { h } = hub()
    expect((await h.write(d, { kind: 'revert', hash: one, merge: false })).failure?.kind).toBe('conflict')
    const c = (await h.conflict(d)) as ConflictState
    expect(c.op).toBe('revert')
    expect(c.message).toContain('Revert "one"')
    const doc = await h.mergeDoc(d, 'f.txt')
    if (!doc.ok) throw new Error(doc.error)
    const w = doc.value.merged!
    await h.write(d, { kind: 'resolve-save', path: 'f.txt', content: buildResult(w, emptyPicks(w).map((p) => quickPick(p, 'incoming'))) })
    expect((await h.write(d, { kind: 'seq', op: 'revert', step: 'continue', message: c.message })).ok).toBe(true)
    expect(git(d, 'log', '-1', '--format=%s').trim()).toBe('Revert "one"')
    await h.closeAll()
  })

  it('stash pop: op 「stash」, reset --merge keeps the stash', async () => {
    const d = forked()
    writeFileSync(join(d, 'f.txt'), 'a\nB-stash\nc\nd\ne\nf\n')
    git(d, 'stash', 'push', '-q', '-m', '실험')
    git(d, 'merge', '-q', '--no-edit', '-X', 'theirs', 'feat')
    const { h } = hub()
    expect((await h.write(d, { kind: 'stash-pop' })).failure?.kind).toBe('conflict')
    const c = (await h.conflict(d)) as ConflictState
    expect(c).toMatchObject({ op: 'stash', stashRef: 'stash@{0}', canContinue: false })
    expect((await h.write(d, { kind: 'reset-merge' })).ok).toBe(true)
    expect(await h.conflict(d)).toBeNull()
    expect(git(d, 'stash', 'list').trim()).toContain('실험')
    await h.closeAll()
  })
})

describe('terminal · delete/modify · binary', () => {
  it('a merge made in a terminal is found, and the watcher reloads', async () => {
    const d = forked()
    const { h, changed } = hub()
    await h.open(d)
    try {
      execFileSync('git', ['merge', '--no-edit', 'feat'], { cwd: d, stdio: 'ignore' })
    } catch {
      /* exits 1 on conflict */
    }
    for (let i = 0; i < 100 && !changed.includes('external'); i++) await sleep(50)
    expect(changed).toContain('external')
    expect((await h.conflict(d))?.op).toBe('merge')
    expect(unmerged(d)).not.toBe('')
    await h.closeAll()
  })

  it('modified here, deleted there: one-sided; resolve by deleting or keeping', async () => {
    const d = repo()
    writeFileSync(join(d, 'doc.md'), 'x\n')
    writeFileSync(join(d, 'keep.md'), 'k\n')
    git(d, 'add', '.')
    git(d, 'commit', '-qm', 'docs')
    git(d, 'switch', '-qc', 'feat')
    git(d, 'rm', '-q', 'doc.md', 'keep.md')
    git(d, 'commit', '-qm', 'rm docs')
    git(d, 'switch', '-q', 'main')
    writeFileSync(join(d, 'doc.md'), 'x\ny\n')
    writeFileSync(join(d, 'keep.md'), 'k\nk2\n')
    git(d, 'commit', '-qam', 'edit docs')
    const { h } = hub()
    expect((await h.write(d, { kind: 'merge', name: 'feat' })).failure?.kind).toBe('conflict')
    const doc = await h.mergeDoc(d, 'doc.md')
    if (!doc.ok) throw new Error(doc.error)
    expect(doc.value).toMatchObject({ kind: 'one-sided', xy: 'UD', incoming: null })
    expect(doc.value.mine?.head).toBe('x\ny\n')
    expect((await h.write(d, { kind: 'resolve-delete', path: 'doc.md' })).ok).toBe(true)
    expect(existsSync(join(d, 'doc.md'))).toBe(false)
    expect((await h.write(d, { kind: 'stage', paths: ['keep.md'] })).ok).toBe(true)
    expect(unmerged(d)).toBe('')
    expect((await h.write(d, { kind: 'seq', op: 'merge', step: 'continue' })).ok).toBe(true)
    expect(git(d, 'ls-files').trim().split('\n').sort()).toEqual(['README.md', 'keep.md'])
    await h.closeAll()
  })

  it('binary: whole file only', async () => {
    const d = repo()
    const png = (n: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, n, 1, 2, 3])
    writeFileSync(join(d, 'b.png'), png(0))
    git(d, 'add', '.')
    git(d, 'commit', '-qm', 'img')
    git(d, 'switch', '-qc', 'feat')
    writeFileSync(join(d, 'b.png'), png(2))
    git(d, 'commit', '-qam', 'img2')
    git(d, 'switch', '-q', 'main')
    writeFileSync(join(d, 'b.png'), png(1))
    git(d, 'commit', '-qam', 'img1')
    const { h } = hub()
    await h.write(d, { kind: 'merge', name: 'feat' })
    const doc = await h.mergeDoc(d, 'b.png')
    if (!doc.ok) throw new Error(doc.error)
    expect(doc.value).toMatchObject({ kind: 'binary', mine: { size: 10, binary: true }, incoming: { size: 10, binary: true } })
    await h.write(d, { kind: 'checkout-side', path: 'b.png', flag: '--theirs', who: '들어오는 쪽' })
    await h.write(d, { kind: 'stage', paths: ['b.png'] })
    expect(readFileSync(join(d, 'b.png'))[6]).toBe(2)
    expect(unmerged(d)).toBe('')
    await h.closeAll()
  })

  it('save refuses paths outside the repository', async () => {
    const d = forked()
    const { h } = hub()
    await h.write(d, { kind: 'merge', name: 'feat' })
    const outside = tmp()
    const r = await h.write(d, { kind: 'resolve-save', path: `../${outside.split('/').pop()}/x`, content: 'no' })
    expect(r.ok).toBe(false)
    await h.closeAll()
  })
})
