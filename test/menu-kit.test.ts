// The frame of the right-click menus (12-16): lines between groups, one id per place, submenus, and what
// 숨기기 · 이것만 보기 · .gitignore offer. Opening them by mouse and key: test/e2e-menus.test.ts.
import { describe, expect, it } from 'vitest'
import { menuTemplate } from '../src/main/popup'
import { build, SEP, tidy, type Entry } from '../src/renderer/src/menuKit'
import { groupRefs, hide, isHidden, prune, show, showGroup, withTwin } from '../src/shared/graphView'
import { ignoreChoices, withIgnore } from '../src/shared/ignore'
import type { RefList } from '../src/shared/types'

const item = (label: string, run?: () => void): Entry => ({ label, run })

describe('the frame', () => {
  it('drops lines at the ends and doubled ones (a group can be empty)', () => {
    expect(tidy([SEP, item('a'), SEP, SEP, item('b'), SEP]).map((e) => e.label || '-')).toEqual(['a', '-', 'b'])
    expect(tidy([SEP, SEP])).toEqual([])
  })

  it('the same label in two submenus still runs its own', () => {
    const ran: string[] = []
    const runs = new Map<string, () => void>()
    const items = build([{ label: 'main', submenu: [item('삭제', () => ran.push('main'))] }, { label: 'v1', submenu: [item('삭제', () => ran.push('v1'))] }], runs)
    const ids = items.map((i) => i.submenu![0].id)
    expect(new Set(ids).size).toBe(2)
    runs.get(ids[1])!()
    expect(ran).toEqual(['v1'])
  })

  it('becomes an Electron menu: submenus, ticks, roles; an empty submenu is off', () => {
    const picked: string[] = []
    const m = menuTemplate(
      [
        { id: 'a', label: 'A', accel: 'CmdOrCtrl+R' },
        { id: 's', label: '', separator: true },
        { id: 'b', label: 'B', submenu: [{ id: 'b.0', label: 'C', checked: true }] },
        { id: 'c', label: 'D', submenu: [] },
        { id: 'd', label: 'E', role: 'copy', enabled: false }
      ],
      (id) => picked.push(id)
    )
    expect(m.map((x) => [x.type, x.label, x.enabled, x.role])).toEqual([
      [undefined, 'A', true, undefined],
      ['separator', undefined, undefined, undefined],
      [undefined, 'B', true, undefined],
      [undefined, 'D', false, undefined],
      [undefined, 'E', false, 'copy']
    ])
    // The shortcut is only shown: the menu bar has it.
    expect(m[0].registerAccelerator).toBe(false)
    const sub = (m[2].submenu as Electron.MenuItemConstructorOptions[])[0]
    expect([sub.type, sub.checked]).toEqual(['checkbox', true])
    ;(sub.click as () => void)()
    expect(picked).toEqual(['b.0'])
  })
})

const ref = (full: string, upstream?: string) => {
  const kind = full.startsWith('refs/heads/') ? 'local' : full.startsWith('refs/remotes/') ? 'remote' : 'tag'
  return { full, name: full.replace(/^refs\/(heads|remotes|tags)\//, ''), kind, target: 'x', upstream, upstreamRemote: upstream && 'origin' } as RefList['refs'][number]
}
const list: RefList = {
  head: { detached: false, branch: 'main', hash: 'x' },
  refs: [ref('refs/heads/main', 'origin/main'), ref('refs/heads/a', 'origin/a'), ref('refs/heads/b', 'origin/main'), ref('refs/remotes/origin/main'), ref('refs/remotes/origin/a'), ref('refs/tags/v1')]
}

describe('숨기기 · 이것만 보기', () => {
  it('a branch takes the remote one of the same name with it, not any it follows', () => {
    expect(withTwin(list.refs, 'refs/heads/a')).toEqual(['refs/heads/a', 'refs/remotes/origin/a'])
    expect(withTwin(list.refs, 'refs/heads/b')).toEqual(['refs/heads/b'])
    expect(withTwin(list.refs, 'refs/tags/v1')).toEqual(['refs/tags/v1'])
  })

  it('login following origin/feature/login is not the twin of origin/login', () => {
    const refs = [ref('refs/heads/login', 'origin/feature/login'), ref('refs/remotes/origin/feature/login'), ref('refs/remotes/origin/login')]
    expect(withTwin(refs, 'refs/heads/login')).toEqual(['refs/heads/login'])
  })

  it('hiding and showing; nothing hidden = no setting at all', () => {
    const v = hide(hide(undefined, ['refs/heads/a']), ['refs/tags/v1', 'refs/heads/a'])
    expect(v).toEqual({ hide: ['refs/heads/a', 'refs/tags/v1'] })
    expect(isHidden(v, 'refs/heads/a')).toBe(true)
    expect(showGroup(v, 'tag')).toEqual({ hide: ['refs/heads/a'] })
    expect(show(v, ['refs/heads/a', 'refs/tags/v1'])).toBeUndefined()
    expect(isHidden({ only: ['refs/heads/a'] }, 'refs/heads/main')).toBe(true)
  })

  it('「모두 숨기기」 keeps the branch you are on', () => {
    expect(groupRefs(list, 'local')).toEqual(['refs/heads/a', 'refs/heads/b'])
  })

  it('what was deleted is forgotten; the same object back when nothing changed', () => {
    const v = { hide: ['refs/heads/a', 'refs/tags/v1'] }
    expect(prune(v, list)).toBe(v)
    expect(prune({ hide: ['refs/heads/gone', 'refs/heads/a'] }, list)).toEqual({ hide: ['refs/heads/a'] })
    expect(prune({ only: ['refs/heads/gone'] }, list)).toBeUndefined()
  })
})

describe('.gitignore에 넣기', () => {
  it('this file · this ending · this folder, as the line it writes', () => {
    const p = (path: string) => ignoreChoices(path).map((c) => c.pattern)
    expect(p('logs/app.log')).toEqual(['/logs/app.log', '*.log', '/logs/'])
    expect(p('Makefile')).toEqual(['/Makefile'])
    expect(p('.env')).toEqual(['/.env'])
    expect(p('a [1]!.txt')).toEqual(['/a \\[1\\]!.txt', '*.txt'])
  })

  it('keeps the line ends and never writes a line twice', () => {
    expect(withIgnore('', '/a')).toBe('/a\n')
    expect(withIgnore('dist', '/a')).toBe('dist\n/a\n')
    expect(withIgnore('dist\r\n', '/a')).toBe('dist\r\n/a\r\n')
    expect(withIgnore('/a\r\ndist\r\n', '/a')).toBeNull()
  })
})
