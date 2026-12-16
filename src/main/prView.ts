// One PR: reading it (보기), what can be done to it (머지 · 닫기 · 리뷰 …), and what the 만들기 form offers.
// Everything through the user's gh, like gh.ts. ⛔ Tests never run the real gh.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseDiff, type FileDiff } from '../shared/diff'
import { t } from '../shared/i18n'
import {
  hexOk, noChecksAllowed, parsePrRules, parsePrView, prActArgs, prDiffArgs, prLabelsArgs, prLinesArgs, prPeopleArgs, prRulesArgs, prViewArgs, templatePaths,
  type PrAct, type PrChoices, type PrDetail, type PrLabel, type PrRules
} from '../shared/pr'
import type { Result } from '../shared/types'
import { lastLine, runGh } from './gh'
import type { Hub } from './git/hub'
import { runGit } from './git/runGit'

const isNumber = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0

export async function readPr(root: string, n: number): Promise<Result<PrDetail>> {
  if (!isNumber(n)) return { ok: false, error: t('pr.err.number') }
  const first = async () => {
    const r = await runGh(root, prViewArgs(n))
    return r.code !== 0 && noChecksAllowed(r.stderr) ? runGh(root, prViewArgs(n, false)) : r
  }
  const [view, lines] = await Promise.all([first(), runGh(root, prLinesArgs(n), { quiet: true })])
  if (view.code !== 0) return { ok: false, error: lastLine(view) }
  try {
    return { ok: true, value: parsePrView(view.stdout, lines.code === 0 ? lines.stdout : '[]') }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** Every changed file with its diff: GitHub's own answer, so it is right for a fork or an old local copy too. */
export async function readPrDiff(root: string, n: number): Promise<Result<FileDiff[]>> {
  if (!isNumber(n)) return { ok: false, error: t('pr.err.number') }
  const r = await runGh(root, prDiffArgs(n), { timeoutMs: 60_000 })
  return r.code === 0 ? { ok: true, value: parseDiff(r.stdout) } : { ok: false, error: lastLine(r) }
}

/** Run an action. Checking a PR out changes the work folder, so that one waits in the repository's queue. */
export async function actPr(hub: Hub, root: string, a: PrAct): Promise<Result<void>> {
  let shown: string[]
  try {
    shown = prActArgs(a)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  if (a.kind === 'checkout') {
    return hub.job<Result<void>>(root, t('pr.checkout.job', { n: a.n }), async ({ signal }) => {
      const r = await runGh(root, shown, { write: true, timeoutMs: 0, signal, env: { GIT_TERMINAL_PROMPT: '0' } })
      return r.code === 0 ? { ok: true, value: undefined } : { ok: false, error: lastLine(r) }
    }, (r) => (r.ok ? t('undo.off.none') : null))
  }
  const dir = await mkdtemp(join(tmpdir(), 'tail-msg-'))
  try {
    const file = join(dir, 'pr-body.md')
    if ('body' in a) await writeFile(file, a.body)
    const r = await runGh(root, prActArgs(a, file), { shown, write: true, timeoutMs: 60_000 })
    return r.code === 0 ? { ok: true, value: undefined } : { ok: false, error: lastLine(r) }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** null = could not be read: every way of merging is offered and gh says no if it must. */
export async function readPrRules(root: string): Promise<PrRules | null> {
  const r = await runGh(root, prRulesArgs(), { quiet: true })
  try {
    return r.code === 0 ? parsePrRules(r.stdout) : null
  } catch {
    return null
  }
}

/** PR templates (from the base branch on the remote, else this checkout), people and labels. What can't be read is empty. */
export async function readPrChoices(root: string, base: string): Promise<PrChoices> {
  const list = async <T>(args: string[], pick: (x: T) => PrLabel | string | undefined) => {
    const r = await runGh(root, args, { quiet: true })
    try {
      const raw = r.code === 0 ? (JSON.parse(r.stdout || '[]') as T[]) : []
      return Array.isArray(raw) ? raw.map(pick).filter((x) => !!x) : []
    } catch {
      return []
    }
  }
  const [templates, people, labels] = await Promise.all([
    readTemplates(root, base),
    list<{ login?: string }>(prPeopleArgs(), (x) => x.login),
    list<{ name?: string; color?: string }>(prLabelsArgs(), (x) => (x.name ? { name: x.name, color: hexOk(x.color) } : undefined))
  ])
  return { templates, people: people as string[], labels: labels as PrLabel[] }
}

async function readTemplates(root: string, base: string): Promise<PrChoices['templates']> {
  const q = { quiet: true }
  const remotes = (await runGit(root, ['remote'], q)).stdout.split('\n').filter(Boolean)
  const refs = [...remotes.map((r) => `refs/remotes/${r}/${base}`), 'HEAD']
  for (const ref of refs) {
    const ls = await runGit(root, ['ls-tree', '-r', '-z', '--name-only', ref], q)
    if (ls.code !== 0) continue
    const paths = templatePaths(ls.stdout.split('\0').filter(Boolean))
    const read = await Promise.all(paths.map(async (p) => ({ name: p.split('/').pop()!.replace(/\.\w+$/, ''), text: (await runGit(root, ['show', `${ref}:${p}`], q)).stdout })))
    if (read.length) return read
  }
  return []
}
