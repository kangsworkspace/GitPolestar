// 「GitHub에 올리기」 (결정 2026-12-15): gh repo create … --source . --push, or 「주소로 잇기」 = git remote add
// origin + push -u. Both run as one job of the repository's queue (Hub.job).
// ⛔ Tests run the fake gh only (scripts/fake-gh): `repo create` there makes a local bare repository.
import { classifyFailure, keyLine } from '../shared/gitErrors'
import { t } from '../shared/i18n'
import {
  connectPushArgs,
  createArgs,
  exposedEmails,
  fullName,
  localEmailArgs,
  nameTaken,
  ORGS_ARGS,
  parseOrgs,
  remoteAddArgs,
  type PublishDraft,
  type PublishInfo,
  type PublishResult
} from '../shared/publish'
import { ruleBlock } from '../shared/rules'
import type { RepoRules } from '../shared/types'
import { findGh, ghState, runGh } from './gh'
import type { Hub } from './git/hub'
import { GIT_ENV, newCommandId, report, runGit } from './git/runGit'

const undoOff = (): string => t('undo.off.push')

/** Where it can go and which addresses the commits carry. Never fails: a part that can't be read is empty. */
export async function publishInfo(root: string): Promise<PublishInfo> {
  const [log, count, orgs] = await Promise.all([
    runGit(root, ['log', '--format=%ae%n%ce', 'HEAD'], { quiet: true }),
    runGit(root, ['rev-list', '--count', 'HEAD'], { quiet: true }),
    findGh() ? runGh(root, ORGS_ARGS, { quiet: true }) : null
  ])
  let names: string[] = []
  try {
    if (orgs?.code === 0) names = parseOrgs(orgs.stdout)
  } catch {
    /* no organizations to offer */
  }
  return { orgs: names, emails: log.code === 0 ? exposedEmails(log.stdout) : [], commits: count.code === 0 ? Number(count.stdout.trim()) || 0 : 0 }
}

/** The branch that goes up, or why nothing can. */
async function ready(root: string, rules: RepoRules | undefined, shown: string[], tool?: 'gh'): Promise<{ branch: string } | Extract<PublishResult, { ok: false }>> {
  const branch = (await runGit(root, ['symbolic-ref', '-q', '--short', 'HEAD'], { quiet: true })).stdout.trim()
  if (!branch) return { ok: false, error: t('common.detached') }
  if ((await runGit(root, ['rev-parse', '-q', '--verify', 'HEAD'], { quiet: true })).code !== 0) return { ok: false, error: t('common.noCommits'), why: 'commit' }
  const remotes = (await runGit(root, ['remote'], { quiet: true })).stdout.trim()
  if (remotes) return { ok: false, error: t('publish.err.hasRemote') }
  const block = ruleBlock({ kind: 'push', remote: 'origin', branch, setUpstream: true }, rules)
  if (block) {
    report({ id: newCommandId(), repo: root, args: shown, code: null, ms: 0, startedAt: Date.now(), blocked: block, write: true, ...(tool ? { tool } : {}) })
    return { ok: false, error: t('err.blocked', { why: block }) }
  }
  return { branch }
}

const hasOrigin = async (root: string) => (await runGit(root, ['remote', 'get-url', 'origin'], { quiet: true })).code === 0

export async function publish(hub: Hub, root: string, d: PublishDraft, rules?: RepoRules): Promise<PublishResult> {
  let args: string[]
  try {
    args = createArgs(d)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  const state = await ghState(root)
  if (state.kind !== 'ok') return { ok: false, error: state.kind === 'missing' ? t('err.noGh') : t('publish.err.login'), why: 'login' }
  return hub.job<PublishResult>(
    root,
    t('publish.job', { name: fullName(d) }),
    async ({ signal }) => {
      const r0 = await ready(root, rules, args, 'gh')
      if ('ok' in r0) return r0
      const r = await runGh(root, args, { write: true, timeoutMs: 0, signal, env: GIT_ENV })
      // gh makes the repository first and pushes last: origin tells how far it got.
      const there = await hasOrigin(root)
      if (there && d.localEmail) await runGit(root, localEmailArgs(d.localEmail), { write: true, timeoutMs: 10_000 })
      if (r.code === 0) return { ok: true, url: /https?:\/\/\S+/.exec(r.stdout)?.[0] }
      const out = { stderr: r.stderr, code: r.code }
      if (there) return { ok: false, error: keyLine(r.stderr) || t('err.ghExit', { code: r.code }), why: 'remote', ...out }
      if (signal.aborted) return { ok: false, error: t('publish.err.stopped'), why: 'canceled', ...out }
      if (nameTaken(r.stderr)) return { ok: false, error: t('publish.err.taken'), why: 'taken', ...out }
      return { ok: false, error: keyLine(r.stderr) || t('err.ghExit', { code: r.code }), ...out }
    },
    (r) => (r.ok || r.why === 'remote' ? undoOff() : null)
  )
}

/** Failures that say the address itself is right: origin stays, and the usual Push band takes over. */
const KEEP = new Set(['behind', 'protected', 'remote-rejected', 'hook'])

/** 「주소로 잇기」: origin = `url`, then push -u. An address that did not work is taken out again. */
export async function connect(hub: Hub, root: string, url: string, rules?: RepoRules): Promise<PublishResult> {
  let add: string[]
  try {
    add = remoteAddArgs(url)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  return hub.job<PublishResult>(
    root,
    'push · origin',
    async ({ signal, progress }) => {
      const r0 = await ready(root, rules, add)
      if ('ok' in r0) return r0
      const a = await runGit(root, add, { write: true, timeoutMs: 10_000 })
      if (a.code !== 0) return { ok: false, error: keyLine(a.stderr) || t('err.gitExit', { code: a.code }), stderr: a.stderr, code: a.code }
      const p = await runGit(root, connectPushArgs(r0.branch), { write: true, timeoutMs: 0, signal, onStderr: progress })
      if (p.code === 0) return { ok: true }
      const f = classifyFailure(p.stderr, p.stdout, 'push')
      const out = { stderr: p.stderr, code: p.code }
      if (KEEP.has(f.kind)) return { ok: false, error: f.title, why: 'remote', ...out }
      await runGit(root, ['remote', 'remove', 'origin'], { write: true, timeoutMs: 10_000 })
      return { ok: false, error: f.title, why: f.kind === 'auth' ? 'auth' : f.kind === 'canceled' ? 'canceled' : undefined, ...out }
    },
    (r) => (r.ok || r.why === 'remote' ? undoOff() : null)
  )
}
