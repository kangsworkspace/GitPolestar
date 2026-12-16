import type { BrowserWindow } from 'electron'
import type { MenuAction } from '../shared/types'

// 우클릭 (12-16) visual check — scripts/smoke-menus.sh. The menus themselves are native (not in a capture);
// this shoots what they open, per theme: 숨김 · 이것만 보기 line + eyes · 태그 이름 band · 확인 띠 (지우기 · 파일 바꾸기) ·
// 지금 작업과 비교 · 파일 기록 · 줄별 기록.

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function smokeMenus(win: BrowserWindow, themes: string[], send: (a: MenuAction) => void, js: <T>(code: string) => Promise<T>, shot: (name: string) => Promise<void>): Promise<void> {
  const act = (body: string) => js(`(async()=>{const S=window.__tailStore.getState();const T=S.tabs.find(t=>t.root===S.active);const R=T.root;const at=s=>T.list.find(c=>c.subject===s).hash;${body}})()`)
  const each = async (name: string, ms = 700) => {
    await wait(ms)
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await wait(450)
      await shot(`menus-${name}-${t}`)
    }
    send({ type: 'theme', id: themes[0] })
  }
  const refund = `['refs/heads/feature/refund','refs/remotes/origin/feature/refund']`
  await act(`await S.setGraphView(R,{hide:[...${refund},'refs/tags/v1.3.0']})`)
  await each('01-hidden')
  await act(`await S.setGraphView(R,{only:${refund}})`)
  await each('02-only')
  await act(`await S.setGraphView(R,undefined)`)
  await wait(600)
  await act(`S.setBand(R,{k:'input',what:'tag',value:'v1.5.0',start:at('feat: coupon API')})`)
  await each('03-tag')
  const [w, h] = win.getSize()
  win.setSize(900, h)
  await each('03-tag-900')
  win.setSize(w, h)
  await act(`void S.run(R,{kind:'tag-push-delete',remote:'origin',name:'v1.4.0'})`)
  await each('04-ask-tag-remote')
  await act(`void S.run(R,{kind:'restore-file',hash:at('feat: coupon API'),path:'src/api/coupon.ts',dirty:true})`)
  await each('05-ask-restore')
  await act(`S.setBand(R,undefined); await S.compareWith(R,at('feat: coupon API'))`)
  await wait(500)
  await act(`S.toggleDiff(R,{kind:'against',hash:at('feat: coupon API'),path:'src/api/coupon.ts'})`)
  await each('06-compare')
  await act(`await S.compareWith(R,undefined); S.openFile(R,{path:'src/api/coupon.ts',mode:'log'})`)
  await each('07-file-log', 1000)
  await act(`S.openFile(R,{path:'src/api/coupon.ts',mode:'blame'})`)
  await each('08-blame', 1000)
  await act(`S.openFile(R,undefined)`)
}
