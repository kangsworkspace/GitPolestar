// git behaviour against real repositories created with mktemp -d (plan: 「시험」).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readCommit, readLog, readRefs, readStatus, resolveRepo } from '../src/main/git/repo'
import { onCommand } from '../src/main/git/runGit'
import { layoutCommits } from '../src/renderer/src/graph/layout'
import { checkInvariants } from './helpers/ascii'

const made: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'tail-test-'))
  made.push(d)
  return d
}
let t = 1_700_000_000
const env = () => {
  t += 60
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'mina',
    GIT_AUTHOR_EMAIL: 'mina@shop-web.test',
    GIT_COMMITTER_NAME: 'mina',
    GIT_COMMITTER_EMAIL: 'mina@shop-web.test',
    GIT_AUTHOR_DATE: `@${t} +0900`,
    GIT_COMMITTER_DATE: `@${t} +0900`
  }
}
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env: env(), encoding: 'utf8' })
const commit = (cwd: string, file: string, msg: string) => {
  writeFileSync(join(cwd, file), msg + '\n', { flag: 'a' })
  git(cwd, 'add', '--', file)
  git(cwd, 'commit', '-q', '-m', msg)
}

let repo: string
beforeAll(() => {
  repo = tmp()
  git(repo, 'init', '-q', '-b', 'main')
  commit(repo, 'README.md', 'init')
  commit(repo, 'order.ts', 'feat: 주문')
  git(repo, 'tag', '-a', 'v1.0.0', '-m', 'release')
  git(repo, 'switch', '-q', '-c', 'feature/coupon')
  commit(repo, 'coupon.ts', 'feat: 쿠폰')
  renameSync(join(repo, 'order.ts'), join(repo, 'order service.ts'))
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'refactor: 이름 바꾸기')
  git(repo, 'switch', '-q', 'main')
  commit(repo, 'deploy.yml', 'chore: 배포')
  git(repo, 'merge', '-q', '--no-ff', '-m', "Merge branch 'feature/coupon'", 'feature/coupon')
  // A bare "origin" so remote refs and tracking are real.
  const bare = tmp()
  git(bare, 'init', '-q', '--bare')
  git(repo, 'remote', 'add', 'origin', bare)
  git(repo, 'push', '-q', '-u', 'origin', 'main')
  commit(repo, 'after.txt', 'local only')
  // A stash must not appear in the graph in M1.
  writeFileSync(join(repo, 'after.txt'), 'stashed\n', { flag: 'a' })
  git(repo, 'stash', 'push', '-q', '-m', 'wip stash')
  // Working-tree changes for the WIP row.
  writeFileSync(join(repo, 'README.md'), 'changed\n', { flag: 'a' })
  writeFileSync(join(repo, '새 파일.txt'), 'new\n')
})
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('git readers on a temp repository', () => {
  it('resolveRepo finds the top level from a subfolder and rejects non-repos', async () => {
    const r = await resolveRepo(repo)
    expect(r.ok && r.value.name).toBe(repo.split('/').pop())
    const not = await resolveRepo(tmp())
    expect(not.ok).toBe(false)
    expect(!not.ok && not.error).toMatch(/^git 저장소 아님 · /)
    expect((await resolveRepo(join(repo, 'nope'))).ok).toBe(false)
  })

  it('readLog returns the whole graph, newest first, without the stash', async () => {
    const r = await readLog(repo, 0, 500)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const subjects = r.value.commits.map((c) => c.subject)
    expect(subjects[0]).toBe('local only')
    expect(subjects).not.toContain('On main: wip stash')
    expect(subjects.some((s) => s.includes('wip stash'))).toBe(false)
    expect(r.value.commits).toHaveLength(7)
    expect(r.value.end).toBe(true)
    expect(checkInvariants(layoutCommits(r.value.commits).rows, r.value.commits)).toEqual([])
    const head = r.value.commits[0].refs.find((x) => x.isHead)
    expect(head?.name).toBe('main')
  })

  it('paging with --skip gives the same commits as one read', async () => {
    const all = await readLog(repo, 0, 500)
    const a = await readLog(repo, 0, 3)
    const b = await readLog(repo, 3, 3)
    const c = await readLog(repo, 6, 3)
    if (!all.ok || !a.ok || !b.ok || !c.ok) throw new Error('read failed')
    expect([...a.value.commits, ...b.value.commits, ...c.value.commits].map((x) => x.hash)).toEqual(all.value.commits.map((x) => x.hash))
    expect(a.value.end).toBe(false)
    expect(c.value.end).toBe(true)
  })

  it('readRefs lists branches, remotes, peeled tags and tracking', async () => {
    const r = await readRefs(repo)
    if (!r.ok) throw new Error(r.error)
    expect(r.value.head.branch).toBe('main')
    const names = r.value.refs.map((x) => `${x.kind}:${x.name}`)
    expect(names).toEqual(expect.arrayContaining(['local:main', 'local:feature/coupon', 'remote:origin/main', 'tag:v1.0.0']))
    const main = r.value.refs.find((x) => x.name === 'main')!
    expect(main.track).toBe('[ahead 1]')
    const tag = r.value.refs.find((x) => x.kind === 'tag')!
    const log = await readLog(repo, 0, 500)
    if (!log.ok) throw new Error()
    expect(log.value.commits.map((c) => c.hash)).toContain(tag.target) // peeled to the commit
  })

  it('readCommit shows message, files, renames, and merges against the first parent', async () => {
    const log = await readLog(repo, 0, 500)
    if (!log.ok) throw new Error()
    const byMsg = (m: string) => log.value.commits.find((c) => c.subject === m)!.hash
    const ren = await readCommit(repo, byMsg('refactor: 이름 바꾸기'))
    if (!ren.ok) throw new Error(ren.error)
    // M3: files carry + / − (numstat) for the list.
    const strip = (fs: typeof ren.value.files) => fs.map(({ adds, dels, binary, ...f }) => (void adds, void dels, void binary, f))
    expect(strip(ren.value.files)).toEqual([{ status: 'R', from: 'order.ts', path: 'order service.ts', score: 100 }])
    expect(ren.value.files[0]).toMatchObject({ adds: 0, dels: 0, binary: false })
    const merge = await readCommit(repo, byMsg("Merge branch 'feature/coupon'"))
    if (!merge.ok) throw new Error(merge.error)
    expect(merge.value.parents).toHaveLength(2)
    // Against the first parent the merge brings coupon.ts and the rename.
    expect(strip(merge.value.files)).toEqual([
      { status: 'A', path: 'coupon.ts' },
      { status: 'R', from: 'order.ts', path: 'order service.ts', score: 100 }
    ])
    const root = await readCommit(repo, byMsg('init'))
    if (!root.ok) throw new Error()
    expect(strip(root.value.files)).toEqual([{ status: 'A', path: 'README.md' }])
    expect(root.value.files[0].adds).toBeGreaterThan(0)
    expect((await readCommit(repo, '--output=/tmp/x')).ok).toBe(false)
  })

  it('readStatus reports changes and upstream', async () => {
    const r = await readStatus(repo)
    if (!r.ok) throw new Error(r.error)
    expect(r.value).toMatchObject({ head: 'main', upstream: 'origin/main', ahead: 1, behind: 0 })
    expect(r.value.files).toEqual([
      { x: '.', y: 'M', path: 'README.md', kind: 'changed' },
      { x: '?', y: '?', path: '새 파일.txt', kind: 'untracked' }
    ])
  })

  it('an empty repository (no commits yet) reads as an empty graph', async () => {
    const empty = tmp()
    git(empty, 'init', '-q', '-b', 'main')
    const r = await readLog(empty, 0, 500)
    expect(r).toEqual({ ok: true, value: { commits: [], end: true } })
    const refs = await readRefs(empty)
    expect(refs.ok && refs.value.head).toEqual({ detached: false, branch: 'main', hash: undefined })
  })

  it('every call is reported to the command line with code and time', async () => {
    const seen: string[] = []
    const off = onCommand((rec) => seen.push(`${rec.args[0]}:${rec.code}`))
    await readStatus(repo)
    off()
    expect(seen).toEqual(['status:0'])
  })
})
