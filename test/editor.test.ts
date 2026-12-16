// M5 「편집기에서 열기」: which editor ($VISUAL · $EDITOR · 설정 · VS Code · 기본), how the line is
// passed, paths stay inside the repository — and a fake editor really gets the file.
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { editorArgv, insideRepo, openInEditor, pickEditor, splitCommand } from '../src/main/editor'
import { findInRepo, lastTouch, listFiles } from '../src/main/git/find'
import { cleanup, commit, git, repo, tmp } from './helpers/repo'

afterAll(cleanup)

const none = () => false
const noWhich = () => null

describe('pickEditor', () => {
  it('setting → $VISUAL → $EDITOR → VS Code → open -t', () => {
    const env = { VISUAL: 'subl -w', EDITOR: 'vim' }
    expect(pickEditor({ setting: 'zed', env, exists: none, which: noWhich })).toMatchObject({ cmd: 'zed', from: 'setting', line: 'colon' })
    expect(pickEditor({ env, exists: none, which: noWhich })).toMatchObject({ cmd: 'subl', args: [], from: 'VISUAL', name: 'Sublime Text' })
    expect(pickEditor({ env: { EDITOR: 'nvim' }, exists: none, which: noWhich })).toMatchObject({ cmd: 'nvim', terminal: true, line: 'plus' })
    expect(pickEditor({ env: {}, exists: none, which: (b) => (b === 'code' ? '/x/code' : null) })).toMatchObject({ cmd: '/x/code', from: 'vscode', line: 'goto' })
    expect(pickEditor({ env: {}, exists: (p) => p.startsWith('/Applications/Visual Studio Code.app'), which: noWhich })).toMatchObject({ from: 'vscode' })
    expect(pickEditor({ env: {}, exists: none, which: noWhich })).toMatchObject({ cmd: 'open', args: ['-t'], from: 'default' })
  })
  it('the line, per editor', () => {
    const code = pickEditor({ env: { VISUAL: 'code --wait' }, exists: none, which: noWhich })
    expect(code.args).toEqual([]) // --wait would hold a process: dropped
    expect(editorArgv(code, '/r/a.ts', 12)).toEqual(['-g', '/r/a.ts:12'])
    expect(editorArgv(pickEditor({ env: { VISUAL: 'vim' }, exists: none, which: noWhich }), '/r/a.ts', 3)).toEqual(['+3', '/r/a.ts'])
    expect(editorArgv(pickEditor({ env: {}, exists: none, which: noWhich }), '/r/a.ts', 3)).toEqual(['-t', '/r/a.ts'])
  })
  it('splits a command like a shell', () => {
    expect(splitCommand(`"/Applications/My Editor.app/bin/ed" --new-window 'a b'`)).toEqual(['/Applications/My Editor.app/bin/ed', '--new-window', 'a b'])
  })
  it('paths stay inside the repository', () => {
    expect(insideRepo('/r', 'src/a.ts')).toBe('/r/src/a.ts')
    expect(insideRepo('/r', '../etc/passwd')).toBeNull()
    expect(insideRepo('/r', '/etc/passwd')).toBeNull()
  })
})

describe('openInEditor with a fake editor', () => {
  it('runs $VISUAL with the file and line, in the repository', async () => {
    const d = repo()
    const out = join(tmp('tail-ed-'), 'got.txt')
    const fake = join(tmp('tail-ed-bin-'), 'code')
    writeFileSync(fake, `#!/bin/sh\nprintf '%s\\n' "$PWD" "$@" > '${out}'\n`)
    chmodSync(fake, 0o755)
    const r = await openInEditor(d, 'README.md', { line: 4, env: { ...process.env, VISUAL: fake } })
    expect(r).toEqual({ ok: true, editor: 'VS Code' })
    for (let i = 0; i < 50 && !existsSync(out); i++) await new Promise((res) => setTimeout(res, 50))
    const lines = readFileSync(out, 'utf8').trim().split('\n')
    expect(lines.slice(1)).toEqual(['-g', `${d}/README.md:4`])
  })
  it('a missing editor fails with its name', async () => {
    const d = repo()
    const r = await openInEditor(d, 'README.md', { env: { ...process.env, VISUAL: '/nope/editor-x' } })
    expect(r.ok).toBe(false)
  })
  it('refuses paths outside', async () => {
    expect(await openInEditor(repo(), '../x', { env: { VISUAL: 'true' } })).toEqual({ ok: false, error: '파일 없음' })
  })
})

describe('⌘K 찾기 — main side', () => {
  it('finds older commits by message and hash, lists files, and the last commit of a file', async () => {
    const d = repo()
    commit(d, 'pay.ts', 'feat: 환불 API')
    const h = git(d, 'rev-parse', 'HEAD').trim()
    commit(d, 'docs.md', 'docs: 설명')
    expect((await findInRepo(d, '환불')).map((c) => c.subject)).toEqual(['feat: 환불 API'])
    expect((await findInRepo(d, h.slice(0, 8)))[0].hash).toBe(h)
    expect(await findInRepo(d, 'x')).toEqual([]) // too short
    expect(await findInRepo(d, '[')).toEqual([]) // fixed string, not a pattern: no error
    expect((await listFiles(d)).sort()).toEqual(['README.md', 'docs.md', 'pay.ts'])
    expect(await lastTouch(d, 'pay.ts')).toBe(h)
    expect(await lastTouch(d, '--all')).toBeNull()
  })
})
