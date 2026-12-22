// 동작 설명 카드 (12-21): the pointer rests on a main button → a small card says what it does, with its
// constellation motion. What a button says rides on data attributes; where the card goes is worked out here.
import { describe, expect, it } from 'vitest'
import { peekFiles, peekLines } from '../src/renderer/src/peek'
import { parseDiff } from '../src/shared/diff'
import { readTip, tipAttrs, tipBeside, tipPlace } from '../src/renderer/src/tip'

const view = { w: 1000, h: 700 }
const card = { w: 300, h: 80 }

describe('tipPlace — under the button, inside the window', () => {
  it('sits under the button, centred on it', () => {
    expect(tipPlace({ x: 400, y: 50, w: 60, h: 40 }, card, view)).toEqual({ x: 280, y: 98 })
  })

  it('does not leave the window at the left or the right edge', () => {
    expect(tipPlace({ x: 4, y: 50, w: 60, h: 40 }, card, view).x).toBe(8)
    expect(tipPlace({ x: 960, y: 50, w: 36, h: 40 }, card, view).x).toBe(1000 - 300 - 8)
  })

  it('goes above when there is no room under', () => {
    expect(tipPlace({ x: 400, y: 640, w: 60, h: 40 }, card, view)).toEqual({ x: 280, y: 640 - 8 - 80 })
  })

  it('a card taller than the room on both sides stays under, pushed up to fit', () => {
    expect(tipPlace({ x: 400, y: 30, w: 60, h: 600 }, { w: 300, h: 200 }, view).y).toBe(700 - 200 - 8)
  })
})

describe('tipBeside — a row of a list', () => {
  it('right of it, else left, level with the row; under it only when neither has room', () => {
    expect(tipBeside({ x: 200, y: 50, w: 400, h: 30 }, card, view)).toEqual({ x: 616, y: 50 })
    expect(tipBeside({ x: 500, y: 50, w: 400, h: 30 }, card, view)).toEqual({ x: 500 - 16 - 300, y: 50 })
    expect(tipBeside({ x: 100, y: 50, w: 800, h: 30 }, card, view)).toEqual({ x: 350, y: 88 })
  })
  it('stays inside at the bottom', () => {
    expect(tipBeside({ x: 200, y: 680, w: 400, h: 30 }, card, view).y).toBe(700 - 80 - 8)
  })
})

describe('peek — what is inside a stash', () => {
  it('the first changed lines, no context and no empty ones', () => {
    const [f] = parseDiff('diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,4 @@\n keep\n-old\n+new\n+\n+more\n end\n')
    expect(peekLines(f).map((l) => l.t + l.text)).toEqual(['-old', '+new', '+more'])
    expect(peekLines(f, 1)).toHaveLength(1)
    expect(peekLines(null)).toEqual([])
  })
  it('the file the lines are from comes first; the rest is counted', () => {
    const f = (path: string, adds?: number) => ({ status: 'M', path, adds, dels: 0, binary: adds === undefined })
    const r = peekFiles([f('a.png'), f('b.ts', 2), f('c.ts', 1)], 2)
    expect([r.files.map((x) => x.path), r.more, r.from?.path]).toEqual([['b.ts', 'a.png'], 1, 'b.ts'])
    expect(peekFiles([f('a.png')])).toMatchObject({ more: 0, from: undefined })
  })
})

describe('tipAttrs · readTip — what a button says about itself', () => {
  const el = (attrs: Record<string, string>) => ({ getAttribute: (k: string) => attrs[k] ?? null }) as unknown as Element

  it('goes through the attributes whole', () => {
    const info = { title: '원격 확인 (Fetch)', does: '원격에 새로 올라온 커밋을 확인한다', keys: '⌥⌘F', note: '원격 없음', fx: 'fetch' as const }
    expect(readTip(el(tipAttrs(info)))).toEqual(info)
    const row = { title: '쿠폰', does: 'main', peek: { root: '/w/shop', hash: 'abc1234' } }
    expect(readTip(el(tipAttrs(row)))).toEqual(row)
  })

  it('leaves out what is not there, and an unknown motion', () => {
    const attrs = tipAttrs({ title: '터미널', does: '이 폴더에서 터미널을 연다' })
    expect(Object.keys(attrs).sort()).toEqual(['data-tip', 'data-tip-title'])
    expect(readTip(el(attrs))).toEqual({ title: '터미널', does: '이 폴더에서 터미널을 연다' })
    expect(readTip(el({ ...attrs, 'data-tip-fx': 'dance' }))).toEqual({ title: '터미널', does: '이 폴더에서 터미널을 연다' })
    expect(readTip(el({}))).toBeNull()
  })
})
