import type { BrowserWindow } from 'electron'
import type { MenuAction } from '../shared/types'

// PR (GitKraken 결, 12-16) visual check — scripts/smoke-pr.sh (repo + answers from scripts/pr-repo.mjs, fake gh only).
// Per theme: the list with its marks · filters · a drop's menu · the form (filled, asking to push) · a PR's
// conversation · files · commits · blocked ones · the merge strip · narrow.

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function smokePr(
  win: BrowserWindow,
  themes: string[],
  send: (a: MenuAction) => void,
  js: <T>(code: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const ui = (body: string) => js(`(async()=>{const S=window.__tailStore.getState();const R=S.active;const P=window.__tailPr.getState();${body}})()`)
  const each = async (name: string) => {
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await wait(450)
      await shot(`pr-${name}-${t}`)
    }
  }
  win.setSize(1440, 900)
  await wait(1200)
  await each('01-list')
  await ui(`P.setFilter('mine')`)
  await wait(300)
  await each('02-mine')
  await ui(`P.setFilter('all')`)
  // Dropped on main: the current branch (merge · rebase · PR), and one that is not (PR only).
  const drop = (join: string, head: string) =>
    ui(`window.__tailDrop.setState({menu:{root:R,x:620,y:300,clash:0,join:${join},pr:{head:'${head}',base:'main'}}})`)
  await drop(`{other:'main',head:'feature/search',dir:'in'}`, 'feature/search')
  await wait(300)
  await each('03-drop')
  await drop('null', 'docs/readme')
  await wait(300)
  await each('04-drop-other')
  await ui(`window.__tailDrop.setState({menu:null}); P.openForm(R)`)
  await wait(1500)
  await each('05-form')
  await ui(`P.setForm(R,{reviewers:['jun'],assignees:['mina'],labels:['feature','payment'],draft:true,confirm:true})`)
  await wait(300)
  await each('06-form-ask')
  await ui(`P.closeForm(R); P.openView(R,42)`)
  await wait(1500)
  await each('07-talk')
  await ui(`P.setView(R,{ask:'merge',drop:true})`)
  await wait(300)
  await each('08-merge-ask')
  await ui(`P.setView(R,{ask:undefined,drop:false}); P.showTab(R,'files')`)
  await wait(1200)
  await ui(`P.setView(R,{path:'src/api/refund.ts'})`)
  await wait(300)
  await each('09-files')
  await ui(`P.showTab(R,'commits')`)
  await wait(300)
  await each('10-commits')
  for (const [name, n] of [['11-draft', 41], ['12-blocked', 40], ['13-conflict', 39]] as const) {
    await ui(`P.openView(R,${n})`)
    await wait(1200)
    await each(name)
  }
  win.setSize(1000, 700)
  await ui(`P.openView(R,42)`)
  await wait(1200)
  await each('14-narrow')
  await ui(`P.showTab(R,'files')`)
  await wait(900)
  await each('15-narrow-files')
  await ui(`P.closeView(R)`)
  win.setSize(1440, 900)
}
