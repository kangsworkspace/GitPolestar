// PR through gh (M4b) — ⛔ only the fake gh (scripts/fake-gh/gh) runs here, never the real one.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { baseChoices, createdUrl, ghNotice, parsePrList, prByBranch, prCreateArgs, prListArgs, prProblem } from '../src/shared/pr'
import { formatCommand } from '../src/shared/gitParse'
import { createPr, findGh, listPrs } from '../src/main/gh'
import { onCommand } from '../src/main/git/runGit'
import type { CommandRecord } from '../src/shared/types'
import { cleanup, repo } from './helpers/repo'
import { FAKE_GH, fakeGh, SAMPLE_PRS, type FakeGh } from './helpers/fakeGh'

afterAll(cleanup)

const draft = { title: 'feat: 환불 요청 API', body: '## 무엇\n환불 요청을 받는다\n\n`a` "b" $c', base: 'main', head: 'feature/refund', draft: false }

describe('pure', () => {
  it('parses gh pr list JSON and maps branches to PRs', () => {
    const prs = parsePrList(SAMPLE_PRS)
    expect(prs.map((p) => [p.number, p.head, p.base, p.draft, p.author])).toEqual([
      [42, 'feature/refund', 'main', false, 'mina'],
      [41, 'feature/coupon', 'main', true, 'alex']
    ])
    expect(prByBranch(prs).get('feature/coupon')?.number).toBe(41)
    expect(parsePrList('')).toEqual([])
    expect(() => parsePrList('{"nope"')).toThrow()
  })

  it('builds the create argv (body through a file) and checks the draft', () => {
    expect(formatCommand(prCreateArgs(draft), 'gh')).toBe("gh pr create --title 'feat: 환불 요청 API' --body-file <메시지 파일> --base main --head feature/refund")
    expect(prCreateArgs({ ...draft, draft: true }).at(-1)).toBe('--draft')
    expect(prProblem(draft)).toBeNull()
    expect(prProblem({ ...draft, title: ' ' })).toMatch(/제목/)
    expect(prProblem({ ...draft, head: '' })).toMatch(/분리된 HEAD/)
    expect(prProblem({ ...draft, base: 'feature/refund' })).toMatch(/현재 브랜치와 같음/)
    expect(prProblem({ ...draft, base: '--web' })).toMatch(/형식 오류/)
    expect(formatCommand(prListArgs(), 'gh')).toMatch(/^gh pr list --state open --limit 50 --json number,title,headRefName,\S+,statusCheckRollup$/)
    expect(baseChoices(['origin/feature/x', 'origin/develop', 'origin/main', 'origin/HEAD', 'origin/feature/refund'], 'feature/refund')).toEqual(['main', 'develop', 'feature/x'])
    expect(createdUrl('Creating pull request…\nhttps://github.test/shop/shop-web/pull/43\n')).toBe('https://github.test/shop/shop-web/pull/43')
  })

  it('one line when gh cannot', () => {
    expect(ghNotice({ kind: 'ok' })).toBeNull()
    expect(ghNotice({ kind: 'login' })).toBe('gh 로그인 필요')
    expect(ghNotice({ kind: 'missing' })).toBe('gh 없음')
  })
})

describe('main/gh with the fake gh', () => {
  let gh: FakeGh
  const saved = { ...process.env }
  const records: CommandRecord[] = []
  let off: () => void
  beforeEach(() => {
    gh = fakeGh()
    Object.assign(process.env, gh.env)
    records.length = 0
    off = onCommand((r) => records.push(r))
  })
  afterEach(() => {
    off()
    for (const k of ['FAKE_GH_DIR', 'TAIL_GH', 'PATH']) process.env[k] = saved[k]
  })

  it('finds the fake first, never the real one (TAIL_GH=none = no gh; the visual check never searches)', () => {
    expect(findGh()).toBe(FAKE_GH)
    expect(findGh({ TAIL_GH: 'none', PATH: '/opt/homebrew/bin' })).toBeNull()
    expect(findGh({ TAIL_SMOKE_OUT: '/tmp/x', PATH: '/opt/homebrew/bin:/usr/local/bin' })).toBeNull()
  })

  it('lists PRs: auth status, then pr list --json; shown on the command line as gh …', async () => {
    gh.set('prs.json', SAMPLE_PRS)
    const r = await listPrs(repo())
    expect(r.state).toEqual({ kind: 'ok' })
    expect(r.prs.map((p) => p.number)).toEqual([42, 41])
    expect(gh.calls()).toEqual([['auth', 'status'], prListArgs()])
    const shown = records.filter((x) => x.tool === 'gh')
    expect(shown.map((x) => formatCommand(x.args, x.tool))).toEqual([formatCommand(prListArgs(), 'gh')])
  })

  it('a token that may not read checks: the list without them, not an error', async () => {
    gh.set('prs.json', SAMPLE_PRS)
    gh.set('no-checks', '')
    const r = await listPrs(repo())
    expect([r.state.kind, r.prs.length]).toEqual(['ok', 2])
    expect(gh.calls().at(-1)).toEqual(prListArgs(false))
  })

  it('not logged in: one line, no pr list call', async () => {
    gh.set('auth', '1')
    const r = await listPrs(repo())
    expect(r.state.kind).toBe('login')
    expect(r.prs).toEqual([])
    expect(gh.calls()).toEqual([['auth', 'status']])
  })

  it('no gh at all', async () => {
    process.env.TAIL_GH = 'none'
    const r = await listPrs(repo())
    expect(r.state.kind).toBe('missing')
    expect(ghNotice(r.state)).toBe('gh 없음')
    expect(await createPr(repo(), draft)).toEqual({ ok: false, error: 'gh 없음' })
  })

  it('create: the args the app showed, the body through a file (removed after), the URL back', async () => {
    const r = await createPr(repo(), draft)
    expect(r).toEqual({ ok: true, value: { url: 'https://github.test/shop/shop-web/pull/43' } })
    const call = gh.calls().find((c) => c[0] === 'pr' && c[1] === 'create')!
    const file = call[call.indexOf('--body-file') + 1]
    expect(call.map((a) => (a === file ? '<메시지 파일>' : a))).toEqual(prCreateArgs(draft))
    expect(gh.body()).toBe(draft.body)
    // The command line shows the placeholder, not the temp file.
    const shown = records.find((x) => x.tool === 'gh' && x.args[1] === 'create')!
    expect(shown.args).toEqual(prCreateArgs(draft))
    const { existsSync } = await import('node:fs')
    expect(existsSync(file)).toBe(false)
  })

  it('create refused by gh: the last line of its error', async () => {
    gh.set('create-fail', 'pull request create failed: GraphQL: No commits between main and feature/refund (createPullRequest)\n')
    const r = await createPr(repo(), draft)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.error).toMatch(/No commits between/)
  })
})
