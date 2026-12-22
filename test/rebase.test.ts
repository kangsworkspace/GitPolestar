// interactive rebase (M4b): the todo model (pure), the plan read, and the real thing in temp repos —
// order · squash · fixup · reword · drop, a conflict in the middle → continue, Undo.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { commandFor, type WriteAction } from '../src/shared/commands'
import { formatCommand } from '../src/shared/gitParse'
import { buildTodo, isUnchanged, moveItem, resultCommits, summary, todoProblem, type TodoItem } from '../src/shared/rebase'
import { Hub } from '../src/main/git/hub'
import { readRebasePlan } from '../src/main/git/rebase'
import { readConflictState } from '../src/main/git/conflict'
import { cleanup, commit, git, repo, tmp } from './helpers/repo'

afterAll(cleanup)

const it5: TodoItem[] = [
  { op: 'pick', hash: 'a1c3e09', subject: 'feat: 환불 API' },
  { op: 'squash', hash: '4be27d1', subject: 'feat: 사유 저장' },
  { op: 'fixup', hash: '9d0f5aa', subject: 'fixup: 오타' },
  { op: 'reword', hash: 'c2d6c34', subject: 'refactor: 계산', message: 'refactor: calcRefund 로 분리' },
  { op: 'drop', hash: '77e1b20', subject: 'wip: 로그' }
]

describe('todo model', () => {
  it('builds the todo git runs — reword = pick + exec amend after its group', () => {
    expect(buildTodo(it5)).toBe(
      [
        'pick a1c3e09 feat: 환불 API',
        'squash 4be27d1 feat: 사유 저장',
        'fixup 9d0f5aa fixup: 오타',
        'pick c2d6c34 refactor: 계산',
        // a drop line is a no-op, so the amend may sit after it (it stays with its group)
        'drop 77e1b20 wip: 로그',
        'exec git commit --amend --only -q -F <메시지 파일 1>'
      ].join('\n') + '\n'
    )
    // A reworded commit with squashes under it: the amend comes after the whole group.
    const g: TodoItem[] = [
      { op: 'reword', hash: 'aaaaaaa', subject: 'a', message: 'A!' },
      { op: 'fixup', hash: 'bbbbbbb', subject: 'b' },
      { op: 'pick', hash: 'ccccccc', subject: 'c\nwith newline' }
    ]
    expect(buildTodo(g, (n) => `/t/m${n}`).split('\n')).toEqual([
      'pick aaaaaaa a',
      'fixup bbbbbbb b',
      'exec git commit --amend --only -q -F /t/m1',
      'pick ccccccc c with newline',
      ''
    ])
  })

  it('refuses what git would trip on', () => {
    expect(todoProblem(it5)).toBeNull()
    expect(todoProblem([{ ...it5[1] }, it5[0]])).toMatch(/합칠 위 커밋 없음/)
    expect(todoProblem([{ ...it5[4] }, { ...it5[1], op: 'fixup' }, it5[0]])).toMatch(/합칠 위 커밋 없음/) // drop doesn't count
    expect(todoProblem(it5.map((i) => ({ ...i, op: 'drop' as const })))).toMatch(/되감기/)
    expect(todoProblem([{ ...it5[3], message: '  ' }])).toMatch(/비어 있음/)
    expect(todoProblem([it5[0], it5[0]])).toMatch(/두 번/)
    expect(todoProblem([{ ...it5[0], hash: '--exec' }])).toMatch(/해시/)
  })

  it('previews the result, moves, and says what changes', () => {
    expect(resultCommits(it5)).toEqual([
      { subject: 'feat: 환불 API', hash: 'a1c3e09', reworded: false, folded: [{ subject: 'feat: 사유 저장', op: 'squash' }, { subject: 'fixup: 오타', op: 'fixup' }] },
      { subject: 'refactor: calcRefund 로 분리', hash: 'c2d6c34', reworded: true, folded: [] }
    ])
    expect(moveItem([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4])
    expect(moveItem([1, 2, 3, 4], 3, 0)).toEqual([4, 1, 2, 3])
    expect(summary(it5)).toBe('2개 합침 · 메시지 1개 바꿈 · 1개 뺌')
    expect(summary([it5[3], { ...it5[0] }].map((i) => ({ ...i, op: 'pick' as const })), [it5[0].hash, it5[3].hash])).toBe('순서 바꿈')
    expect(isUnchanged(it5.map((i) => ({ ...i, op: 'pick' as const })), it5.map((i) => i.hash))).toBe(true)
  })

  it('the command: rebase -i with the app todo, no editor, confirm first', () => {
    const a: WriteAction = { kind: 'rebase-i', base: '3f1a2b0', branch: 'feature/refund', items: it5, pushed: 2, what: 'main(3f1a2b0)' }
    const spec = commandFor(a)
    expect(formatCommand(spec.args)).toBe('git rebase -i --no-autosquash 3f1a2b0')
    expect(spec.sequence).toBe(true)
    expect(spec.editor).toBe(true)
    expect(spec.danger).toContain('커밋 5개를 main(3f1a2b0) 위에')
    expect(spec.danger).toContain('강제 올리기')
    expect(formatCommand(commandFor({ ...a, base: null }).args)).toBe('git rebase -i --no-autosquash --root')
    expect(() => commandFor({ ...a, items: [] })).toThrow()
  })
})

// shop-web: main = init, then c1..c5 each touching its own file (c5 also touches c4's file).
function shop(): { d: string; h: Record<string, string> } {
  const d = repo()
  const h: Record<string, string> = {}
  const add = (name: string, file: string, text: string) => {
    writeFileSync(join(d, file), text)
    git(d, 'add', '--', file)
    git(d, 'commit', '-q', '-m', name)
    h[name] = git(d, 'rev-parse', 'HEAD').trim()
  }
  add('feat: 환불 API', 'refund.ts', 'export const refund = 1\n')
  add('feat: 사유 저장', 'reason.ts', 'export const reason = 1\n')
  add('fixup: 오타', 'refund.ts', 'export const refund = 2\n')
  add('refactor: 계산', 'calc.ts', 'export const calc = 1\n')
  add('wip: 로그', 'log.ts', 'console.log(1)\n')
  return { d, h }
}

const subjects = (d: string) => git(d, 'log', '--format=%s', 'main').trim().split('\n')
const hub = () => new Hub({ changed: () => undefined, state: () => undefined })
const items = (h: Record<string, string>, ops: [string, TodoItem['op'], string?][]): TodoItem[] =>
  ops.map(([s, op, message]) => ({ op, hash: h[s], subject: s, message }))

describe('plan', () => {
  it('lists the commits from here to HEAD, oldest first, and which are pushed', async () => {
    const { d, h } = shop()
    const bare = tmp('tail-bare-')
    git(bare, 'init', '-q', '--bare', '-b', 'main')
    git(d, 'remote', 'add', 'origin', bare)
    git(d, 'push', '-q', 'origin', `${h['feat: 사유 저장']}:refs/heads/main`)
    git(d, 'fetch', '-q', 'origin')
    const r = await readRebasePlan(d, h['feat: 환불 API'])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const p = r.value
    expect(p.commits.map((c) => c.subject)).toEqual(['feat: 환불 API', 'feat: 사유 저장', 'fixup: 오타', 'refactor: 계산', 'wip: 로그'])
    expect(p.commits.map((c) => c.pushed)).toEqual([true, true, false, false, false])
    expect(p.base).toBe(git(d, 'rev-parse', 'main~5').trim())
    expect(p.branch).toBe('main')
    expect(p.dirty).toBe(0)
    expect(p.problem).toBeUndefined()
    // From the root commit: base null (--root).
    const root = await readRebasePlan(d, git(d, 'rev-list', '--max-parents=0', 'HEAD').trim())
    expect(root.ok && root.value.base).toBeNull()
    expect(root.ok && root.value.commits.length).toBe(6)
  })

  it('refuses a range with a merge commit, and a commit that is not an ancestor', async () => {
    const { d, h } = shop()
    git(d, 'switch', '-q', '-c', 'side', h['feat: 사유 저장'])
    writeFileSync(join(d, 'side.ts'), 'x\n')
    git(d, 'add', 'side.ts')
    git(d, 'commit', '-q', '-m', 'side')
    const side = git(d, 'rev-parse', 'HEAD').trim()
    git(d, 'switch', '-q', 'main')
    git(d, 'merge', '-q', '--no-edit', 'side')
    const r = await readRebasePlan(d, h['feat: 환불 API'])
    expect(r.ok && r.value.problem).toMatch(/병합 커밋 1개/)
    git(d, 'switch', '-q', '--detach', h['feat: 환불 API'])
    const n = await readRebasePlan(d, side)
    expect(n.ok).toBe(false)
  })
})

describe('rebase -i in a temp repository', () => {
  it('order · squash · fixup · reword · drop — in one go, no editor, then Undo', async () => {
    const { d, h } = shop()
    const before = git(d, 'rev-parse', 'HEAD').trim()
    const h1 = hub()
    const todo = items(h, [
      ['refactor: 계산', 'reword', 'refactor: calcRefund 로 분리\n\n금액 계산을 한 곳에'],
      ['feat: 환불 API', 'pick'],
      ['feat: 사유 저장', 'squash'],
      ['fixup: 오타', 'fixup'],
      ['wip: 로그', 'drop']
    ])
    const base = git(d, 'rev-parse', 'main~5').trim()
    const r = await h1.write(d, { kind: 'rebase-i', base, branch: 'main', items: todo })
    expect(r.ok, r.stderr).toBe(true)
    expect(subjects(d)).toEqual(['feat: 환불 API', 'refactor: calcRefund 로 분리', 'init'])
    // reword: the whole message the user typed
    expect(git(d, 'log', '-1', '--format=%B', 'HEAD~1').trim()).toBe('refactor: calcRefund 로 분리\n\n금액 계산을 한 곳에')
    // squash joined both messages (git's comments gone); fixup's message dropped, its change kept
    const top = git(d, 'log', '-1', '--format=%B', 'HEAD').trim()
    expect(top).toContain('feat: 환불 API')
    expect(top).toContain('feat: 사유 저장')
    expect(top).not.toContain('fixup: 오타')
    expect(top).not.toContain('#')
    expect(readFileSync(join(d, 'refund.ts'), 'utf8')).toBe('export const refund = 2\n')
    expect(git(d, 'ls-files', 'log.ts').trim()).toBe('') // dropped
    expect(await readConflictState(d)).toBeNull()
    // Undo: back to where it started (reset --keep), one level.
    const u = h1.undoState(d)
    expect(u && 'entry' in u && u.entry.label).toBe('커밋 정리')
    expect((await h1.undo(d)).ok).toBe(true)
    expect(git(d, 'rev-parse', 'HEAD').trim()).toBe(before)
    await h1.closeAll()
  })

  it('「건너뛰기」 on a reworded commit: the one before keeps its name; the step count is of commits', async () => {
    const { d, h } = shop()
    const h1 = hub()
    const todo = items(h, [
      ['feat: 사유 저장', 'pick'],
      ['fixup: 오타', 'reword', 'fix: 오타'],
      ['refactor: 계산', 'reword', 'refactor: 나눔']
    ])
    const r = await h1.write(d, { kind: 'rebase-i', base: git(d, 'rev-parse', 'main~5').trim(), branch: 'main', items: todo })
    expect(r.failure?.kind).toBe('conflict')
    expect((await h1.conflict(d))?.step).toMatchObject({ n: 2, m: 3 })
    expect((await h1.write(d, { kind: 'seq', op: 'rebase', step: 'skip' })).ok).toBe(true)
    expect(subjects(d)).toEqual(['refactor: 나눔', 'feat: 사유 저장', 'init'])
    await h1.closeAll()
  })

  it('a commit that came while the list was open is not dropped: refused', async () => {
    const { d, h } = shop()
    const h1 = hub()
    const a = { kind: 'rebase-i' as const, base: git(d, 'rev-parse', 'main~1').trim(), branch: 'main', head: h['wip: 로그'], items: items(h, [['wip: 로그', 'reword', 'x']]) }
    commit(d, 'late.ts', 'from a terminal')
    const now = git(d, 'rev-parse', 'HEAD').trim()
    expect((await h1.write(d, a)).failure?.kind).toBe('moved')
    git(d, 'switch', '-q', '-c', 'else', h['wip: 로그'])
    expect((await h1.write(d, a)).failure?.kind).toBe('moved')
    expect(git(d, 'rev-parse', 'main').trim()).toBe(now)
    // Listed on no branch, one is out now at the same commit: it would be rewritten.
    expect((await h1.write(d, { ...a, branch: undefined })).failure?.kind).toBe('moved')
    await h1.closeAll()
  })

  it('a conflict in the middle → resolve → continue → the reword after it still applies → Undo', async () => {
    const { d, h } = shop()
    const before = git(d, 'rev-parse', 'HEAD').trim()
    const h1 = hub()
    // fixup: 오타 moved above 환불 API: both change refund.ts → conflict on the first line.
    const todo = items(h, [
      ['fixup: 오타', 'pick'],
      ['feat: 환불 API', 'pick'],
      ['feat: 사유 저장', 'reword', 'feat: 환불 사유를 저장'],
      ['refactor: 계산', 'pick'],
      ['wip: 로그', 'pick']
    ])
    const base = git(d, 'rev-parse', 'main~5').trim()
    const r = await h1.write(d, { kind: 'rebase-i', base, branch: 'main', items: todo })
    expect(r.ok).toBe(false)
    expect(r.failure?.kind).toBe('conflict')
    const c = await h1.conflict(d)
    expect(c?.op).toBe('rebase')
    expect(c?.mine.name).toBe('main')
    expect(c?.step?.n).toBeGreaterThanOrEqual(1)
    // Undo while stopped = 「그만두기」
    const u = h1.undoState(d)
    expect(u && 'off' in u && u.off).toMatch(/중단만 가능/)
    // 1st stop: 「fixup: 오타」 on init (refund.ts isn't there yet) → keep its version (= 2).
    // 2nd stop: 「feat: 환불 API」 adds refund.ts again → a third text (3), so the commit isn't empty.
    const answers = ['export const refund = 2\n', 'export const refund = 3\n']
    let stops = 0
    while ((await readConflictState(d)) && stops < 5) {
      expect(git(d, 'ls-files', '-u').length).toBeGreaterThan(0)
      expect((await h1.write(d, { kind: 'resolve-save', path: 'refund.ts', content: answers[Math.min(stops, 1)] })).ok).toBe(true)
      stops++
      const cont = await h1.write(d, { kind: 'seq', op: 'rebase', step: 'continue' })
      if (!cont.ok) expect(cont.failure?.kind).toBe('conflict')
    }
    expect(stops).toBe(2)
    expect(await readConflictState(d)).toBeNull()
    expect(subjects(d)).toEqual(['wip: 로그', 'refactor: 계산', 'feat: 환불 사유를 저장', 'feat: 환불 API', 'fixup: 오타', 'init'])
    expect(readFileSync(join(d, 'refund.ts'), 'utf8')).toBe('export const refund = 3\n')
    // Finished: Undo goes back to before the whole rebase.
    const u2 = h1.undoState(d)
    expect(u2 && 'entry' in u2).toBe(true)
    expect((await h1.undo(d)).ok).toBe(true)
    expect(git(d, 'rev-parse', 'HEAD').trim()).toBe(before)
    await h1.closeAll()
  })

  it('stopped mid-way and 「그만두기」 → as before; the app todo files are gone', async () => {
    const { d, h } = shop()
    const before = git(d, 'rev-parse', 'HEAD').trim()
    const h1 = hub()
    const base = git(d, 'rev-parse', 'main~5').trim()
    const todo = items(h, [
      ['fixup: 오타', 'pick'],
      ['feat: 환불 API', 'pick'],
      ['feat: 사유 저장', 'pick'],
      ['refactor: 계산', 'pick'],
      ['wip: 로그', 'pick']
    ])
    expect((await h1.write(d, { kind: 'rebase-i', base, branch: 'main', items: todo })).ok).toBe(false)
    expect((await h1.write(d, { kind: 'seq', op: 'rebase', step: 'abort' })).ok).toBe(true)
    expect(git(d, 'rev-parse', 'HEAD').trim()).toBe(before)
    expect(git(d, 'symbolic-ref', '--short', 'HEAD').trim()).toBe('main')
    await h1.closeAll()
  })

  it('uncommitted changes: git refuses to start, nothing moves', async () => {
    const { d, h } = shop()
    const before = git(d, 'rev-parse', 'HEAD').trim()
    writeFileSync(join(d, 'calc.ts'), 'dirty\n')
    const h1 = hub()
    const r = await h1.write(d, {
      kind: 'rebase-i',
      base: git(d, 'rev-parse', 'main~2').trim(),
      branch: 'main',
      items: items(h, [['wip: 로그', 'pick'], ['refactor: 계산', 'pick']])
    })
    expect(r.ok).toBe(false)
    expect(git(d, 'rev-parse', 'HEAD').trim()).toBe(before)
    expect(await readConflictState(d)).toBeNull()
    await h1.closeAll()
  })
})
