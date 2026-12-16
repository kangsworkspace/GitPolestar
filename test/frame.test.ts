// 창 틀 (12-15): tab order · cycling · closing · overflow · ⌘⇧T · zoom · shortcut rows · PR state · open failures.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import {
  accelLabel,
  afterClose,
  cycleTab,
  folderFromUrl,
  looksCloneable,
  moveTab,
  nextHiddenTabs,
  nextZoom,
  prStatus,
  pushClosed,
  shortcutRows,
  visibleTabs,
  zoomPercent
} from '../src/shared/frame'
import { openFailCode } from '../src/shared/openFail'
import { checkRepos, resolveRepo } from '../src/main/git/repo'

describe('tab strip', () => {
  const o = ['/a', '/b', '/c', '/d']
  it('drag one tab onto another moves it there', () => {
    expect(moveTab(o, '/a', '/c')).toEqual(['/b', '/c', '/a', '/d'])
    expect(moveTab(o, '/d', '/a')).toEqual(['/d', '/a', '/b', '/c'])
    expect(moveTab(o, '/a', '/a')).toBe(o)
    expect(moveTab(o, '/x', '/a')).toBe(o)
  })

  it('⌘⇧[ ⌘⇧] wrap around; the 새 탭 screen is last while it shows', () => {
    expect(cycleTab(o, '/a', 1)).toBe('/b')
    expect(cycleTab(o, '/d', 1)).toBe('/a')
    expect(cycleTab(o, '/a', -1)).toBe('/d')
    expect(cycleTab(o, null, -1)).toBe('/d')
    expect(cycleTab(o, null, 1)).toBe('/a')
    expect(cycleTab(o, '/d', 1)).not.toBeNull()
    expect(cycleTab([], null, 1)).toBeNull()
  })

  it('closing: the right neighbour takes the place, else the left, the last one → 새 탭', () => {
    expect(afterClose(o, '/b', '/b')).toBe('/c')
    expect(afterClose(o, '/d', '/d')).toBe('/c')
    expect(afterClose(o, '/b', '/a')).toBe('/a')
    expect(afterClose(['/a'], '/a', '/a')).toBeNull()
  })

  it('⌘⇧T stack: newest first, no doubles, capped', () => {
    let st: string[] = []
    st = pushClosed(st, '/a')
    st = pushClosed(st, '/b')
    st = pushClosed(st, '/a')
    expect(st).toEqual(['/a', '/b'])
    for (let i = 0; i < 30; i++) st = pushClosed(st, `/r${i}`)
    expect(st).toHaveLength(20)
  })

  it('overflow: the last tabs leave first, never the active one; at least one stays', () => {
    expect(visibleTabs(o, '/a', 0)).toEqual(o)
    expect(visibleTabs(o, '/a', 2)).toEqual(['/a', '/b'])
    expect(visibleTabs(o, '/d', 2)).toEqual(['/a', '/d'])
    expect(visibleTabs(o, null, 3)).toEqual(['/a'])
    expect(nextHiddenTabs(0, true, 4)).toBe(1)
    expect(nextHiddenTabs(3, true, 4)).toBe(3)
    expect(nextHiddenTabs(2, false, 4)).toBe(2)
  })
})

describe('zoom', () => {
  it('steps like a browser, 0 = 100%', () => {
    expect(nextZoom(undefined, 1)).toBe(1.1)
    expect(nextZoom(1, -1)).toBe(0.9)
    expect(nextZoom(1.5, 1)).toBe(1.5)
    expect(nextZoom(0.67, -1)).toBe(0.67)
    expect(nextZoom(1.25, 0)).toBe(1)
    expect(nextZoom(1.05, -1)).toBe(1)
    expect(zoomPercent(1.1)).toBe('110%')
    expect(zoomPercent(undefined)).toBe('100%')
  })
})

describe('단축키 sheet = the menu bar', () => {
  it('accelerators in Mac glyphs and order', () => {
    expect(accelLabel('Alt+CmdOrCtrl+F')).toBe('⌥⌘F')
    expect(accelLabel('Shift+CmdOrCtrl+T')).toBe('⇧⌘T')
    expect(accelLabel('CmdOrCtrl+Shift+L')).toBe('⇧⌘L')
    expect(accelLabel('Alt+CmdOrCtrl+Down')).toBe('⌥⌘↓')
    expect(accelLabel('CmdOrCtrl+Plus')).toBe('⌘+')
    expect(accelLabel('CmdOrCtrl+,')).toBe('⌘,')
    expect(accelLabel('Shift+CmdOrCtrl+]')).toBe('⇧⌘]')
  })

  it('rows from menus: submenus flattened, hidden 탭 n folded into one row, no accelerator = left out', () => {
    const rows = shortcutRows([
      { label: '파일', submenu: [{ label: '새 탭', accelerator: 'CmdOrCtrl+T' }, { label: 'Quit', role: 'quit', accelerator: 'CmdOrCtrl+Q' }, { type: 'separator' }, { label: '최근 저장소', submenu: [{ label: '~/x' }] }] },
      {
        label: '보기',
        submenu: {
          items: [
            { label: '확대', accelerator: 'CmdOrCtrl+Plus' },
            { label: '확대', accelerator: 'CmdOrCtrl+=', visible: false },
            ...Array.from({ length: 9 }, (_, i) => ({ id: `tab-${i + 1}`, label: `탭 ${i + 1}`, accelerator: `CmdOrCtrl+${i + 1}`, visible: false }))
          ]
        }
      }
    ])
    expect(rows).toEqual([
      { menu: '파일', label: '새 탭', keys: '⌘T' },
      { menu: '보기', label: '확대', keys: '⌘+' },
      { menu: '보기', label: '탭 1–9', keys: '⌘1–⌘9' }
    ])
  })
})

describe('status bar values', () => {
  it('PR state', () => {
    expect(prStatus({ kind: 'ok' }, 2)).toEqual({ text: 'PR 2', act: 'pr' })
    expect(prStatus({ kind: 'ok' }, 0)).toEqual({ text: 'PR 없음', act: 'pr' })
    expect(prStatus({ kind: 'login' }, 0)).toEqual({ text: 'GitHub 로그인', act: 'login' })
    expect(prStatus({ kind: 'missing' }, 0)?.text).toBe('gh 없음')
    expect(prStatus({ kind: 'none' }, 0)).toBeNull()
    expect(prStatus(undefined, 0)).toBeNull()
  })
})

describe('복제 by URL', () => {
  it('folder name and what counts as a URL', () => {
    expect(folderFromUrl('https://github.com/mina/shop-web.git')).toBe('shop-web')
    expect(folderFromUrl('https://github.com/mina/shop-web/')).toBe('shop-web')
    expect(folderFromUrl('git@github.com:mina/shop-web.git')).toBe('shop-web')
    expect(looksCloneable('git@github.com:mina/shop-web.git')).toBe(true)
    expect(looksCloneable('https://github.com/mina/shop-web')).toBe(true)
    expect(looksCloneable('shop-web')).toBe(false)
    expect(looksCloneable('rm -rf /')).toBe(false)
  })
})

// 결정 2026-12-15: 저장소 아닌 폴더를 열면 아무 반응이 없던 버그. Every way in goes through resolveRepo.
describe('opening a folder never fails silently', () => {
  const T = mkdtempSync(join(tmpdir(), 'gp-frame-'))
  afterAll(() => rmSync(T, { recursive: true, force: true }))
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } })
  const plain = join(T, 'GitPolestar')
  mkdirSync(plain)
  writeFileSync(join(plain, 'package.json'), '{}')
  const repo = join(T, 'shop-web')
  mkdirSync(join(repo, 'src', 'api'), { recursive: true })
  git(repo, 'init', '-q')

  it('not a repository → code not-repo + a fragment, never a sentence', async () => {
    const r = await resolveRepo(plain)
    expect(r).toMatchObject({ ok: false, code: 'not-repo', error: 'git 저장소 아님 · GitPolestar' })
  })

  it('a sub-folder names the repository above it and itself; the top level and the .git folder opens its repository', async () => {
    const r = await resolveRepo(join(repo, 'src', 'api'))
    expect(r).toMatchObject({ ok: true, value: { name: 'shop-web', inside: 'src/api' } })
    const top = await resolveRepo(repo)
    expect(top.ok && top.value.inside).toBeUndefined()
    const g = await resolveRepo(join(repo, '.git'))
    expect(g).toMatchObject({ ok: true, value: { name: 'shop-web' } })
    expect(g.ok && g.value.inside).toBeUndefined()
  })

  it('missing · a file · other git failures each say so', async () => {
    expect(await resolveRepo(join(T, 'nope'))).toMatchObject({ ok: false, code: 'missing' })
    expect(await resolveRepo(join(plain, 'package.json'))).toMatchObject({ ok: false, code: 'not-dir', error: '폴더 아님 · package.json' })
    expect(openFailCode('fatal: not a git repository (or any of the parent directories): .git')).toBe('not-repo')
    expect(openFailCode("fatal: detected dubious ownership in repository at '/x'")).toBe('git')
  })

  it('최근 목록: which paths are still repositories', async () => {
    expect(await checkRepos([repo, plain, join(T, 'nope'), join(repo, 'src')])).toEqual([true, false, false, true])
  })
})
