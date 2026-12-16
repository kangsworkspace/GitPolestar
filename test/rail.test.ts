import { describe, expect, it } from 'vitest'
import { dragSidebar, RAIL, SIDEBAR } from '../src/renderer/src/rail'
import { workLetters } from '../src/renderer/src/format'
import type { StatusFile } from '../src/shared/types'

describe('왼쪽 영역 줄이기', () => {
  it('follows the pointer between its limits', () => {
    expect(dragSidebar(250, 220)).toEqual({ rail: false, sidebar: 250 })
    expect(dragSidebar(9999, 220)).toEqual({ rail: false, sidebar: SIDEBAR.max })
  })
  it('stops at the narrowest width first, then folds to icons — and keeps the width for later', () => {
    expect(dragSidebar(SIDEBAR.min - 10, 220)).toEqual({ rail: false, sidebar: SIDEBAR.min })
    expect(dragSidebar(60, 220)).toEqual({ rail: true, sidebar: 220 })
    expect(dragSidebar(-40, 220)).toEqual({ rail: true, sidebar: 220 })
  })
  it('a small nudge on the folded bar does not open it', () => expect(dragSidebar(RAIL + 10, 220)).toEqual({ rail: true, sidebar: 220 }))
})

describe('바뀐 파일 띠 — letters', () => {
  const f = (x: string, y: string, kind = 'changed') => ({ path: 'a', x, y, kind }) as unknown as StatusFile
  it('counts each file once, new files as N, biggest group order fixed', () => {
    expect(workLetters([f('.', 'M'), f('M', 'M'), f('?', '?', 'untracked'), f('D', '.'), f('A', '.')])).toEqual([
      ['M', 2],
      ['N', 1],
      ['A', 1],
      ['D', 1]
    ])
  })
})
