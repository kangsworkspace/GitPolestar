import type { BrowserWindow } from 'electron'
import type { MenuAction } from '../shared/types'

// 창 틀 (12-15) visual check — scripts/smoke-frame.sh. Per width (1440 · 1100 · 900) and theme:
//   repo tab (탭 막대 · 저장소 ▾ › 브랜치 ▾ · 상태 막대) · 새 탭 화면 (최근, one dimmed) · 열기 실패 띠 ·
//   상위 저장소 띠 · 단축키 시트 · 첫 저장소 단계 · 확대 110% · many tabs (⌄).
//   TAIL_SMOKE_EXTRA=a:b:c   more repositories to open as tabs
//   TAIL_SMOKE_PLAIN=<dir>   a folder with files and no .git (결정 2026-12-15)

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function smokeFrame(
  win: BrowserWindow,
  themes: string[],
  send: (a: MenuAction) => void,
  js: <T>(code: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const extra = (process.env.TAIL_SMOKE_EXTRA ?? '').split(':').filter(Boolean)
  const plain = process.env.TAIL_SMOKE_PLAIN ?? ''
  const S = `window.__tailStore.getState()`
  const ui = (body: string) => js(`(async()=>{${body}})()`)
  for (const r of extra) {
    send({ type: 'open-path', path: r })
    await wait(700)
  }
  // Back to the sample repository (the first tab), the plain folder at the top of 최근.
  await ui(`const s=${S}; s.activate(s.tabs[0].root); await window.tail.setSettings({recent:[${JSON.stringify(plain)},...s.settings.recent.filter(p=>p!==${JSON.stringify(plain)})]}); window.__tailStore.setState({settings:await window.tail.getSettings()})`)
  await wait(1200)
  const [w0, h0] = win.getSize()
  for (const w of [1440, 1100, 900]) {
    win.setSize(w, 860)
    await wait(500)
    const each = async (name: string, ms = 450) => {
      for (const t of themes) {
        send({ type: 'theme', id: t })
        await wait(ms)
        await shot(`frame-${name}-${w}-${t}`)
      }
      send({ type: 'theme', id: themes[0] })
    }
    await ui(`const s=${S}; s.activate(s.tabs[0].root)`)
    await wait(600)
    await each('01-repo')
    await ui(`${S}.newTab()`)
    await wait(700)
    await each('02-newtab')
    await ui(`await ${S}.open(${JSON.stringify(plain)})`)
    await wait(400)
    await each('03-not-repo')
    await ui(`const s=${S}; await s.open(s.tabs[0].root+'/src/api')`)
    await wait(200)
    await each('04-inside-repo')
    await ui(`${S}.setOpenError(null); const s=${S}; s.activate(s.tabs[0].root); window.__tailKeys.getState().toggle(true)`)
    await wait(700)
    await each('05-shortcuts')
    await ui(`window.__tailKeys.getState().toggle(false)`)
  }
  win.setSize(1440, 860)
  // 첫 저장소 (시작 화면 ③) — the same form as the 새 탭 screen; a non-repository folder gets the band there.
  await ui(`window.__tailAccount.getState().setWelcome('repo')`)
  await wait(600)
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await wait(450)
    await shot(`frame-06-first-repo-${t}`)
  }
  await ui(`await ${S}.open(${JSON.stringify(plain)})`)
  await wait(400)
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await wait(450)
    await shot(`frame-07-first-repo-not-repo-${t}`)
  }
  await ui(`${S}.setOpenError(null); window.__tailAccount.getState().setWelcome(null)`)
  send({ type: 'theme', id: themes[0] })
  // 확대 110%: the traffic lights keep their room.
  send({ type: 'zoom', dir: 1 })
  await wait(700)
  await shot(`frame-08-zoom-110-${themes[0]}`)
  send({ type: 'zoom', dir: -1 })
  send({ type: 'zoom', dir: -1 })
  await wait(700)
  await shot(`frame-08-zoom-90-${themes[0]}`)
  send({ type: 'zoom', dir: 0 })
  await wait(300)
  // Many tabs on 900: narrower, then ⌄.
  win.setSize(900, 860)
  for (const r of extra) {
    send({ type: 'open-path', path: r })
    await wait(300)
  }
  await ui(`const s=${S}; s.activate(s.tabs[s.tabs.length-1].root)`)
  await wait(800)
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await wait(450)
    await shot(`frame-09-many-tabs-900-${t}`)
  }
  win.setSize(w0, h0)
}
