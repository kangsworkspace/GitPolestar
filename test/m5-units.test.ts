// M5 pure parts: ⌘K ranking · 툴바 넘침 · 이름표 끌어 놓기 pair · 메뉴 막대 menu and frames ·
// first-paint colour · 3분할 「편집기에서 열기」 content · main-side words without 「…습니다」.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rank, score, type FindItem } from '../src/shared/find'
import { DROP_ORDER, hiddenSlots, moreItems, nextHidden, type MoreEntry } from '../src/renderer/src/toolbarFit'
import { dropActions, dropMerges, dropPair, mergeInto, tipRefs } from '../src/shared/drop'
import { trayItems, TRAY_RECENT } from '../src/shared/tray'
import { dimBitmap, dotBitmap, trayFrame } from '../src/main/trayArt'
import { FOLLOW_DARK, FOLLOW_LIGHT, firstPaintBg, rememberBg } from '../src/shared/windowBg'
import { DARK_THEME_ID, LIGHT_THEME_ID, THEMES } from '../src/renderer/src/theme'
import { hasMarkers, withMarkers, withPicks, type ChunkPick, type ThreeWay } from '../src/shared/conflict'
import { attentionOf } from '../src/shared/attention'

describe('⌘K 찾기 — rank', () => {
  const items: FindItem[] = [
    { kind: 'command', id: 'fetch', text: 'Fetch' },
    { kind: 'command', id: 'pr', text: 'PR 만들기…' },
    { kind: 'branch', id: 'local:feature/refund', text: 'feature/refund', hash: 'a'.repeat(40) },
    { kind: 'branch', id: 'local:main', text: 'main', hash: 'b'.repeat(40) },
    { kind: 'commit', id: 'c1', text: 'feat: 환불 API', hash: 'c0ffee1234' + '0'.repeat(30) },
    { kind: 'commit', id: 'c2', text: 'fix: 결제 금액', hash: 'deadbeef00' + '0'.repeat(30) },
    { kind: 'file', id: 'src/pay/refund.ts', text: 'src/pay/refund.ts' },
    { kind: 'file', id: 'src/toolbar.ts', text: 'src/toolbar.ts' }
  ]
  it('empty query: commands only', () => {
    expect(rank('', items).map((i) => i.kind)).toEqual(['command', 'command'])
  })
  it('one field finds branches, commit messages, hashes and files', () => {
    const r = rank('refund', items)
    expect(r.map((i) => i.id)).toEqual(['local:feature/refund', 'src/pay/refund.ts'])
    expect(rank('환불', items).map((i) => i.id)).toEqual(['c1'])
    expect(rank('c0ffee', items).map((i) => i.id)).toEqual(['c1'])
    expect(rank('dead', items).map((i) => i.id)).toEqual(['c2'])
  })
  it('files match letters in order; commands come first', () => {
    expect(rank('stb', items).map((i) => i.id)).toEqual(['src/toolbar.ts'])
    expect(rank('fe', items)[0]).toMatchObject({ kind: 'command', id: 'fetch' })
  })
  it('prefix beats substring, case ignored', () => {
    expect(score('MA', 'main')).toBeGreaterThan(score('ma', 'feature/ma-x'))
    expect(score('x', 'main')).toBe(0)
  })
  it('caps each group', () => {
    const many: FindItem[] = Array.from({ length: 30 }, (_, i) => ({ kind: 'commit', id: `h${i}`, text: `fix: 결제 ${i}`, hash: `${i}`.padStart(40, '0') }))
    expect(rank('결제', many)).toHaveLength(8)
  })
})

describe('툴바 넘침', () => {
  it('Undo · Fetch · Pull · Push never move into 「…」', () => {
    for (const s of ['undo', 'fetch', 'pull', 'push']) expect(DROP_ORDER as string[]).not.toContain(s)
    expect(DROP_ORDER[0]).toBe('reload')
  })
  it('hides one more while the row is too wide, up to all six', () => {
    let n = 0
    for (let i = 0; i < 10; i++) n = nextHidden(n, true)
    expect(n).toBe(DROP_ORDER.length)
    expect(nextHidden(2, false)).toBe(2)
    expect([...hiddenSlots(2)]).toEqual(['reload', 'pr'])
  })
  it('「…」 lists the hidden ones in toolbar order, with their shortcut', () => {
    const all: MoreEntry[] = [
      { slot: 'branch', label: 'Branch', accel: 'CmdOrCtrl+B', enabled: true },
      { slot: 'pr', label: 'PR 만들기…', enabled: true },
      { slot: 'reload', label: '새로고침', accel: 'CmdOrCtrl+R', enabled: true },
      { slot: 'terminal', label: '터미널', enabled: true }
    ]
    expect(moreItems(hiddenSlots(3), all).map((m) => m.label)).toEqual(['PR 만들기…', '새로고침', '터미널'])
  })
})

describe('이름표 끌어 놓기', () => {
  it('one side must be the branch you are on', () => {
    const head = { kind: 'head' as const, name: 'feature/refund', head: true }
    const main = { kind: 'local' as const, name: 'main' }
    expect(dropPair(main, head, 'feature/refund')).toEqual({ head: 'feature/refund', other: 'main' })
    expect(dropPair(head, main, 'feature/refund')).toEqual({ head: 'feature/refund', other: 'main' })
    expect(dropPair({ kind: 'remote', name: 'origin/main' }, head, 'feature/refund')).toEqual({ head: 'feature/refund', other: 'origin/main' })
    expect(dropPair(main, { kind: 'local', name: 'x' }, 'feature/refund')).toBeNull()
    expect(dropPair(main, main, 'main')).toBeNull()
    expect(dropPair({ kind: 'tag', name: 'v1' }, head, 'feature/refund')).toBeNull()
    expect(dropPair(main, head, undefined)).toBeNull()
  })
  it('Merge brings the other in; Rebase moves the current branch onto it', () => {
    expect(dropActions({ head: 'feature/refund', other: 'main' })).toEqual({
      merge: { kind: 'merge', name: 'main', into: 'feature/refund' },
      rebase: { kind: 'rebase', onto: 'main', branch: 'feature/refund' }
    })
  })
})

describe('드래그로 병합 — the dragged branch goes into the one it is dropped on', () => {
  const head = { kind: 'local' as const, name: 'main', head: true }
  const a = { kind: 'local' as const, name: 'feature/a' }
  const b = { kind: 'local' as const, name: 'feature/b' }
  it('onto a branch that is not checked out: switch to it, then merge', () => {
    expect(mergeInto(a, b, 'main')).toEqual({ head: 'feature/b', other: 'feature/a', switch: true })
    expect(mergeInto({ kind: 'remote', name: 'origin/a' }, b, 'main')).toEqual({ head: 'feature/b', other: 'origin/a', switch: true })
    expect(mergeInto(a, b, undefined)).toEqual({ head: 'feature/b', other: 'feature/a', switch: true })
  })
  it('never into a remote branch, a tag, itself, or from a detached HEAD', () => {
    expect(mergeInto(a, { kind: 'remote', name: 'origin/b' }, 'main')).toBeNull()
    expect(mergeInto(a, { kind: 'tag', name: 'v1' }, 'main')).toBeNull()
    expect(mergeInto({ kind: 'tag', name: 'v1' }, b, 'main')).toBeNull()
    expect(mergeInto(b, b, 'main')).toBeNull()
    expect(mergeInto({ kind: 'head', name: 'HEAD', head: true }, b, undefined)).toBeNull()
  })
  it('the way it was dragged comes first; the current branch can also stay where it is', () => {
    expect(dropMerges(a, head, 'main')).toEqual([{ head: 'main', other: 'feature/a' }])
    expect(dropMerges(a, b, 'main')).toEqual([{ head: 'feature/b', other: 'feature/a', switch: true }])
    expect(dropMerges(head, a, 'main')).toEqual([
      { head: 'feature/a', other: 'main', switch: true },
      { head: 'main', other: 'feature/a' }
    ])
    expect(dropMerges(head, { kind: 'remote', name: 'origin/a' }, 'main')).toEqual([{ head: 'main', other: 'origin/a' }])
  })
  it('a star stands for its branches: the current one, then local, then remote; tags never', () => {
    const r = [{ kind: 'tag' as const, name: 'v1' }, { kind: 'remote' as const, name: 'origin/a' }, a, head]
    expect(tipRefs(r).map((x) => x.name)).toEqual(['main', 'feature/a', 'origin/a'])
    expect(tipRefs([{ kind: 'tag', name: 'v1' }])).toEqual([])
  })
})

describe('메뉴 막대 (Tray)', () => {
  it('menu: 최근 저장소 · Fetch · 앱 열기 · 종료', () => {
    const items = trayItems({ recent: ['/w/shop-web', '/w/admin'], open: ['/w/shop-web'], busy: false, alert: null }, 'GitPolestar')
    const labels = items.map((i) => ('separator' in i ? '—' : i.label))
    expect(labels).toEqual(['shop-web', 'admin', '—', '원격 확인 (Fetch)', '—', 'GitPolestar 열기', '종료'])
  })
  it('Fetch is off with nothing open or while busy; at most 5 recent; the alert comes first', () => {
    const off = trayItems({ recent: [], open: [], busy: false, alert: null }, 'G').find((i) => !('separator' in i) && i.id === 'fetch')
    expect(off && !('separator' in off) && off.enabled).toBe(false)
    const many = trayItems({ recent: Array.from({ length: 9 }, (_, i) => `/r/${i}`), open: ['/a', '/b'], busy: false, alert: 'conflict' }, 'G')
    expect(many.filter((i) => !('separator' in i) && i.id.startsWith('recent:'))).toHaveLength(TRAY_RECENT)
    expect(!('separator' in many[0]) && many[0].label).toBe('충돌로 멈춤')
    expect(many.some((i) => !('separator' in i) && i.label === '원격 확인 (Fetch) · 2개')).toBe(true)
  })
  it('frames: blink while busy, a dot when something stopped', () => {
    expect(trayFrame({ busy: false, alert: false, blink: true })).toBe('plain')
    expect(trayFrame({ busy: true, alert: false, blink: true })).toBe('dim')
    expect(trayFrame({ busy: true, alert: false, blink: false })).toBe('plain')
    expect(trayFrame({ busy: false, alert: true, blink: true })).toBe('dot')
    expect(trayFrame({ busy: true, alert: true, blink: true })).toBe('dot-dim')
  })
  it('pixels: dim lowers alpha only; the dot fills the top-right corner and clears a ring', () => {
    const w = 36
    const h = 36
    const bmp = Buffer.alloc(w * h * 4, 0)
    for (let i = 3; i < bmp.length; i += 4) bmp[i] = 200
    const d = dimBitmap(bmp, 0.5)
    expect(d[3]).toBe(100)
    expect(d[0]).toBe(bmp[0])
    const dot = dotBitmap(Buffer.alloc(w * h * 4, 0), w, h)
    const a = (x: number, y: number) => dot[(y * w + x) * 4 + 3]
    expect(a(w - 7, 6)).toBe(255) // inside the dot
    expect(a(2, h - 3)).toBe(0) // far corner untouched
    const ring = dotBitmap(bmp, w, h)
    expect(ring[(6 * w + (w - 7)) * 4 + 3]).toBe(255)
    expect(ring[((h - 2) * w + 1) * 4 + 3]).toBe(200)
  })
})

describe('창 첫 바탕색', () => {
  it('the 맥 설정 따라 ids are the theme ones', () => {
    expect(FOLLOW_DARK).toBe(DARK_THEME_ID)
    expect(FOLLOW_LIGHT).toBe(LIGHT_THEME_ID)
  })
  it('uses the colour last shown for the theme that will show', () => {
    const night = THEMES.find((t) => t.id === DARK_THEME_ID)!.c.bg
    const day = THEMES.find((t) => t.id === LIGHT_THEME_ID)!.c.bg
    const windowBg = { [DARK_THEME_ID]: night, [LIGHT_THEME_ID]: day }
    expect(firstPaintBg({ theme: LIGHT_THEME_ID, windowBg }, true)).toBe(day)
    expect(firstPaintBg({ theme: LIGHT_THEME_ID, themeFollowSystem: true, windowBg }, true)).toBe(night)
    expect(firstPaintBg({ theme: DARK_THEME_ID, themeFollowSystem: true, windowBg }, false)).toBe(day)
    // Nothing saved yet: the built-in 밤 · 낮 colours (same as the theme files).
    expect(firstPaintBg({ theme: DARK_THEME_ID }, false)).toBe(night)
    expect(firstPaintBg({ theme: LIGHT_THEME_ID }, true)).toBe(day)
    expect(firstPaintBg({ theme: DARK_THEME_ID, windowBg: { [DARK_THEME_ID]: 'red' } }, true)).toBe(night)
  })
  it('saves only a change', () => {
    expect(rememberBg(undefined, 'a', '#101010')).toEqual({ a: '#101010' })
    expect(rememberBg({ a: '#101010' }, 'a', '#101010')).toBeNull()
    expect(rememberBg({ a: '#101010' }, 'a', 'not-a-colour')).toBeNull()
  })
})

describe('3분할 「편집기에서 열기」', () => {
  const w: ThreeWay = {
    chunks: [
      { k: 'same', lines: ['a'] },
      { k: 'conflict', mine: ['m1'], inc: ['i1'], base: [] },
      { k: 'same', lines: ['b'] },
      { k: 'conflict', mine: ['m2'], inc: ['i2'], base: [] }
    ],
    finalNewline: true
  } as unknown as ThreeWay
  const none: ChunkPick = { m: [false], i: [false], first: 'm', decided: false }
  it('nothing picked = git-style markers', () => {
    expect(withPicks(w, [none, none])).toBe(withMarkers(w))
    expect(hasMarkers(withPicks(w, [none, none]))).toBe(true)
  })
  it('picked conflicts are written, the rest keep markers', () => {
    const mine: ChunkPick = { m: [true], i: [false], first: 'm', decided: true }
    const out = withPicks(w, [mine, none], { mine: 'feature/refund', incoming: 'main' })
    expect(out).toBe('a\nm1\nb\n<<<<<<< feature/refund\nm2\n=======\ni2\n>>>>>>> main\n')
    expect(hasMarkers(withPicks(w, [mine, mine]))).toBe(false)
  })
})

describe('메뉴 막대 점', () => {
  it('conflict first, then a failure band (not 중단)', () => {
    const tabs = [{ root: 'a' }, { root: 'b', band: { k: 'fail', result: { failure: { kind: 'behind' } } } }]
    expect(attentionOf(tabs, (r) => r === 'a')).toBe('conflict')
    expect(attentionOf(tabs, () => false)).toBe('fail')
    expect(attentionOf([{ root: 'b', band: { k: 'fail', result: { failure: { kind: 'canceled' } } } }], () => false)).toBeNull()
  })
})

describe('main 쪽 문구 — 「…습니다」 없음', () => {
  it('undo · hub · gitErrors · conflict strings are fragments', () => {
    for (const f of ['src/main/git/undo.ts', 'src/main/git/hub.ts', 'src/shared/gitErrors.ts', 'src/main/git/conflict.ts', 'src/renderer/src/conflict.ts']) {
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      const strings = [...code.matchAll(/(['`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2])
      expect(strings.filter((s) => /습니다|세요/.test(s)), f).toEqual([])
    }
  })
})
