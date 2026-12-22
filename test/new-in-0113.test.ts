// 0.1.13: a changed picture · white space left out · what a force push takes away · ⌘K by author, without the stash's insides.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { findInRepo } from '../src/main/git/find'
import { readImages } from '../src/main/git/images'
import { pushGap } from '../src/main/git/pushGap'
import { readDiff } from '../src/main/git/repo'
import { rank } from '../src/shared/find'
import { byteSize } from '../src/shared/images'
import { cleanup, commit, git, repo, repoWithOrigin, tmp, write } from './helpers/repo'

afterAll(cleanup)
const head = (r: string) => git(r, 'rev-parse', 'HEAD').trim()
const png = (n: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, ...Array(n).fill(7)])
const url = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`

it('a picture: before and after, wherever the diff is read from', async () => {
  const r = repo()
  const put = (n: number) => writeFileSync(join(r, 'a.png'), png(n))
  put(1)
  expect(await readImages(r, { kind: 'work', path: 'a.png', staged: false, untracked: true })).toEqual({ old: undefined, now: { size: 6, url: url(png(1)) } })
  git(r, 'add', '.')
  git(r, 'commit', '-qm', 'one')
  const one = head(r)
  expect((await readImages(r, { kind: 'commit', hash: one, path: 'a.png' })).old).toBeUndefined()
  put(2)
  git(r, 'add', '.')
  put(3)
  const sizes = async (req: Parameters<typeof readImages>[1]) => { const p = await readImages(r, req); return [p.old?.size, p.now?.size] }
  expect(await sizes({ kind: 'work', path: 'a.png', staged: true })).toEqual([6, 7])
  expect(await sizes({ kind: 'work', path: 'a.png', staged: false })).toEqual([7, 8])
  expect(await sizes({ kind: 'against', hash: one, path: 'a.png' })).toEqual([6, 8])
  git(r, 'mv', '-f', 'a.png', 'b.png')
  git(r, 'commit', '-qam', 'two')
  expect(await sizes({ kind: 'commit', hash: head(r), path: 'b.png', from: 'a.png' })).toEqual([6, 8])
  expect(await sizes({ kind: 'range', base: one, tip: head(r), path: 'b.png' })).toEqual([undefined, 8])
  expect(await readImages(r, { kind: 'work', path: '../x.png', staged: false, untracked: true })).toEqual({})
  expect(await readImages(r, { kind: 'work', path: 'README.md', staged: false })).toEqual({})
  expect([byteSize(12), byteSize(2048), byteSize(3 * 1024 * 1024)]).toEqual(['12 B', '2 KB', '3.0 MB'])
})

it('white space left out', async () => {
  const r = repo()
  write(r, 'a.ts', 'if (x) {\ny()\n}\n')
  git(r, 'add', '.')
  git(r, 'commit', '-qm', 'a')
  write(r, 'a.ts', 'if (x) {\n  y()\n}\nz()\n')
  const lines = async (ws: boolean) => { const d = await readDiff(r, { kind: 'work', path: 'a.ts', staged: false }, true, ws); return d.ok && [d.value.file?.adds, d.value.file?.dels] }
  expect([await lines(false), await lines(true)]).toEqual([[2, 1], [1, 0]])
  write(r, 'a.ts', 'if (x) {\n  y()\n}\n')
  expect(await lines(true)).toEqual([undefined, undefined])
})

it('a force push: names what goes from the remote, others first; a rebased twin is not lost', async () => {
  const { work, bare } = repoWithOrigin()
  commit(work, 'mine.ts', 'mine, amended later')
  commit(work, 'twin.ts', 'twin')
  git(work, 'push', '-q', 'origin', 'main')
  const other = join(tmp(), 'o')
  git(work, 'clone', '-q', bare, other)
  git(other, 'commit', '-q', '--allow-empty', '--author=juno <juno@example.com>', '-m', 'from juno')
  git(other, 'push', '-q', 'origin', 'HEAD:main')
  git(work, 'fetch', '-q')
  const twin = head(work)
  git(work, 'reset', '-q', '--hard', 'HEAD~2')
  commit(work, 'mine.ts', 'mine')
  write(work, 'mine.ts', 'other text')
  git(work, 'commit', '-qa', '--amend', '-m', 'mine')
  git(work, 'cherry-pick', twin)
  const g = await pushGap(work, 'origin', 'main')
  expect([g.lostCount, g.lost?.map((c) => c.subject), g.lost?.[0].author]).toEqual([2, ['from juno', 'mine, amended later'], 'juno'])
})

it('⌘K: by author, and nothing from inside a stash', async () => {
  const r = repo()
  git(r, 'commit', '-q', '--allow-empty', '--author=Juno Park <juno@example.com>', '-m', 'hers')
  write(r, 'README.md', 'x')
  git(r, 'stash', 'push', '-q')
  expect((await findInRepo(r, 'juno')).map((c) => c.subject)).toEqual(['hers'])
  expect(await findInRepo(r, 'index on')).toEqual([])
  git(r, 'config', 'log.showSignature', 'true')
  git(r, 'switch', '-q', '--orphan', 'fresh')
  expect((await findInRepo(r, 'juno')).map((c) => c.subject)).toEqual(['hers'])
  const c = (id: string, text: string, by: string) => ({ kind: 'commit' as const, id, text, by })
  expect(rank('juno', [c('a', 'x', 'Juno'), c('b', 'for juno', 'Mina'), c('c', 'y', 'Mina')]).map((x) => x.id)).toEqual(['b', 'a'])
})
