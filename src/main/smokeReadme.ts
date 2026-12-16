// The pictures in README — scripts/readme-images.sh runs the app once per scene and language:
//   graph    the commit graph, one commit picked
//   predict  충돌 미리 알림: the band with its files open (m4c-repo)
//   merge    the 3-way view, two conflicts picked and one open (conflict-repo)
//   start    the first-run 시작 화면
// Made-up repositories and the fake gh only, so nothing of this Mac is in a picture. Still: open each one before publishing.
import type { BrowserWindow } from 'electron'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function smokeReadme(
  scene: string,
  win: BrowserWindow,
  js: <T>(code: string) => Promise<T>,
  store: <T>(body: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const until = async (cond: string) => {
    for (let i = 0; i < 100; i++) {
      if (await js<boolean>(`!!(${cond})`)) return
      await wait(100)
    }
    throw new Error(`readme ${scene}: never came: ${cond}`)
  }
  win.setSize(1280, 800)
  // No pointer marks, no moving pictures caught half-way.
  await js(`window.__tailStore.getState().setMotion('reduce')`)
  await wait(500)
  if (scene === 'graph') {
    await store(`S.setBand(R,undefined); const c=T.list.find(c=>c.subject==='fix: recompute coupon totals'); await S.select(R,c.hash)`)
    await until(`document.querySelector('.fl li')`)
  } else if (scene === 'predict') {
    await until(`document.querySelector('.pdband')`)
    await store(`await S.select(R,T.refs.head.hash); window.__tailPredict.getState().toggleFiles(R,true)`)
    await until(`document.querySelector('.pdp')`)
  } else if (scene === 'merge') {
    const C = `const C=window.__tailConflict.getState();`
    await store(`await S.run(R,{kind:'merge',name:'feature/refund',into:'main'},{confirmed:true})`)
    await wait(1200)
    await store(`${C}S.setBand(R,undefined); await C.openMerge(R,'src/api/refund.ts')`)
    await until(`document.querySelector('.merge .mres')`)
    await store(`${C}const all=(p,mine)=>({...p,m:p.m.map(()=>mine),i:p.i.map(()=>!mine),decided:true}); C.setPick(R,0,p=>all(p,true)); C.setPick(R,1,p=>all(p,false)); C.setFocus(R,2)`)
  } else if (scene === 'start') {
    await until(`document.querySelector('.wl .btn')`)
    await until(`window.__tailAccount.getState().auth`)
  }
  await store(`if(R) S.setFocus(R,null); S.setPreview(null); document.activeElement?.blur?.()`)
  await wait(900)
  await shot(scene)
}
