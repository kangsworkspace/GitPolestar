// M3 diff: parsing (hunks · line ranges · binary · renames · quoting), side-by-side pairing,
// and partial patches — applied with the real `git apply` in mktemp repositories.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { buildPatch, changedSpan, changeKeys, keepPicks, lineKey, parseDiff, partialOk, splitRows, unquotePath } from '../src/shared/diff'
import { diffArgs, mergeNumstat, parseNumstatZ } from '../src/shared/gitParse'
import { readDiff } from '../src/main/git/repo'
import { Hub } from '../src/main/git/hub'
import { cleanup, git, repo, tmp } from './helpers/repo'

afterAll(cleanup)

const MOD = `diff --git a/src/api/coupon.ts b/src/api/coupon.ts
index 1111111..2222222 100644
--- a/src/api/coupon.ts
+++ b/src/api/coupon.ts
@@ -18,4 +18,6 @@ export async function applyCoupon(order, code) {
   const coupon = await findCoupon(code)
   if (!coupon) throw new CouponError('없음')
-  order.discount = coupon.amount
+  const already = order.coupons.some((c) => c.id === coupon.id)
+  if (already) throw new CouponError('중복')
+  order.discount = sumDiscount(order)
   return order
@@ -40 +42 @@ function sumDiscount(order) {
-  return 0
+  return order.coupons.length
`

describe('parseDiff', () => {
  it('hunks, line ranges and line numbers', () => {
    const [f] = parseDiff(MOD)
    expect(f.status).toBe('M')
    expect(f.oldPath).toBe('src/api/coupon.ts')
    expect(f.newPath).toBe('src/api/coupon.ts')
    expect(f.hunks).toHaveLength(2)
    const h = f.hunks[0]
    expect([h.oldStart, h.oldLines, h.newStart, h.newLines]).toEqual([18, 4, 18, 6])
    expect(h.section).toBe('export async function applyCoupon(order, code) {')
    expect(h.lines.map((l) => l.t).join('')).toBe('  -+++ ')
    expect(h.lines[2]).toMatchObject({ t: '-', old: 20, text: '  order.discount = coupon.amount' })
    expect(h.lines[3]).toMatchObject({ t: '+', new: 20 })
    expect(h.lines[6]).toMatchObject({ t: ' ', old: 21, new: 23 })
    // 「@@ -40 +42 @@」: a count of 1 can be left out
    expect(f.hunks[1]).toMatchObject({ oldStart: 40, oldLines: 1, newStart: 42, newLines: 1 })
    expect([f.adds, f.dels]).toEqual([4, 2])
  })

  it('binary, new, deleted, renamed, mode change, no newline at end, quoted path', () => {
    const text = [
      'diff --git a/logo.png b/logo.png',
      'index 1..2 100644',
      'Binary files a/logo.png and b/logo.png differ',
      'diff --git a/new.ts b/new.ts',
      'new file mode 100644',
      'index 0000000..3333333',
      '--- /dev/null',
      '+++ b/new.ts',
      '@@ -0,0 +1,2 @@',
      '+a',
      '+b',
      '\\ No newline at end of file',
      'diff --git a/old.ts b/old.ts',
      'deleted file mode 100644',
      'index 4444444..0000000',
      '--- a/old.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-gone',
      'diff --git a/src/cart.ts b/src/cart/index.ts',
      'similarity index 91%',
      'rename from src/cart.ts',
      'rename to src/cart/index.ts',
      'index 5..6 100644',
      '--- a/src/cart.ts',
      '+++ b/src/cart/index.ts',
      '@@ -1 +1 @@',
      '-x',
      '+y',
      'diff --git a/run.sh b/run.sh',
      'old mode 100644',
      'new mode 100755',
      'diff --git "a/\\354\\277\\240\\355\\217\\260 \\"q\\".txt" "b/\\354\\277\\240\\355\\217\\260 \\"q\\".txt"',
      'index 7..8 100644',
      '--- "a/\\354\\277\\240\\355\\217\\260 \\"q\\".txt"',
      '+++ "b/\\354\\277\\240\\355\\217\\260 \\"q\\".txt"',
      '@@ -1 +1 @@',
      '-1',
      '+2',
      ''
    ].join('\n')
    const [bin, add, del, ren, mode, q] = parseDiff(text)
    expect(bin).toMatchObject({ binary: true, status: 'M', newPath: 'logo.png', hunks: [] })
    expect(add).toMatchObject({ status: 'A', oldPath: null, newPath: 'new.ts', adds: 2 })
    expect(add.hunks[0].lines[1].noEol).toBe(true)
    expect(del).toMatchObject({ status: 'D', oldPath: 'old.ts', newPath: null, dels: 1 })
    expect(ren).toMatchObject({ status: 'R', oldPath: 'src/cart.ts', newPath: 'src/cart/index.ts', similarity: 91 })
    expect(mode).toMatchObject({ status: 'T', oldMode: '100644', newMode: '100755', hunks: [] })
    expect(q.newPath).toBe('쿠폰 "q".txt')
    expect([add, del, ren, bin].map(partialOk)).toEqual([false, false, false, false])
    expect(partialOk(parseDiff(MOD)[0])).toBe(true)
  })

  it('unquotePath: octal UTF-8, escapes, plain', () => {
    expect(unquotePath('"a/\\303\\251t\\303\\251\\tx"')).toBe('a/été\tx')
    expect(unquotePath('plain/path.ts')).toBe('plain/path.ts')
  })
})

describe('side by side', () => {
  it('pairs a run of − with the following run of +; context on both sides', () => {
    const rows = splitRows(parseDiff(MOD)[0].hunks[0])
    expect(rows.map((r) => `${r.left?.t ?? '_'}${r.right?.t ?? '_'}`)).toEqual(['  ', '  ', '-+', '_+', '_+', '  '])
  })

  it('changedSpan trims the common start and end', () => {
    expect(changedSpan('order.discount = coupon.amount', 'order.discount = sumDiscount(order)')).toEqual([17, 30, 35])
    expect(changedSpan('abc', 'xyz')).toBeNull()
    expect(changedSpan('same', 'same')).toBeNull()
  })
})

describe('diffArgs', () => {
  it('commit · staged · unstaged · untracked', () => {
    expect(diffArgs({ kind: 'commit', hash: 'abc1234', path: 'b.ts', from: 'a.ts' }).join(' ')).toBe(
      '-c core.quotePath=false -c diff.noprefix=false -c log.showSignature=false -c log.showRoot=true show --format= --diff-merges=first-parent -M --no-color --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/ -U3 abc1234 -- a.ts b.ts'
    )
    expect(diffArgs({ kind: 'work', path: 'x.ts', staged: true })).toContain('--cached')
    expect(diffArgs({ kind: 'work', path: 'x.ts', staged: false })).not.toContain('--cached')
    const n = diffArgs({ kind: 'work', path: 'n.ts', staged: false, untracked: true })
    expect(n).toContain('--no-index')
    expect(n.slice(-3)).toEqual(['--', '/dev/null', 'n.ts'])
  })

  it('numstat -z with a rename and a binary file', () => {
    const s = '3\t1\tsrc/a.ts\0-\t-\tlogo.png\0' + '2\t2\t\0src/old.ts\0src/new.ts\0'
    const n = parseNumstatZ(s)
    expect(n).toEqual([
      { path: 'src/a.ts', adds: 3, dels: 1, binary: false },
      { path: 'logo.png', adds: undefined, dels: undefined, binary: true },
      { path: 'src/new.ts', from: 'src/old.ts', adds: 2, dels: 2, binary: false }
    ])
    expect(mergeNumstat([{ status: 'R', path: 'src/new.ts', from: 'src/old.ts' }], n)[0]).toMatchObject({ adds: 2, dels: 2 })
  })
})

// ---------- partial patches against real git ----------

// 30 lines; edits at line 2 and around line 20 → two hunks (3 lines of context each).
const WORDS = Array.from({ length: 30 }, (_, i) => ['one', 'two', 'three'][i] ?? `line${i + 1}`)
WORDS[19] = 'nine'
const BASE = WORDS.join('\n') + '\n'
const EDIT = BASE.replace('two\n', 'TWO\n').replace('nine\n', 'NINE\nnine-and-a-half\n')

function setup(): { r: string; hub: Hub } {
  const r = repo()
  writeFileSync(join(r, 'f.txt'), BASE)
  git(r, 'add', 'f.txt')
  git(r, 'commit', '-q', '-m', 'base')
  writeFileSync(join(r, 'f.txt'), EDIT)
  return { r, hub: new Hub({ changed: () => undefined, state: () => undefined }) }
}

const indexText = (r: string) => git(r, 'show', ':f.txt')

describe('partial patches with git apply', () => {
  it('stage one hunk; the other stays unstaged', async () => {
    const { r, hub } = setup()
    const d = await readDiff(r, { kind: 'work', path: 'f.txt', staged: false })
    expect(d.ok && d.value.file?.hunks.length).toBe(2)
    const f = d.ok ? d.value.file! : null!
    const patch = buildPatch(f, new Set(changeKeys(f, 0)), false)!
    const res = await hub.write(r, { kind: 'apply', patch, to: 'index', reverse: false, what: 'hunk 1' })
    expect(res.ok, res.stderr).toBe(true)
    expect(res.args.join(' ')).toBe('apply --cached --recount --whitespace=nowarn <패치 파일>')
    expect(indexText(r)).toContain('TWO')
    expect(indexText(r)).not.toContain('NINE')
    expect(readFileSync(join(r, 'f.txt'), 'utf8')).toBe(EDIT)
  })

  it('stage single lines: only 「+nine-and-a-half」 (the −nine stays as context)', async () => {
    const { r, hub } = setup()
    const d = await readDiff(r, { kind: 'work', path: 'f.txt', staged: false })
    const f = d.ok ? d.value.file! : null!
    const h = f.hunks.findIndex((x) => x.lines.some((l) => l.text === 'NINE'))
    const li = f.hunks[h].lines.findIndex((l) => l.text === 'nine-and-a-half')
    const patch = buildPatch(f, new Set([lineKey(h, li)]), false)!
    expect(patch).toContain('\n nine\n')
    expect((await hub.write(r, { kind: 'apply', patch, to: 'index', reverse: false, what: '줄 1개' })).ok).toBe(true)
    expect(indexText(r)).toBe(BASE.replace('nine\n', 'nine\nnine-and-a-half\n'))
  })

  it('unstage single lines from the index (reverse): only 「TWO」 goes back', async () => {
    const { r, hub } = setup()
    git(r, 'add', 'f.txt')
    const d = await readDiff(r, { kind: 'work', path: 'f.txt', staged: true })
    const f = d.ok ? d.value.file! : null!
    const keys = changeKeys(f).filter((k) => {
      const [h, i] = k.split(':').map(Number)
      return /two/i.test(f.hunks[h].lines[i].text)
    })
    expect(keys).toHaveLength(2)
    const patch = buildPatch(f, new Set(keys), true)!
    expect((await hub.write(r, { kind: 'apply', patch, to: 'index', reverse: true, what: '줄 2개' })).ok).toBe(true)
    expect(indexText(r)).toBe(EDIT.replace('TWO', 'two'))
    expect(readFileSync(join(r, 'f.txt'), 'utf8')).toBe(EDIT)
  })

  it('discard one line from the work tree; the rest of the edit stays', async () => {
    const { r, hub } = setup()
    const d = await readDiff(r, { kind: 'work', path: 'f.txt', staged: false })
    const f = d.ok ? d.value.file! : null!
    const h = f.hunks.findIndex((x) => x.lines.some((l) => l.text === 'NINE'))
    const li = f.hunks[h].lines.findIndex((l) => l.text === 'nine-and-a-half')
    const patch = buildPatch(f, new Set([lineKey(h, li)]), true)!
    const a = { kind: 'apply' as const, patch, to: 'worktree' as const, reverse: true, what: '줄 1개' }
    const res = await hub.write(r, a)
    expect(res.ok, res.stderr).toBe(true)
    expect(readFileSync(join(r, 'f.txt'), 'utf8')).toBe(EDIT.replace('nine-and-a-half\n', ''))
  })

  it('nothing picked → no patch; new files can only go whole', () => {
    const f = parseDiff(MOD)[0]
    expect(buildPatch(f, new Set(), false)).toBeNull()
    expect(buildPatch(f, undefined, false)).toContain('@@ -18,4 +18,6 @@')
  })
})

// A last line without a newline (0.1.11): picking some lines around it used to glue two lines together.
describe('partial patches at an end of file without a newline', () => {
  type How = 'stage' | 'unstage' | 'discard'
  const pick = async (before: string, after: string, how: How, picked: string[]) => {
    const r = repo()
    writeFileSync(join(r, 'f.txt'), before)
    git(r, 'add', 'f.txt')
    git(r, 'commit', '-q', '-m', 'base')
    writeFileSync(join(r, 'f.txt'), after)
    if (how === 'unstage') git(r, 'add', 'f.txt')
    const d = await readDiff(r, { kind: 'work', path: 'f.txt', staged: how === 'unstage' })
    const f = d.ok ? d.value.file! : null!
    const keys = changeKeys(f).filter((k) => {
      const [h, i] = k.split(':').map(Number)
      return picked.includes(f.hunks[h].lines[i].t + f.hunks[h].lines[i].text)
    })
    expect(keys).toHaveLength(picked.length)
    const patch = buildPatch(f, new Set(keys), how !== 'stage')!
    const hub = new Hub({ changed: () => undefined, state: () => undefined })
    const res = await hub.write(r, { kind: 'apply', patch, to: how === 'discard' ? 'worktree' : 'index', reverse: how !== 'stage', what: 'x' })
    expect(res.ok, res.stderr).toBe(true)
    return how === 'discard' ? readFileSync(join(r, 'f.txt'), 'utf8') : git(r, 'show', ':f.txt')
  }

  it.each<[string, string, How, string[], string]>([
    // before, after, how, picked → what must be there
    ['a\nb', 'a\nb\nc', 'stage', ['+c'], 'a\nb\nc'],
    ['a\nb', 'a\nB', 'stage', ['+B'], 'a\nb\nB'],
    ['a\nb', 'a\nB', 'stage', ['-b'], 'a\n'],
    ['a\nb', 'a\nb\nc', 'stage', ['-b', '+b', '+c'], 'a\nb\nc'],
    ['a\nb\n', 'a\nB', 'stage', ['+B'], 'a\nb\nB'],
    ['a\nb', 'a\nB\n', 'stage', ['+B'], 'a\nb\nB\n'],
    ['a\nb', 'a\nB', 'discard', ['-b'], 'a\nb\nB'],
    ['a\nb', 'a\nB', 'discard', ['+B'], 'a\n'],
    ['a\nb', 'a\nb\nc', 'discard', ['+c'], 'a\nb\n'],
    ['a\nb', 'a\nB', 'discard', ['-b', '+B'], 'a\nb'],
    ['a\nb', 'a\nB\n', 'discard', ['-b'], 'a\nb\nB\n'],
    ['a\nb', 'a\nB', 'unstage', ['-b'], 'a\nb\nB'],
    ['a\nb\nc', 'X\nb\nc', 'stage', ['+X'], 'a\nX\nb\nc'],
    ['a\nb\nc', 'X\nb\nc', 'discard', ['-a'], 'a\nX\nb\nc']
  ])('%j → %j · %s %j = %j', async (before, after, how, picked, want) => {
    expect(await pick(before, after, how, picked)).toBe(want)
  })
})

describe('readDiff', () => {
  it('commit (root and normal), untracked file, binary, size limit', async () => {
    const r = repo()
    const root = git(r, 'rev-list', '--max-parents=0', 'HEAD').trim()
    const a = await readDiff(r, { kind: 'commit', hash: root, path: 'README.md' })
    expect(a.ok && a.value.file).toMatchObject({ status: 'A', newPath: 'README.md' })

    writeFileSync(join(r, 'img.bin'), Buffer.from([0, 1, 2, 3, 0, 255]))
    writeFileSync(join(r, 'note.md'), 'hello\n')
    const n = await readDiff(r, { kind: 'work', path: 'note.md', staged: false, untracked: true })
    expect(n.ok && n.value.file).toMatchObject({ status: 'A', adds: 1 })
    git(r, 'add', '-A')
    git(r, 'commit', '-q', '-m', 'files')
    const head = git(r, 'rev-parse', 'HEAD').trim()
    const b = await readDiff(r, { kind: 'commit', hash: head, path: 'img.bin' })
    expect(b.ok && b.value.file?.binary).toBe(true)

    // Unchanged file in the work tree → no diff (null, not an error).
    const none = await readDiff(r, { kind: 'work', path: 'note.md', staged: false })
    expect(none.ok && none.value.file).toBeNull()

    const big = tmp()
    git(big, 'init', '-q', '-b', 'main')
    writeFileSync(join(big, 'big.txt'), 'x'.repeat(100) + '\n')
    git(big, 'add', '.')
    git(big, 'commit', '-q', '-m', 'a')
    writeFileSync(join(big, 'big.txt'), Array.from({ length: 70_000 }, (_, i) => `line ${i} ${'y'.repeat(60)}`).join('\n'))
    const t = await readDiff(big, { kind: 'work', path: 'big.txt', staged: false })
    expect(t.ok && t.value.truncated).toBe(true)
    expect(t.ok && t.value.file!.adds).toBeGreaterThan(1000)
  })
})

describe('keepPicks — the file changed while lines were picked (0.1.12)', () => {
  const HEAD = 'diff --git a/x.ts b/x.ts\nindex 1..2 100644\n--- a/x.ts\n+++ b/x.ts\n'
  const file = (...hunks: string[]) => parseDiff(HEAD + hunks.join('\n') + '\n')[0]
  const at = (f: ReturnType<typeof file>, ...texts: string[]) => changeKeys(f).filter((k) => texts.includes(textOf(f, k)))
  const textOf = (f: ReturnType<typeof file>, k: string) => {
    const [h, i] = k.split(':').map(Number)
    return f.hunks[h].lines[i].text
  }
  const was = file('@@ -1,4 +1,5 @@\n l1\n l2\n+debug\n l3\n l4')

  it('a new line above: the pick goes with its line, not with its place', () => {
    const now = file('@@ -1,4 +1,6 @@\n l1\n l2\n+IMPORTANT\n+debug\n l3\n l4')
    expect(keepPicks(was, at(was, 'debug'), now).map((k) => textOf(now, k))).toEqual(['debug'])
  })

  it('a new hunk above and one below: still the same line', () => {
    const old = file('@@ -20,3 +20,4 @@\n a\n+debug\n b\n c')
    const now = file('@@ -1,3 +1,4 @@\n x\n+top\n y\n z', '@@ -20,3 +21,4 @@\n a\n+debug\n b\n c', '@@ -40,3 +42,4 @@\n p\n+end\n q\n r')
    expect(keepPicks(old, at(old, 'debug'), now)).toEqual(['1:1'])
  })

  it('the picked line itself was edited or taken away: it is not picked any more', () => {
    expect(keepPicks(was, at(was, 'debug'), file('@@ -1,4 +1,5 @@\n l1\n l2\n+debug 2\n l3\n l4'))).toEqual([])
    expect(keepPicks(was, at(was, 'debug'), file('@@ -1,4 +1,4 @@\n l1\n l2\n-l3\n+other\n l4'))).toEqual([])
    expect(keepPicks(was, at(was, 'debug'), null)).toEqual([])
  })

  it('the same words in another place are another line', () => {
    const two = file('@@ -1,3 +1,4 @@\n {\n+  log()\n }\n ', '@@ -30,3 +31,4 @@\n {\n+  log()\n }\n ')
    const second = file('@@ -30,3 +30,4 @@\n {\n+  log()\n }\n ')
    expect(keepPicks(two, ['0:1'], second)).toEqual([])
    expect(keepPicks(two, ['1:1'], second)).toEqual(['0:1'])
  })

  it('nothing changed: nothing changes', () => {
    expect(keepPicks(was, at(was, 'debug'), was)).toEqual(at(was, 'debug'))
  })
})
