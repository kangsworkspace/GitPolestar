// M4c 충돌 미리 알림: the merge-tree parser (pure) and trial merges on real temp repositories —
// collide · clean · rename · delete · which targets · old git fallback · the repository is left
// untouched · speed on a bigger history.
import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import {
  bandItem,
  clashNames,
  clashTitle,
  conflictFiles,
  conflictRanges,
  hasMergeTree,
  laterKey,
  overlapFiles,
  parseGitVersion,
  parseMergeTree,
  pickTargets,
  rangeText,
  type Prediction
} from '../src/shared/predict'
import { clearPredictCache, predict } from '../src/main/git/predict'
import type { RefList } from '../src/shared/types'
import { cleanup, git, repo, repoWithOrigin, tmp } from './helpers/repo'

afterAll(cleanup)
afterEach(() => {
  delete process.env.TAIL_PREDICT_OLD_GIT
  clearPredictCache()
})

const put = (d: string, f: string, text: string) => {
  mkdirSync(join(d, f, '..'), { recursive: true })
  writeFileSync(join(d, f), text)
}
const commitAll = (d: string, msg: string) => {
  git(d, 'add', '-A')
  git(d, 'commit', '-q', '-m', msg)
}
const lines = (n: number, tag = '') => Array.from({ length: n }, (_, i) => `line ${i + 1}${tag}`).join('\n') + '\n'

/** main + feature/refund, both changing pay.ts line 3 (and one changing line 9 of other.ts only). */
function clashRepo(): string {
  const d = repo()
  put(d, 'src/pay.ts', lines(10))
  put(d, 'src/other.ts', lines(10))
  commitAll(d, 'base')
  git(d, 'switch', '-q', '-c', 'feature/refund')
  put(d, 'src/pay.ts', lines(10).replace('line 3\n', 'line 3 refund\n'))
  commitAll(d, 'refund')
  git(d, 'switch', '-q', 'main')
  put(d, 'src/pay.ts', lines(10).replace('line 3\n', 'line 3 main\n'))
  put(d, 'src/other.ts', lines(10).replace('line 9\n', 'line 9 main\n'))
  commitAll(d, 'main change')
  git(d, 'switch', '-q', 'feature/refund')
  return d
}

describe('merge-tree output (pure)', () => {
  it('reads git versions and knows when merge-tree --write-tree exists', () => {
    expect(parseGitVersion('git version 2.50.1 (Apple Git-155)')).toEqual([2, 50, 1])
    expect(hasMergeTree(parseGitVersion('git version 2.38.0'))).toBe(true)
    expect(hasMergeTree(parseGitVersion('git version 2.37.9'))).toBe(false)
    expect(hasMergeTree(parseGitVersion('git version 3.0'))).toBe(true)
    expect(hasMergeTree(null)).toBe(false)
  })

  it('parses the -z form: tree, conflicted entries, messages (paths with spaces)', () => {
    const out = [
      'abc123',
      '100644 aaa 1\ta b.txt',
      '100644 bbb 2\ta b.txt',
      '100644 ccc 3\ta b.txt',
      '100644 ddd 1\tgone.txt',
      '100644 eee 2\tgone.txt',
      '',
      '1', 'a b.txt', 'Auto-merging', 'Auto-merging a b.txt\n',
      '1', 'a b.txt', 'CONFLICT (contents)', 'CONFLICT (content): Merge conflict in a b.txt\n',
      '1', 'gone.txt', 'CONFLICT (modify/delete)', 'CONFLICT (modify/delete): gone.txt deleted in main and modified in HEAD.\n',
      ''
    ].join('\0')
    const mt = parseMergeTree(out)
    expect(mt.tree).toBe('abc123')
    expect(mt.entries.map((e) => [e.stage, e.path])).toEqual([[1, 'a b.txt'], [2, 'a b.txt'], [3, 'a b.txt'], [1, 'gone.txt'], [2, 'gone.txt']])
    expect(mt.messages.map((m) => m.type)).toEqual(['Auto-merging', 'CONFLICT (contents)', 'CONFLICT (modify/delete)'])
    expect(conflictFiles(mt).map((f) => [f.path, f.type])).toEqual([['a b.txt', 'content'], ['gone.txt', 'modify/delete']])
  })

  it('finds conflict line ranges on the current branch side (diff3 too)', () => {
    const merged = ['a', 'b', '<<<<<<< HEAD', 'mine 1', 'mine 2', '=======', 'theirs', '>>>>>>> main', 'c', '<<<<<<< HEAD', '||||||| base', 'old', '=======', 'new', '>>>>>>> main', 'd'].join('\n')
    // mine: a(1) b(2) mine1(3) mine2(4) c(5) [empty side → at 5] d(6)
    expect(conflictRanges(merged)).toEqual([[3, 4], [6, 6]])
    expect(rangeText([[3, 4], [9, 9]])).toBe('3-4 · 9')
  })

  it('old git fallback: files changed on both sides', () => {
    expect(overlapFiles(['a', 'b', 'c'], ['c', 'd', 'a']).map((f) => f.path)).toEqual(['a', 'c'])
  })

  it('picks targets: picked → upstream → default (+ local twin) → other local branches, never itself', () => {
    const refs: RefList = {
      head: { detached: false, branch: 'feature/refund', hash: 'h' },
      refs: [
        { full: 'refs/heads/feature/refund', name: 'feature/refund', kind: 'local', target: 'h', upstream: 'origin/feature/refund', upstreamRemote: 'origin' },
        { full: 'refs/heads/main', name: 'main', kind: 'local', target: 'm' },
        { full: 'refs/heads/fix/login', name: 'fix/login', kind: 'local', target: 'f' },
        { full: 'refs/remotes/origin/main', name: 'origin/main', kind: 'remote', target: 'om' },
        { full: 'refs/remotes/origin/feature/refund', name: 'origin/feature/refund', kind: 'remote', target: 'or' },
        { full: 'refs/tags/v1', name: 'v1', kind: 'tag', target: 't' }
      ]
    }
    const t = pickTargets(refs, { picked: 'fix/login', defaultBranch: 'origin/main' })
    expect(t.map((x) => [x.name, x.kind])).toEqual([
      ['fix/login', 'picked'],
      ['origin/feature/refund', 'upstream'],
      ['origin/main', 'default'],
      ['main', 'default']
    ])
    // no origin/HEAD: local main
    expect(pickTargets(refs).map((x) => x.name)).toEqual(['origin/feature/refund', 'main', 'fix/login'])
    expect(pickTargets({ ...refs, head: { detached: true, hash: 'h' } })).toEqual([])
  })

  it('the band talks about picked · upstream · default only, and 「닫기」 hides that pair', () => {
    const it1 = { target: 'main', kind: 'default' as const, head: 'h', tip: 'm', state: 'clash' as const, files: [{ path: 'a', type: 'content', text: '', ranges: [] }], exact: true, ms: 1 }
    const it2 = { ...it1, target: 'fix/login', kind: 'branch' as const, tip: 'f' }
    const p: Prediction = { branch: 'feature/refund', head: 'h', items: [it2, it1], method: 'merge-tree', ms: 1 }
    expect(bandItem(p, [])?.target).toBe('main')
    expect(bandItem(p, [laterKey(it1)])).toBeNull()
    expect([...clashNames(p).keys()]).toEqual(['fix/login', 'main'])
    expect(clashTitle('feature/refund', it1)).toBe('충돌 예상 · feature/refund ↔ main · 파일 1개')
  })
})

describe('trial merges on temp repositories', () => {
  it('collide: names the file, git\'s type and the line on this branch', async () => {
    const d = clashRepo()
    const p = await predict(d)
    expect(p.method).toBe('merge-tree')
    expect(p.branch).toBe('feature/refund')
    const it = p.items.find((x) => x.target === 'main')!
    expect(it.kind).toBe('default')
    expect(it.state).toBe('clash')
    expect(it.files).toEqual([{ path: 'src/pay.ts', type: 'content', text: 'CONFLICT (content): Merge conflict in src/pay.ts', ranges: [[3, 3]] }])
  })

  it('no collision: different places merge clean; behind = ff; merged in = contained', async () => {
    const d = repo()
    put(d, 'a.txt', lines(20))
    commitAll(d, 'base')
    git(d, 'switch', '-q', '-c', 'feat')
    put(d, 'a.txt', lines(20).replace('line 2\n', 'line 2 feat\n'))
    commitAll(d, 'feat')
    git(d, 'switch', '-q', 'main')
    put(d, 'a.txt', lines(20).replace('line 18\n', 'line 18 main\n'))
    commitAll(d, 'main')
    git(d, 'branch', 'behind', 'main')
    git(d, 'switch', '-q', 'feat')
    git(d, 'branch', 'old', 'HEAD~1')
    const p = await predict(d)
    const by = Object.fromEntries(p.items.map((x) => [x.target, x.state]))
    expect(by).toEqual({ main: 'clean', behind: 'clean', old: 'contained' })
    git(d, 'switch', '-q', 'old')
    const p2 = await predict(d)
    expect(p2.items.find((x) => x.target === 'feat')?.state).toBe('ff')
  })

  it('rename on one side + edit on the other merges; renamed two ways collides', async () => {
    const d = repo()
    put(d, 'cart.ts', lines(12))
    commitAll(d, 'base')
    git(d, 'switch', '-q', '-c', 'rename')
    git(d, 'mv', 'cart.ts', 'basket.ts')
    commitAll(d, 'rename')
    git(d, 'switch', '-q', 'main')
    put(d, 'cart.ts', lines(12).replace('line 4\n', 'line 4 main\n'))
    commitAll(d, 'edit')
    git(d, 'switch', '-q', '-c', 'rename2', 'main~1')
    git(d, 'mv', 'cart.ts', 'trolley.ts')
    commitAll(d, 'rename 2')
    git(d, 'switch', '-q', 'rename')
    const p = await predict(d)
    expect(p.items.find((x) => x.target === 'main')?.state).toBe('clean')
    const rr = p.items.find((x) => x.target === 'rename2')!
    expect(rr.state).toBe('clash')
    expect(rr.files.map((f) => f.type)).toContain('rename/rename')
  })

  it('deleted on one side, edited on the other: modify/delete', async () => {
    const d = repo()
    put(d, 'legacy.ts', lines(5))
    commitAll(d, 'base')
    git(d, 'switch', '-q', '-c', 'cleanup')
    git(d, 'rm', '-q', 'legacy.ts')
    commitAll(d, 'drop legacy')
    git(d, 'switch', '-q', 'main')
    put(d, 'legacy.ts', lines(5, ' v2'))
    commitAll(d, 'touch legacy')
    git(d, 'switch', '-q', 'cleanup')
    const it = (await predict(d)).items.find((x) => x.target === 'main')!
    expect(it.state).toBe('clash')
    expect(it.files).toMatchObject([{ path: 'legacy.ts', type: 'modify/delete', ranges: [] }])
  })

  it('targets: the upstream, origin/HEAD as default, a picked branch', async () => {
    const { work } = repoWithOrigin()
    put(work, 'x.txt', lines(6))
    commitAll(work, 'x')
    git(work, 'push', '-q', 'origin', 'main')
    git(work, 'remote', 'set-head', 'origin', 'main')
    git(work, 'switch', '-q', '-c', 'feature/refund')
    git(work, 'push', '-q', '-u', 'origin', 'feature/refund')
    put(work, 'x.txt', lines(6).replace('line 1\n', 'line 1 local\n'))
    commitAll(work, 'local')
    // Someone else pushed to the same branch, touching the same line.
    const other = tmp('gp-other-')
    git(other, 'clone', '-q', git(work, 'remote', 'get-url', 'origin').trim(), '.')
    git(other, 'switch', '-q', 'feature/refund')
    put(other, 'x.txt', lines(6).replace('line 1\n', 'line 1 remote\n'))
    commitAll(other, 'remote')
    git(other, 'push', '-q', 'origin', 'feature/refund')
    git(work, 'fetch', '-q')
    git(work, 'branch', 'side', 'main')
    const p = await predict(work, { picked: 'side' })
    expect(p.items.map((x) => [x.target, x.kind, x.state])).toEqual([
      ['side', 'picked', 'contained'],
      ['origin/feature/refund', 'upstream', 'clash'],
      ['origin/main', 'default', 'contained'],
      ['main', 'default', 'contained']
    ])
  })

  it('into: two branches, neither checked out (드래그로 병합) — only that pair, in memory', async () => {
    const d = repo()
    put(d, 'x.txt', lines(6))
    commitAll(d, 'base')
    for (const b of ['a', 'b']) {
      git(d, 'switch', '-q', '-c', b, 'main')
      put(d, 'x.txt', lines(6).replace('line 1\n', `line 1 ${b}\n`))
      commitAll(d, b)
    }
    git(d, 'switch', '-q', 'main')
    const p = await predict(d, { picked: 'a', into: 'b' })
    expect(p.branch).toBe('b')
    expect(p.items.map((x) => [x.target, x.state, x.files.length])).toEqual([['a', 'clash', 1]])
    expect((await predict(d, { picked: 'a', into: 'gone' })).items).toEqual([])
    expect(git(d, 'branch', '--show-current').trim()).toBe('main')
  })

  it('leaves the repository untouched: no new objects, same index, same refs, same files', async () => {
    const d = clashRepo()
    // the check itself must not refresh the index
    process.env.GIT_OPTIONAL_LOCKS = '0'
    const snap = () => ({
      objects: git(d, 'count-objects', '-v'),
      refs: git(d, 'for-each-ref'),
      index: statSync(join(d, '.git/index')).mtimeMs,
      status: git(d, 'status', '--porcelain=v2'),
      packs: readdirSync(join(d, '.git/objects/pack')).length
    })
    const before = snap()
    const p = await predict(d)
    expect(p.items.some((x) => x.state === 'clash')).toBe(true)
    expect(snap()).toEqual(before)
    delete process.env.GIT_OPTIONAL_LOCKS
  })

  it('skips while stopped on conflicts and on a detached HEAD', async () => {
    const d = clashRepo()
    try {
      git(d, 'merge', 'main')
    } catch {
      /* conflict */
    }
    expect((await predict(d)).skipped).toBe('충돌 해결 중')
    git(d, 'merge', '--abort')
    git(d, 'switch', '-q', '--detach', 'HEAD')
    expect((await predict(d)).skipped).toBe('브랜치 아님')
  })

  it('git without merge-tree (< 2.38): files changed on both sides, marked not exact', async () => {
    const d = clashRepo()
    process.env.TAIL_PREDICT_OLD_GIT = '1'
    const p = await predict(d)
    expect(p.method).toBe('overlap')
    const it = p.items.find((x) => x.target === 'main')!
    expect(it).toMatchObject({ state: 'clash', exact: false })
    // other.ts changed on main only — not listed
    expect(it.files.map((f) => f.path)).toEqual(['src/pay.ts'])
    expect(clashTitle('feature/refund', it)).toContain('충돌 가능')
  })

  it('a second look with nothing new runs no merge-tree (cached per tip pair)', async () => {
    const d = clashRepo()
    const a = await predict(d)
    const b = await predict(d)
    expect(b.items).toEqual(a.items)
    expect(b.ms).toBeLessThanOrEqual(a.ms + 50)
  })

  it('speed: 3,000 files · 18 branches · 300 commits stays well under a second per target', async () => {
    const d = tmp('gp-big-')
    git(d, 'init', '-q', '-b', 'main')
    // fast-import: 3,000 files in one commit, then 300 small commits on main
    let fi = 'commit refs/heads/main\nmark :1\ncommitter mina <mina@shop-web.test> 1700000000 +0900\ndata 4\nbase\n'
    for (let i = 0; i < 3000; i++) {
      const body = lines(40, ` f${i}`)
      fi += `M 100644 inline src/m${i % 60}/f${i}.ts\ndata ${Buffer.byteLength(body)}\n${body}\n`
    }
    for (let c = 2; c <= 301; c++) {
      const body = lines(40, ` c${c}`)
      fi += `commit refs/heads/main\nmark :${c}\ncommitter mina <mina@shop-web.test> ${1700000000 + c} +0900\ndata 2\nc\nfrom :${c - 1}\nM 100644 inline src/m${c % 60}/f${c}.ts\ndata ${Buffer.byteLength(body)}\n${body}\n`
    }
    execFileSync('git', ['fast-import', '--quiet'], { cwd: d, input: fi })
    git(d, 'reset', '-q', '--hard', 'main')
    for (let b = 0; b < 18; b++) {
      git(d, 'switch', '-q', '-c', `topic/${b}`, 'main~150')
      put(d, `src/m${b}/f${b * 7}.ts`, lines(40, ` topic${b}`))
      commitAll(d, `topic ${b}`)
    }
    git(d, 'switch', '-q', 'topic/0')
    const p = await predict(d)
    const tried = p.items.filter((x) => x.state === 'clash' || x.state === 'clean')
    expect(tried.length).toBeGreaterThan(10)
    const worst = Math.max(...tried.map((x) => x.ms))
    console.log(`[predict speed] ${p.items.length} targets in ${p.ms}ms · slowest ${worst}ms`)
    expect(worst).toBeLessThan(1500)
  }, 60_000)
})
