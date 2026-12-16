import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ElectronApplication, Page } from 'playwright-core'
import { git, launch, MAIN } from './helpers/electron'

// Through the built app (needs `npm run build:js`), the six motions of 2026-12-16: preview on hover ·
// fetched commits light up · the polestar flies · stage / unstage slides · diff and sidebar open and close ·
// 새로고침 turns — and with 「줄이기」 none of them. Writes go to a throwaway repository and a bare origin.
// TAIL_SHOTS=<dir> keeps screenshots, TAIL_THEME=<id> the theme.

const run = existsSync(MAIN) && process.env.TAIL_E2E !== '0'

describe.skipIf(!run)('Electron flow — 움직임 여섯', () => {
  let tmp = ''
  let repo = ''
  let other = ''
  let app: ElectronApplication
  let page: Page
  const row = (text: string) => page.getByRole('option').filter({ hasText: text })
  const button = (name: string) => page.locator('.tools').getByRole('button', { name, exact: true })
  const head = () => git(repo, 'log', '-1', '--format=%s')
  const shot = async (name: string) => {
    if (process.env.TAIL_SHOTS) await page.screenshot({ path: join(process.env.TAIL_SHOTS, `${name}.png`) })
  }
  const add = (dir: string, f: string, text: string, msg: string) => {
    writeFileSync(join(dir, f), text)
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', msg)
  }
  /** Names of every animation that starts while `act` runs and the `ms` after it (CSS names · WAAPI ids). */
  const watch = async (act: () => Promise<unknown>, ms = 900): Promise<string[]> => {
    await page.evaluate(() => {
      const w = window as unknown as { __seen?: Set<string>; __watching?: boolean }
      const seen = (w.__seen = new Set())
      w.__watching = true
      const look = () => {
        for (const a of document.getAnimations()) {
          const x = a as Animation & { animationName?: string; transitionProperty?: string }
          seen.add(x.animationName ?? x.transitionProperty ?? x.id)
        }
        if (w.__watching) requestAnimationFrame(look)
      }
      look()
    })
    await act()
    await page.waitForTimeout(ms)
    return page.evaluate(() => {
      const w = window as unknown as { __seen: Set<string>; __watching?: boolean }
      w.__watching = false
      return [...w.__seen]
    })
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tail-e2e-sky-'))
    const origin = join(tmp, 'origin.git')
    repo = join(tmp, 'shop-web')
    other = join(tmp, 'other')
    git(tmp, 'init', '-q', '--bare', '-b', 'main', origin)
    git(tmp, 'init', '-q', '-b', 'main', repo)
    add(repo, 'cart.ts', 'export const a = 1\n', 'chore: start')
    for (let i = 1; i <= 5; i++) add(repo, `f${i}.ts`, `export const n = ${i}\n`, `feat: step ${i}`)
    git(repo, 'remote', 'add', 'origin', origin)
    git(repo, 'push', '-q', '-u', 'origin', 'main')
    git(repo, 'switch', '-q', '-c', 'feature/mail', 'HEAD~4')
    add(repo, 'mail.ts', 'export const m = 1\n', 'feat: mail')
    git(repo, 'switch', '-q', 'main')
    git(tmp, 'clone', '-q', origin, other)
    const profile = join(tmp, 'profile')
    mkdirSync(profile, { recursive: true })
    writeFileSync(
      join(profile, 'settings.json'),
      JSON.stringify({ openTabs: [repo], activeTab: repo, autoFetchMinutes: 0, motion: 'on', ...(process.env.TAIL_THEME ? { theme: process.env.TAIL_THEME } : {}) })
    )
    ;({ app, page } = await launch(profile))
    await row('feat: mail').waitFor({ timeout: 20000 })
  }, 60000)

  afterAll(async () => {
    await app?.close().catch(() => undefined)
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('checkout: the polestar flies to the other row, and is gone when it has landed', async () => {
    const flew = watch(() => row('feat: mail').locator('.mt').dblclick(), 1500)
    await page.locator('.flight .fly').waitFor({ timeout: 10000 })
    await shot('flight')
    const from = (await page.locator('.flight .fly').boundingBox())!
    expect(from.width).toBeGreaterThan(0)
    expect(await flew).toContain('pole-fly')
    await page.locator('.flight').waitFor({ state: 'detached', timeout: 3000 })
    expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('feature/mail')
    await row('feat: step 5').locator('.mt').dblclick()
    await expect.poll(() => row('feat: step 5').locator('.pole').count(), { timeout: 10000 }).toBe(1)
  })

  it('fetch: the commits it brought light up, and nothing else does', async () => {
    for (let i = 1; i <= 4; i++) add(other, `r${i}.ts`, `export const r = ${i}\n`, `feat: remote ${i}`)
    git(other, 'push', '-q')
    const seen = watch(() => button('원격 확인 (Fetch)').click(), 2500)
    await page.locator('.row[data-born]').first().waitFor({ timeout: 10000 })
    expect(await page.locator('.row[data-born]').count()).toBe(4)
    expect(await row('feat: remote 1').getAttribute('data-born')).toBe('0')
    expect(await row('feat: remote 4').getAttribute('data-born')).toBe('3')
    await page.waitForTimeout(330)
    await shot('arrivals')
    expect(await seen).toContain('spark')
    await expect.poll(() => page.locator('.row[data-born]').count(), { timeout: 5000 }).toBe(0)
  })

  it('Pull under the pointer: label and star faintly on the fetched commit, the old ones fade; leaving ends it', async () => {
    await page.mouse.move(5, 5)
    await button('내려받기 (Pull)').hover()
    await row('feat: remote 4').locator('.chip.soon', { hasText: 'main' }).waitFor({ timeout: 5000 })
    expect(await row('feat: remote 4').locator('.soonstar').count()).toBe(1)
    expect(await page.locator('.chip.head[data-leaves]').count()).toBe(1)
    await page.waitForTimeout(250)
    await shot('preview-pull')
    expect(head()).toBe('feat: step 5')
    await page.mouse.move(5, 5)
    await expect.poll(() => page.locator('.soon, .soonstar, [data-leaves]').count()).toBe(0)
  })

  it('Pull: the star flies to what was shown', async () => {
    const flew = watch(() => button('내려받기 (Pull)').click(), 2000)
    await expect.poll(head, { timeout: 10000 }).toBe('feat: remote 4')
    expect(await flew).toContain('pole-fly')
    expect(await page.locator('.soon, .soonstar, [data-leaves]').count()).toBe(0)
  })

  const file = (name: string) => page.locator('.cpanel li', { hasText: name })
  it('stage · unstage: the row slides over from the other list', async () => {
    writeFileSync(join(repo, 'cart.ts'), 'export const a = 2\n')
    writeFileSync(join(repo, 'f1.ts'), 'export const n = 9\n')
    writeFileSync(join(repo, 'f2.ts'), 'export const n = 9\n')
    await button('새로고침 (Refresh)').click()
    await page.getByRole('button', { name: /바뀐 파일 3개/ }).click()
    await file('cart.ts').hover()
    const over = await watch(() => file('cart.ts').getByRole('button', { name: 'cart.ts 담기 (Stage)' }).click())
    expect(over).toContain('file-crosses')
    expect(over).toContain('file-closes-up')
    expect(await file('cart.ts').getAttribute('data-file')).toBe('s:cart.ts')
    await file('cart.ts').hover()
    expect(await watch(() => file('cart.ts').getByRole('button', { name: 'cart.ts 빼기 (Unstage)' }).click())).toContain('file-crosses')
    await file('cart.ts').hover()
    await file('cart.ts').getByRole('button', { name: 'cart.ts 담기 (Stage)' }).click()
    await expect.poll(() => file('cart.ts').getAttribute('data-file')).toBe('s:cart.ts')
  })

  it('Commit under the pointer: the message and the label on the top row; after it nothing is left over', async () => {
    await page.locator('#commit-summary').fill('fix: cart total')
    const go = page.locator('.cpanel .btn.pri')
    await go.hover()
    const wip = page.locator('.row.wip')
    await wip.locator('.mt.soon', { hasText: 'fix: cart total' }).waitFor({ timeout: 5000 })
    expect(await wip.locator('.mt').allInnerTexts()).toEqual(['fix: cart total', '작업 중 · 파일 2개'])
    await page.waitForTimeout(250)
    await shot('preview-commit')
    await go.click()
    await expect.poll(head, { timeout: 10000 }).toBe('fix: cart total')
    await row('fix: cart total').locator('.chip.head').waitFor({ timeout: 10000 })
    expect(await page.locator('.soon, .soonstar, [data-leaves]').count()).toBe(0)
  })

  it('Push under the pointer: the remote label comes up to HEAD', async () => {
    await button('올리기 (Push)').hover()
    await row('fix: cart total').locator('.chip.soon', { hasText: 'origin/main' }).waitFor({ timeout: 5000 })
    expect(await row('feat: remote 4').locator('.chip.rm[data-leaves]').count()).toBe(1)
    await page.waitForTimeout(250)
    await shot('preview-push')
    await page.mouse.move(5, 5)
  })

  it('the diff unfolds and folds; the sidebar glides; 새로고침 turns once', async () => {
    expect(await watch(() => file('f1.ts').click(), 400)).toContain('slot-open')
    const shut = watch(() => file('f1.ts').click(), 400)
    expect(await shut).toContain('slot-shut')
    expect(await page.locator('.diffv').count()).toBe(0)

    const edge = page.getByRole('separator', { name: '사이드바 너비' })
    const wide = (await page.locator('.sb').boundingBox())!.width
    expect(await watch(() => edge.dblclick(), 450)).toContain('grid-template-columns')
    expect((await page.locator('.sb').boundingBox())!.width).toBe(48)
    await edge.dblclick()
    await expect.poll(async () => Math.round((await page.locator('.sb').boundingBox())!.width)).toBe(Math.round(wide))

    expect(await watch(() => button('새로고침 (Refresh)').click(), 200)).toContain('one-turn')
  })

  it('the diff in the middle fades over the graph that is back', async () => {
    await file('f1.ts').click()
    await page.locator('.detail .diffv').getByRole('button', { name: /넓게/ }).click()
    await page.locator('.dwide .diffv').waitFor({ timeout: 5000 })
    const seen = watch(() => file('f1.ts').click(), 400)
    await page.getByRole('listbox').waitFor({ timeout: 5000 })
    expect(await seen).toContain('wide-out')
    expect(await page.locator('.dleave').count()).toBe(0)
  })

  it('「줄이기」: nothing moves; the preview is still there', async () => {
    await page.evaluate(() => (document.documentElement.dataset.motion = 'reduce'))
    const seen = await watch(async () => {
      await file('f1.ts').hover()
      await file('f1.ts').getByRole('button', { name: 'f1.ts 담기 (Stage)' }).click()
      await expect.poll(() => file('f1.ts').getAttribute('data-file')).toBe('s:f1.ts')
      await file('f1.ts').click()
      await page.locator('.diffv').waitFor()
      await file('f1.ts').click()
      await page.locator('.diffv').waitFor({ state: 'detached' })
      await page.locator('.body > .split').first().dblclick()
      await button('새로고침 (Refresh)').click()
      await button('올리기 (Push)').hover()
      await page.locator('.chip.soon').waitFor()
      await page.waitForTimeout(800) // right after its own write the app doesn't listen to .git (watch.ts settleMs)
      git(repo, 'stash', '-q')
      git(repo, 'switch', '-q', 'feature/mail')
      await row('feat: mail').locator('.pole').waitFor({ timeout: 10000 })
    }, 600)
    const ours = ['pole-fly', 'pole-trail', 'spark', 'fx-born', 'born-words', 'file-crosses', 'file-closes-up', 'slot-open', 'slot-shut', 'wide-in', 'wide-out', 'grid-template-columns', 'soon-in', 'one-turn']
    expect(seen.filter((x) => ours.includes(x))).toEqual([])
    expect(await page.locator('.flight').count()).toBe(0)
  })
})
