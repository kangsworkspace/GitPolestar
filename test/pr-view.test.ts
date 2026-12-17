// PR 목록 거르기 · 보기 · 하기 · 끌어 놓기 (GitKraken 결, 12-16) — ⛔ only the fake gh, never the real one.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { blocks, inlines } from '../src/shared/md'
import { formatCommand } from '../src/shared/gitParse'
import {
  allChecks, dropRemote, filterPrs, headName, parseChecks, parsePrList, parsePrRules, parsePrView, prActArgs, prByBranch, prCreateArgs, prNumber, prPair, prTone, suggestBase, templatePaths, unpushed
} from '../src/shared/pr'
import { actPr, readPr, readPrChoices, readPrDiff, readPrRules } from '../src/main/prView'
import { createPr } from '../src/main/gh'
import { Hub } from '../src/main/git/hub'
import { fakeGh, type FakeGh } from './helpers/fakeGh'

const pr = (x: object) => ({ number: 1, title: 'a', headRefName: 'x', baseRefName: 'main', url: 'u', ...x })
const one = (x: object) => parsePrList(JSON.stringify([pr(x)]))[0]
const draft = { title: 'a', body: 'b', base: 'main', head: 'x', draft: false }

describe('which base · which remote', () => {
  const r = (name: string, target = 'x') => ({ kind: 'remote', name, target })

  it('the default branch of the repository comes before a branch that is called main', () => {
    const refs = { remotes: ['origin'], refs: [r('origin/main'), r('origin/develop'), r('origin/feature/a')] }
    expect(suggestBase({ ...refs, defaults: { origin: 'develop' } }, 'feature/a')).toBe('develop')
    expect(suggestBase(refs, 'feature/a')).toBe('main')
    // Not into itself, and not into one that is gone.
    expect(suggestBase({ ...refs, defaults: { origin: 'develop' } }, 'develop')).toBe('main')
    expect(suggestBase({ ...refs, defaults: { origin: 'old' } }, 'feature/a')).toBe('main')
    // A fork beside the repository: gh makes the PR in upstream.
    expect(suggestBase({ remotes: ['origin', 'upstream'], refs: [...refs.refs, r('upstream/develop')], defaults: { origin: 'main', upstream: 'develop' } }, 'feature/a')).toBe('develop')
    expect(suggestBase(undefined, 'a')).toBe('')
  })

  it('a merged branch is deleted only where the PR is; not sure = not offered', () => {
    const p = { head: 'fix', headOid: 'new' }
    expect(dropRemote({ remotes: ['origin'], refs: [r('origin/fix', 'old')] }, p)).toBe('origin')
    expect(dropRemote({ remotes: ['origin', 'upstream'], refs: [r('origin/fix', 'old'), r('upstream/fix', 'new')] }, p)).toBe('upstream')
    expect(dropRemote({ remotes: ['origin', 'upstream'], refs: [r('origin/fix', 'new'), r('upstream/fix', 'new')] }, p)).toBeUndefined()
    expect(dropRemote({ remotes: ['origin'], refs: [r('origin/feature/fix')] }, p)).toBeUndefined()
  })
})

describe('reading the list', () => {
  it('checks: the later run of the same name counts; failed beats running beats passed', () => {
    const run = (name: string, status: string, conclusion: string, startedAt: string) => ({ name, status, conclusion, startedAt })
    const list = parseChecks([run('test', 'COMPLETED', 'FAILURE', '2026-01-01'), run('test', 'COMPLETED', 'SUCCESS', '2026-01-02'), { context: 'legacy', state: 'PENDING' }])
    expect(list.map((c) => [c.name, c.state])).toEqual([['test', 'pass'], ['legacy', 'pending']])
    expect(allChecks(list)).toBe('pending')
    expect(allChecks(parseChecks([run('a', 'COMPLETED', 'SKIPPED', '')]))).toBe('pass')
    expect(allChecks([])).toBeUndefined()
    expect(allChecks(parseChecks([run('a', 'COMPLETED', 'CANCELLED', ''), run('b', 'QUEUED', '', '')]))).toBe('fail')
  })

  it('review: what GitHub decides, else the last review of each person', () => {
    expect(one({ reviewDecision: 'APPROVED' }).review).toBe('approved')
    expect(one({ reviewDecision: '', latestReviews: [{ state: 'APPROVED' }] }).review).toBe('approved')
    expect(one({ reviewDecision: '', latestReviews: [{ state: 'APPROVED' }, { state: 'CHANGES_REQUESTED' }] }).review).toBe('changes')
    expect(one({ reviewRequests: [{ login: 'jun' }] }).review).toBe('required')
    expect(one({}).review).toBeUndefined()
  })

  it('one tone for a label: in the way · ready · waiting · draft', () => {
    expect(prTone({ draft: false, checks: 'fail', review: 'approved' })).toBe('bad')
    expect(prTone({ draft: false, checks: 'pass', review: 'approved' })).toBe('ok')
    expect(prTone({ draft: false, checks: 'pending', review: 'approved' })).toBe('wait')
    expect(prTone({ draft: true })).toBe('draft')
  })

  it("a fork's branch is not ours, even with the same name", () => {
    expect(headName(one({ isCrossRepository: true, headRefName: 'main', headRepositoryOwner: { login: 'dora' } }))).toBe('dora:main')
    expect(prByBranch([one({ isCrossRepository: true, headRefName: 'main' })]).size).toBe(0)
  })

  it('filters: mine (opened or assigned) · asked for my review · the words typed', () => {
    const prs = parsePrList(JSON.stringify([
      pr({ number: 1, author: { login: 'Mina' } }), pr({ number: 2, assignees: [{ login: 'mina' }] }),
      pr({ number: 3, title: 'Search', reviewRequests: [{ login: 'mina' }] }), pr({ number: 4, reviewRequests: [{ name: 'team' }] })
    ]))
    const n = (...a: Parameters<typeof filterPrs> extends [unknown, ...infer R] ? R : never) => filterPrs(prs, ...a).map((p) => p.number)
    expect(n('all', undefined)).toEqual([1, 2, 3, 4])
    expect(n('mine', 'mina')).toEqual([1, 2])
    expect(n('review', 'mina')).toEqual([3])
    expect(n('mine', undefined)).toEqual([])
    expect(n('all', 'mina', 'sear')).toEqual([3])
    expect(n('all', 'mina', '#4')).toEqual([4])
  })
})

describe('commands', () => {
  it('create with reviewers · assignees · labels (a comma in a label stays in it)', () => {
    expect(formatCommand(prCreateArgs({ ...draft, reviewers: ['jun'], assignees: ['mina'], labels: ['bug', 'a, b'] }), 'gh')).toContain(`--head x --reviewer jun --assignee mina --label bug --label '"a, b"'`)
  })

  it('each action; a merge is only for the commit on screen', () => {
    const head = 'a'.repeat(40)
    expect(prActArgs({ kind: 'merge', n: 4, how: 'squash', head })).toEqual(['pr', 'merge', '4', '--squash', '--match-head-commit', head])
    expect(prActArgs({ kind: 'close', n: 4 })).toEqual(['pr', 'close', '4'])
    expect(prActArgs({ kind: 'comment', n: 4, body: 'x' }, 'F')).toEqual(['pr', 'comment', '4', '--body-file', 'F'])
    expect(prActArgs({ kind: 'review', n: 4, verdict: 'approve', body: ' ' }, 'F')).toEqual(['pr', 'review', '4', '--approve'])
    expect(prActArgs({ kind: 'review', n: 4, verdict: 'changes', body: 'x' }, 'F')).toEqual(['pr', 'review', '4', '--request-changes', '--body-file', 'F'])
    for (const n of [0, -1, 1.5, '4 --web' as unknown as number]) expect(() => prActArgs({ kind: 'close', n })).toThrow()
    expect(() => prActArgs({ kind: 'merge', n: 4, how: 'admin' as 'merge', head })).toThrow()
  })

  it('the ways of merging the repository allows', () => {
    expect(parsePrRules('{"mergeCommitAllowed":false,"squashMergeAllowed":true,"rebaseMergeAllowed":false,"deleteBranchOnMerge":true}')).toEqual({ hows: ['squash'], autoDelete: true })
  })

  it('number of a made PR · template files, the single one first', () => {
    expect(prNumber('https://github.test/a/b/pull/43')).toBe(43)
    expect(prNumber(undefined)).toBeUndefined()
    expect(templatePaths(['.github/PULL_REQUEST_TEMPLATE/bug.md', 'src/pull_request_template.md', '.github/pull_request_template.md'])).toEqual(['.github/pull_request_template.md', '.github/PULL_REQUEST_TEMPLATE/bug.md'])
  })
})

describe('branches', () => {
  const at = (kind: string, name: string, target = '1', more = {}) => ({ kind, name, target, ...more })
  const refs = { remotes: ['origin'], refs: [at('remote', 'origin/main'), at('local', 'main'), at('remote', 'origin/x', '2'), at('local', 'x', '3', { upstream: 'origin/x', track: 'ahead 2' }), at('local', 'new', '4', { upstream: 'origin/main', track: 'ahead 1' }), at('local', 'same'), at('remote', 'origin/same')] }

  it('a drop: into a branch that is on the remote, never into itself', () => {
    const [x, main] = [at('local', 'x'), at('remote', 'origin/main')]
    expect(prPair(x, main, refs)).toEqual({ head: 'x', base: 'main' })
    expect(prPair(main, x, refs)).toEqual({ head: 'main', base: 'x' })
    expect(prPair(x, at('remote', 'origin/x'), refs)).toBeNull()
    expect(prPair(x, at('local', 'new'), refs)).toBeNull()
    expect(prPair(x, at('tag', 'v1'), refs)).toBeNull()
  })

  it('what has to be pushed first', () => {
    expect(unpushed('x', refs)).toEqual({ whole: false, n: 2 })
    expect(unpushed('new', refs)).toEqual({ whole: true, n: 0 })
    expect(unpushed('same', refs)).toBeNull()
    expect(unpushed('nowhere', refs)).toBeNull()
  })
})

describe('text of a PR', () => {
  it('headings · lists · boxes · code; notes to the author are left out', () => {
    const b = blocks('<!-- say why -->\n## What\n\none\ntwo\n\n- [x] done\n  - [ ] not\n1. first\n\n```ts\nconst a = 1\n```\n> q\n---')
    expect(b.map((x) => x.k)).toEqual(['h', 'p', 'li', 'li', 'li', 'code', 'quote', 'hr'])
    expect(b[2]).toMatchObject({ done: true, depth: 0 })
    expect(b[3]).toMatchObject({ done: false, depth: 1 })
    expect(b[5]).toEqual({ k: 'code', text: 'const a = 1' })
  })

  it('only http links become links; names with _ stay whole', () => {
    expect(inlines('[a](https://x.test) [b](javascript:alert(1))').filter((x) => x.k === 'a')).toEqual([{ k: 'a', text: 'a', href: 'https://x.test' }])
    expect(inlines('snake_case_name **b** `c_d`').map((x) => x.k)).toEqual(['text', 'b', 'text', 'code'])
  })
})

describe('main/prView with the fake gh', () => {
  let dir = ''
  let root = ''
  let gh: FakeGh
  const saved = { ...process.env }
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'tail-pr-'))
  })
  beforeEach(() => {
    rmSync(dir, { recursive: true, force: true })
    root = execFileSync(process.execPath, ['scripts/pr-repo.mjs', dir], { encoding: 'utf8' }).trim()
    gh = fakeGh(join(dir, 'gh'))
    Object.assign(process.env, gh.env)
  })
  afterAll(() => {
    for (const k of ['FAKE_GH_DIR', 'TAIL_GH', 'PATH']) process.env[k] = saved[k]
    rmSync(dir, { recursive: true, force: true })
  })
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim()

  it('reads one: text, commits, checks, and the conversation in order with comments on lines', async () => {
    const r = await readPr(root, 42)
    if (!r.ok) throw new Error(r.error)
    const d = r.value
    expect([d.state, d.files, d.commits.length, d.block, d.looking]).toEqual(['open', 3, 3, undefined, false])
    expect(d.headOid).toBe(git('rev-parse', 'feature/refund'))
    expect(d.talk.map((x) => [x.who, x.kind, x.at])).toEqual([
      ['alex', 'line', 'src/api/refund.ts:2'], ['alex', 'changes', undefined], ['jun', 'comment', undefined], ['mina', 'comment', undefined], ['alex', 'approved', undefined]
    ])
    expect(d.runs.map((c) => [c.name, c.state])).toEqual([['CI / test', 'pass'], ['CI / lint', 'pass'], ['CI / deploy', 'skip']])
    const blocks = await Promise.all([41, 40, 39].map(async (n) => ((await readPr(root, n)) as { value: { block?: string } }).value.block))
    expect(blocks).toEqual(['draft', 'rules', 'conflict'])
    expect(await readPr(root, 7)).toMatchObject({ ok: false, error: expect.stringMatching(/Could not resolve/) })
    expect((await readPr(root, '1 --web' as unknown as number)).ok).toBe(false)
  })

  it('GitHub is still looking at whether it can be merged', () => {
    expect(parsePrView(JSON.stringify(pr({ state: 'OPEN', mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }))).looking).toBe(true)
  })

  it('the diff of every file', async () => {
    const r = await readPrDiff(root, 42)
    expect(r.ok && r.value.map((f) => [f.newPath, f.status])).toEqual([['README.md', 'M'], ['src/api/reason.ts', 'A'], ['src/api/refund.ts', 'A']])
  })

  it('what the form offers; no template on the base = the one of this checkout', async () => {
    const c = await readPrChoices(root, 'main')
    expect(c.templates.map((x) => [x.name, x.text.split('\n')[0]])).toEqual([['pull_request_template', '## What']])
    expect(c.people).toEqual(['mina', 'alex', 'jun'])
    expect(c.labels[0]).toEqual({ name: 'feature', color: '1d76db' })
    expect((await readPrChoices(root, 'nowhere')).templates).toHaveLength(1)
    gh.set('people.json', 'not json')
    expect((await readPrChoices(root, 'main')).people).toEqual([])
    expect((await readPrRules(root))?.hows).toEqual(['merge', 'squash', 'rebase'])
  })

  it('merge · comment · a refusal in gh’s words · checkout', async () => {
    const hub = new Hub({ changed: () => undefined, state: () => undefined })
    const head = git('rev-parse', 'feature/refund')
    expect(await actPr(hub, root, { kind: 'comment', n: 42, body: '`a` "b" $c' })).toEqual({ ok: true, value: undefined })
    expect(gh.body()).toBe('`a` "b" $c')
    expect((await actPr(hub, root, { kind: 'merge', n: 42, how: 'merge', head })).ok).toBe(true)
    expect(gh.calls().at(-1)).toEqual(['pr', 'merge', '42', '--merge', '--match-head-commit', head])
    expect(((await readPr(root, 42)) as { value: { state: string } }).value.state).toBe('merged')
    gh.set('close-fail', 'GraphQL: Resource not accessible (closePullRequest)\n')
    expect(await actPr(hub, root, { kind: 'close', n: 40 })).toMatchObject({ ok: false, error: expect.stringMatching(/not accessible/) })
    expect((await actPr(hub, root, { kind: 'checkout', n: 39 })).ok).toBe(true)
    expect(git('branch', '--show-current')).toBe('pr-39')
  })

  it('made, but a reviewer could not be asked: it counts as made, with what gh said', async () => {
    gh.set('create-url', 'https://github.test/shop/shop-web/pull/43\n')
    gh.set('create-fail', 'could not request reviewer: ghost not found\n')
    expect(await createPr(root, draft)).toEqual({ ok: true, value: { url: 'https://github.test/shop/shop-web/pull/43', warn: 'could not request reviewer: ghost not found' } })
  })
})
