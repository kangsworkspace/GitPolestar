// Text that is not UTF-8 (CP949 …) must come back byte for byte: partial stage · discard, the merge
// view's save and .gitignore all go file → string → file.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { bytesOf, textOf } from '../src/main/git/bytes'
import { readMergeDoc } from '../src/main/git/conflict'
import { Hub } from '../src/main/git/hub'
import { addIgnore } from '../src/main/git/ignore'
import { readDiff } from '../src/main/git/repo'
import { buildResult, emptyPicks, quickPick, withPicks } from '../src/shared/conflict'
import { buildPatch } from '../src/shared/diff'
import { cleanup, git, repo } from './helpers/repo'

afterAll(cleanup)

/** 「한글」 in CP949 */
const KO = Buffer.from([0xc7, 0xd1, 0xb1, 0xdb])
const B = (...p: (string | Buffer)[]) => Buffer.concat(p.map((x) => (typeof x === 'string' ? Buffer.from(x) : x)))
const blob = (r: string, spec: string) => execFileSync('git', ['show', spec], { cwd: r })
const newHub = () => new Hub({ changed: () => undefined, state: () => undefined })

function edited(before: Buffer, after: Buffer): string {
  const r = repo()
  writeFileSync(join(r, 'f.txt'), before)
  git(r, 'add', 'f.txt')
  git(r, 'commit', '-q', '-m', 'base')
  writeFileSync(join(r, 'f.txt'), after)
  return r
}

async function apply(r: string, how: 'stage' | 'unstage' | 'discard') {
  const d = await readDiff(r, { kind: 'work', path: 'f.txt', staged: how === 'unstage' })
  if (!d.ok) throw new Error(d.error)
  const patch = buildPatch(d.value.file!, undefined, how !== 'stage')!
  return newHub().write(r, { kind: 'apply', patch, to: how === 'discard' ? 'worktree' : 'index', reverse: how !== 'stage', what: 'hunk 1' })
}

describe('bytes ↔ text', () => {
  it('every byte comes back, whatever is around it', () => {
    const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
    const cases = [all, KO, B('a', KO, '한글 😀', KO), Buffer.from([0xed, 0xb2, 0x80]), Buffer.from([0xc0, 0x80]), Buffer.from([0xf4, 0x90, 0x80, 0x80]), Buffer.from([0xe2, 0x82]), Buffer.from([0xef, 0xbb, 0xbf, 0x61]), Buffer.alloc(0)]
    for (const c of cases) expect(bytesOf(textOf(c)).equals(c), c.toString('hex')).toBe(true)
  })

  it('UTF-8 is read as before', () => {
    const s = '\ufeff한글 😀 é\r\n'
    expect(textOf(Buffer.from(s))).toBe(s)
    expect(bytesOf(s).equals(Buffer.from(s))).toBe(true)
  })
})

describe('CP949 files', () => {
  it('stage a hunk that adds a line', async () => {
    const after = B('a\nb\n', KO, '\nc\n')
    const r = edited(B('a\nb\nc\n'), after)
    const res = await apply(r, 'stage')
    expect(res.ok, res.stderr).toBe(true)
    expect(blob(r, ':f.txt').equals(after)).toBe(true)
  })

  it('stage and unstage next to such a line (it used to be refused)', async () => {
    const before = B(KO, '\nb\nc\n')
    const after = B(KO, '\nB\nc\n')
    const r = edited(before, after)
    const up = await apply(r, 'stage')
    expect(up.ok, up.stderr).toBe(true)
    expect(blob(r, ':f.txt').equals(after)).toBe(true)
    const down = await apply(r, 'unstage')
    expect(down.ok, down.stderr).toBe(true)
    expect(blob(r, ':f.txt').equals(before)).toBe(true)
  })

  it('discard brings the old line back', async () => {
    const before = B('a\n', KO, '\nc\n')
    const r = edited(before, B('a\nX\nc\n'))
    const res = await apply(r, 'discard')
    expect(res.ok, res.stderr).toBe(true)
    expect(readFileSync(join(r, 'f.txt')).equals(before)).toBe(true)
  })

  it('merge view: what was picked and what was around it are saved as they were', async () => {
    const r = repo()
    const put = (mid: Buffer | string, msg: string) => {
      writeFileSync(join(r, 'f.txt'), B(KO, ' 1\n', mid, '\nend\n'))
      git(r, 'add', 'f.txt')
      git(r, 'commit', '-q', '-m', msg)
    }
    put('base', 'base')
    git(r, 'switch', '-q', '-c', 'side')
    put(B('side ', KO), 'side')
    git(r, 'switch', '-q', 'main')
    put(B('main ', KO), 'main')
    expect(() => git(r, 'merge', 'side')).toThrow()
    const d = await readMergeDoc(r, 'f.txt', { mine: { name: 'main', stage: 2 }, incoming: { name: 'side', stage: 3 } })
    const w = d.ok ? d.value.merged! : null!
    const picks = emptyPicks(w).map((p) => quickPick(p, 'both'))
    expect(bytesOf(withPicks(w, picks)).equals(bytesOf(buildResult(w, picks)))).toBe(true)
    const res = await newHub().write(r, { kind: 'resolve-save', path: 'f.txt', content: buildResult(w, picks) })
    expect(res.ok, res.stderr).toBe(true)
    const want = B(KO, ' 1\nmain ', KO, '\nside ', KO, '\nend\n')
    expect(readFileSync(join(r, 'f.txt')).equals(want)).toBe(true)
    expect(blob(r, ':f.txt').equals(want)).toBe(true)
  })

  it('.gitignore: the lines that were there stay', async () => {
    const r = repo()
    writeFileSync(join(r, '.gitignore'), B('# ', KO, '\n'))
    await addIgnore(r, '/x.log')
    expect(readFileSync(join(r, '.gitignore')).equals(B('# ', KO, '\n/x.log\n'))).toBe(true)
  })
})
