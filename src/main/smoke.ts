import { app, Menu, nativeTheme, type BrowserWindow } from 'electron'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getLang, t as words } from '../shared/i18n'
import { trayItems } from '../shared/tray'
import type { MenuAction } from '../shared/types'
import { trayFrames } from './tray'
import { smokeAccount } from './smokeAccount'
import { smokeFrame } from './smokeFrame'
import { smokeMenus } from './smokeMenus'
import { smokePr } from './smokePr'
import { smokeReadme } from './smokeReadme'

// Dev-only visual check. Never used in normal runs.
//   TAIL_SMOKE_OUT=<dir>          where PNGs go (required)
//   TAIL_SMOKE_REPO=<repo>        a throwaway repository (mktemp -d) — writes happen there
//   TAIL_SMOKE_THEMES=a,b         skins to shoot (default: v3-01-midnight)
//   TAIL_SMOKE_SELECT=<subject>   commit to select for the skin shots (default: first row)
//   TAIL_SMOKE_STATES=1           also shoot bands · commit panel · stash · toast (with the first skin)
//   TAIL_SMOKE_SCROLL=1           scroll test
//   TAIL_LANG=ko|en               the language of the screens. With en, every shot (and the menu bar and tray) is
//                                 searched for Korean left over: hangul.txt, empty = none
//   TAIL_SMOKE_SETTINGS=1         설정 sheet (테마) per skin
//   TAIL_SMOKE_M3=1               M3 screens per skin: diff (inline · side by side) · work diff with picked
//                                 lines · reset confirm bands · Undo band · 기록 panel · narrow fail band
//   TAIL_SMOKE_BRAND=1            brand scenes per skin (별자리): progress band · failure band · success toast
//   TAIL_SMOKE_M4A=1              M4a conflict screens per skin (repo from scripts/conflict-repo.sh):
//                                 band + files · 3-way · direct edit · whole-file cards · abort · all
//                                 resolved · merge commit + Undo · rebase 1/3
//   TAIL_SMOKE_M4B=1              M4b per skin (scripts/smoke-m4b.sh: repo + fake gh): PR list + #number ·
//                                 다시 정리 reword · list · confirm · stopped badge · 설정 › 저장소 ·
//                                 PR form · PR confirm · gh login notice
//   TAIL_SMOKE_M4C=1              M4c per skin (scripts/smoke-m4c.sh): 충돌 미리 알림 band · 파일 보기 ·
//                                 미리 풀기 confirm · crash · 설정 › 움직임 · cues (commit · undo · fetch
//                                 running) · 움직임 줄이기
//   TAIL_SMOKE_M5=1               M5 per skin (scripts/smoke-m5.sh, M4c repo): 좁은 툴바 + 「…」 · ⌘K ·
//                                 끌어 놓기 (흔들림 · 메뉴) · 파일 보기 → 범위 diff · 3분할 편집기 버튼 ·
//                                 push 거절 갈래 (강제 push) · 설정 › 일반 · 메뉴 막대 그림
//   TAIL_SMOKE_FRAME=1            창 틀 (12-15, scripts/smoke-frame.sh): 탭 막대 · 새 탭 · 열기 실패 띠 · 상태 막대 · 단축키 ·
//                                 첫 저장소 · 확대 · 많은 탭, at 1440 · 1100 · 900 (./smokeFrame.ts)
//   TAIL_SMOKE_MENUS=1            우클릭 (12-16, scripts/smoke-menus.sh): what the menus open (./smokeMenus.ts)
//   TAIL_SMOKE_ACCOUNT=1          계정 (12-14, scripts/smoke-account.sh, with TAIL_SMOKE_WELCOME=1): 시작 화면 ·
//                                 gh 설치 · code · 프로필 · 첫 저장소 · 복제 · 설정 › 계정 · commit panel name ·
//                                 email · PR 「GitHub 로그인」 · push auth band HTTPS / SSH · ⌘K (./smokeAccount.ts)
//   TAIL_SMOKE_PR=1               PR (12-16, scripts/smoke-pr.sh, fake gh): 목록 · 만들기 · 보기 · 병합 (./smokePr.ts)
//   TAIL_SMOKE_README=<scene>     one picture for README (scripts/readme-images.sh, ./smokeReadme.ts)
// Opens the repo in a throwaway profile, screenshots, and quits.

export const smokeOut = process.env.TAIL_SMOKE_OUT

export function prepareSmokeProfile(): void {
  if (!smokeOut) return
  app.setPath('userData', mkdtempSync(join(tmpdir(), 'tail-smoke-')))
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function runSmoke(win: BrowserWindow, send: (a: MenuAction) => void): Promise<void> {
  if (!smokeOut) return
  const repo = process.env.TAIL_SMOKE_REPO
  const themes = (process.env.TAIL_SMOKE_THEMES ?? 'v3-01-midnight').split(',')
  const consoleErrors: string[] = []
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error' || e.level === 'warning') consoleErrors.push(`${e.level}: ${e.message}`.slice(0, 300))
  })
  const js = <T>(code: string): Promise<T> => win.webContents.executeJavaScript(code)
  const left: string[] = []
  /** English screens hold no Korean: texts, tooltips, labels, placeholders, typed-in defaults. */
  const findHangul = async (name: string) => {
    if (getLang() !== 'en') return
    const found = await js<string[]>(`(()=>{const out=new Set();const H=/[\\u3131-\\u318e\\uac00-\\ud7a3]/;const add=s=>{if(s&&H.test(s))out.add(s.trim())};
      const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);while(w.nextNode())add(w.currentNode.data);
      for(const e of document.querySelectorAll('*')){for(const a of ['title','aria-label','placeholder','alt'])add(e.getAttribute(a));if('value' in e&&typeof e.value==='string')add(e.value)}
      return [...out]})()`)
    // The language's own name in 설정 › 일반 › 언어 is Korean on purpose.
    for (const s of found) if (s !== words('settings.language.ko')) left.push(`${name}: ${s}`)
  }
  /** The menu bar and the tray menu, the same way. */
  const menuHangul = () => {
    if (getLang() !== 'en') return
    const walk = (items: Electron.MenuItem[], at: string): void => {
      for (const it of items) {
        if (/[\u3131-\u318e\uac00-\ud7a3]/.test(it.label)) left.push(`${at}: ${it.label}`)
        if (it.submenu) walk(it.submenu.items, `${at} › ${it.label}`)
      }
    }
    walk(Menu.getApplicationMenu()?.items ?? [], 'menu')
    for (const alert of ['conflict', 'fail', null] as const)
      for (const it of trayItems({ recent: ['/tmp/shop-web'], open: ['/tmp/shop-web', '/tmp/shop-api'], busy: false, alert }, app.name)) if ('label' in it && /[\u3131-\u318e\uac00-\ud7a3]/.test(it.label)) left.push(`tray: ${it.label}`)
    writeFileSync(join(smokeOut!, 'hangul.txt'), left.join('\n'))
  }
  // A window behind others paints late: ask for a fresh frame and wait for two before capturing.
  const shot = async (name: string) => {
    win.webContents.invalidate()
    await js(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`)
    await wait(120)
    writeFileSync(join(smokeOut, `${name}.png`), (await win.webContents.capturePage()).toPNG())
    await findHangul(name)
  }
  /** Run against the store in the page: `S` = state, `T` = active tab, `R` = its root. */
  const store = <T>(body: string): Promise<T> =>
    js<T>(`(async()=>{const S=window.__tailStore.getState();const T=S.tabs.find(t=>t.root===S.active);const R=T&&T.root;${body}})()`)
  const selectBy = (expr: string) => store(`const c=T.list.find(${expr}); if(c) await S.select(R,c.hash); return !!c`)

  await wait(800)
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await wait(500)
    await shot(`empty-${t}`)
  }

  const t0 = Date.now()
  let firstRowsMs = -1
  if (repo) {
    send({ type: 'open-path', path: repo })
    for (let i = 0; i < 200; i++) {
      const n = await js<number>(`document.querySelectorAll('.row').length`)
      if (n > 1) {
        firstRowsMs = Date.now() - t0
        break
      }
      await wait(25)
    }
    await wait(1200)
  }
  const pick = process.env.TAIL_SMOKE_SELECT
  for (const t of themes) {
    send({ type: 'theme', id: t })
    if (repo && pick) await selectBy(`c=>c.subject===${JSON.stringify(pick)}`)
    await wait(700)
    await shot(t)
  }

  if (repo && process.env.TAIL_SMOKE_STATES) {
    send({ type: 'theme', id: themes[0] })
    // Commit panel (WIP row) and the stash row.
    await store(`if(T.wip) await S.select(R,T.list[0].hash)`)
    await wait(500)
    await shot('state-commit')
    await selectBy(`c=>!!c.stash`)
    await wait(500)
    await shot('state-stash')
    // Input band (Branch ⌘B).
    if (pick) await selectBy(`c=>c.subject===${JSON.stringify(pick)}`)
    send({ type: 'git', op: 'branch' })
    await wait(500)
    await shot('state-input')
    // Confirm band: deleting a branch asks first (nothing runs until 「삭제」).
    await store(`await S.run(R,{kind:'branch-delete',name:'fix/cart-back',force:false})`)
    await wait(500)
    await shot('state-confirm')
    await store(`S.setBand(R,undefined)`)
    // Progress band with the busy cat (state set by hand — a local push is too quick to catch).
    await store(`S.setRepoState(R,{running:'push · origin/main',waiting:1,slow:false,progress:{phase:'Writing objects',percent:62,count:'12/18'}})`)
    await wait(700)
    await shot('state-progress')
    await store(`S.setRepoState(R,{running:'push · origin/main',waiting:0,slow:true})`)
    await wait(300)
    await shot('state-slow')
    await store(`S.setRepoState(R,{running:null,waiting:0,slow:false})`)
    // Real failure: origin got a commit from elsewhere → push is rejected.
    await store(`const a={kind:'push',remote:'origin',branch:'main',setUpstream:false}; await S.run(R,a)`)
    await wait(600)
    await shot('state-fail')
    await store(`const T2=window.__tailStore.getState().tabs.find(t=>t.root===R); if(T2.band&&T2.band.k==='fail') S.setBand(R,{...T2.band,open:true})`)
    await wait(300)
    await shot('state-fail-open')
    await store(`S.setBand(R,undefined)`)
    // Real success → toast with the success cat.
    await store(`await S.run(R,{kind:'fetch'})`)
    await wait(1500)
    await shot('state-toast')
    // Pull now diverges → choice band.
    await store(`S.dismissToast(R); await S.run(R,{kind:'pull',mode:'ff-only'})`)
    await wait(800)
    await shot('state-diverged')
    await store(`S.setBand(R,undefined)`)
  }


  if (repo && process.env.TAIL_SMOKE_M3) {
    const FIX = 'fix: recompute coupon totals'
    const FILE = 'src/api/coupon.ts'
    // The real mouse may rest over the window: drop its hover-dimming before each step.
    const ui = (body: string) => store(`S.setFocus(R,null);${body}`)
    const view = (p: string) => ui(`S.setDiffView(${p})`)
    for (const t of themes) {
      send({ type: 'theme', id: t })
      // Commit diff inside the detail pane, then over the graph side by side.
      await ui(`S.setBand(R,undefined); const c=T.list.find(c=>c.subject===${JSON.stringify(FIX)}); await S.select(R,c.hash); await S.openDiff(R,{kind:'commit',hash:c.hash,path:${JSON.stringify(FILE)}})`)
      await view(`{wide:false,split:false}`)
      await wait(700)
      await shot(`m3-diff-${t}`)
      await view(`{wide:true,split:true}`)
      await wait(500)
      await shot(`m3-diff-split-${t}`)
      await view(`{wide:false,split:false}`)
      // Uncommitted change: two hunks, two lines picked → 「선택한 줄 2개 stage」.
      await ui(`await S.select(R,T.list[0].hash); await S.openDiff(R,{kind:'work',path:${JSON.stringify(FILE)},staged:false})`)
      await wait(500)
      await ui(`const d=window.__tailStore.getState().tabs.find(t=>t.root===R).diff; const h=d.value.hunks[1]; const ks=h.lines.map((l,i)=>l.t==='+'?'1:'+i:null).filter(Boolean); S.pickLines(R,{set:ks})`)
      await wait(400)
      await shot(`m3-work-${t}`)
      await view(`{wide:true,split:false}`)
      await wait(400)
      await shot(`m3-work-wide-${t}`)
      await view(`{wide:false,split:false}`)
      await ui(`S.closeDiff(R)`)
      // reset --hard asks with a red band that counts the files it throws away; soft is the plain band.
      await ui(`const c=T.list.find(c=>c.subject==='feat: coupon API'); const n=T.status.files.filter(f=>f.kind!=='untracked'&&f.kind!=='ignored').length; await S.select(R,c.hash); await S.run(R,{kind:'reset',mode:'hard',hash:c.hash,files:n})`)
      await wait(500)
      await shot(`m3-reset-hard-${t}`)
      await ui(`const c=T.list.find(c=>c.subject==='feat: coupon API'); await S.run(R,{kind:'reset',mode:'soft',hash:c.hash})`)
      await wait(400)
      await shot(`m3-reset-soft-${t}`)
      await ui(`S.setBand(R,undefined)`)
      // 기록 panel + the hovered-button line of the command bar.
      await ui(`S.toggleHistory(true)`)
      await wait(600)
      await shot(`m3-history-${t}`)
      await ui(`S.toggleHistory(false); S.setPreview('git fetch --all --prune','Fetch')`)
      await wait(300)
      await shot(`m3-cmd-hover-${t}`)
      await ui(`S.setPreview(null)`)
    }
    // A real history edit, then Undo: reset --soft one commit back (confirmed) → the Undo band.
    send({ type: 'theme', id: themes[0] })
    await ui(`const c=T.list.find(c=>c.subject==='feat: coupon API'); await S.run(R,{kind:'reset',mode:'soft',hash:c.hash},{confirmed:true})`)
    await wait(1500)
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await ui(`S.askUndo(R)`)
      await wait(500)
      await shot(`m3-undo-${t}`)
    }
    send({ type: 'theme', id: themes[0] })
    await ui(`await S.undo(R)`)
    await wait(1500)
    await shot('m3-undone')
    await ui(`S.toggleHistory(true)`)
    await wait(600)
    await shot('m3-undone-history')
    await ui(`S.toggleHistory(false); S.setBand(R,undefined)`)
    // Sidebar groups folded.
    await ui(`S.toggleGroup('remote'); S.toggleGroup('tag')`)
    await wait(300)
    await shot('m3-sidebar-fold')
    await ui(`S.toggleGroup('remote'); S.toggleGroup('tag')`)
    // Narrow window: the failure band keeps its buttons on the first line.
    const [w0, h0] = win.getSize()
    await ui(`await S.run(R,{kind:'push',remote:'origin',branch:'main',setUpstream:false})`)
    for (const w of [1100, 900]) {
      win.setSize(w, h0)
      await wait(800)
      await shot(`m3-fail-narrow-${w}`)
    }
    win.setSize(w0, h0)
    await ui(`S.setBand(R,undefined)`)
  }

  if (repo && process.env.TAIL_SMOKE_BRAND) {
    // Every place the brand scene shows, once per skin (states above shoot only the first skin).
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await store(`S.setRepoState(R,{running:'push · origin/main',waiting:0,slow:false,progress:{phase:'Writing objects',percent:62,count:'12/18'}})`)
      await wait(700)
      await shot(`brand-progress-${t}`)
      await store(`S.setRepoState(R,{running:null,waiting:0,slow:false})`)
      await store(`await S.run(R,{kind:'push',remote:'origin',branch:'main',setUpstream:false})`)
      await wait(700)
      await shot(`brand-fail-${t}`)
      await store(`S.setBand(R,undefined)`)
      await store(
        `window.__tailStore.setState(s=>({tabs:s.tabs.map(x=>x.root===R?{...x,toast:{title:${JSON.stringify(words('toast.done', { what: words('toolbar.fetch') }))},sub:'origin/main',at:Date.now()}}:x)}))`
      )
      await wait(700)
      await shot(`brand-toast-${t}`)
      await store(`S.dismissToast(R)`)
    }
    send({ type: 'theme', id: themes[0] })
  }

  if (repo && process.env.TAIL_SMOKE_M4A) await smokeConflicts(themes, send, store, shot)
  if (repo && process.env.TAIL_SMOKE_M4B) await smokeM4b(themes, send, store, shot)
  if (repo && process.env.TAIL_SMOKE_M4C) await smokeM4c(repo, themes, send, store, shot)
  if (repo && process.env.TAIL_SMOKE_M5) await smokeM5(win, themes, send, store, shot)
  if (process.env.TAIL_SMOKE_ACCOUNT) await smokeAccount(smokeOut, themes, send, js, shot)
  if (process.env.TAIL_SMOKE_README) await smokeReadme(process.env.TAIL_SMOKE_README, win, js, store, shot)
  if (repo && process.env.TAIL_SMOKE_PR) await smokePr(win, themes, send, js, shot)
  if (repo && process.env.TAIL_SMOKE_FRAME) await smokeFrame(win, themes, send, js, shot)
  if (repo && process.env.TAIL_SMOKE_MENUS) await smokeMenus(win, themes, send, js, shot)

  if (process.env.TAIL_SMOKE_SETTINGS) {
    // 설정 sheet (⌘,) — 테마 section, once per theme.
    for (const t of themes) {
      send({ type: 'theme', id: t })
      send({ type: 'settings' })
      await wait(600)
      await shot(`settings-${t}`)
    }
    // 「맥 설정 따라」: fake the Mac's appearance with nativeTheme.themeSource (Chromium's
    // prefers-color-scheme follows it), turn following on, and flip dark → light → dark.
    send({ type: 'theme', id: 'system' })
    for (const mode of ['light', 'dark'] as const) {
      nativeTheme.themeSource = mode
      await wait(600)
      const on = await js<string>(`document.documentElement.style.getPropertyValue('--bg')`)
      console.log(`smoke: follow-system ${mode} → --bg ${on}`)
      await shot(`settings-system-${mode}`)
    }
    nativeTheme.themeSource = 'system'
    await js(`window.__tailStore.getState().toggleSettings(false)`)
    send({ type: 'theme', id: themes[0] })
    await wait(300)
  }

  const metrics = await js<string>(
    `JSON.stringify({firstRowsMs: ${firstRowsMs}, rows: document.querySelectorAll('.row').length, chips: document.querySelectorAll('.chip').length, errors: [...document.querySelectorAll('.badmsg,.derr')].map(e=>e.textContent)})`
  )
  writeFileSync(join(smokeOut, 'metrics.json'), metrics)
  writeFileSync(join(smokeOut, 'console.txt'), consoleErrors.join('\n'))
  if (process.env.TAIL_SMOKE_SCROLL) {
    const t1 = Date.now()
    await js(`(async()=>{const s=document.querySelector('.lscroll');for(let i=0;i<40;i++){s.scrollTop=s.scrollHeight;await new Promise(r=>setTimeout(r,150))}})()`)
    const info = await js<string>(`String(document.querySelectorAll('.row').length) + ' rows'`)
    writeFileSync(join(smokeOut, 'scroll.txt'), `${Date.now() - t1}ms · ${info}`)
    await shot('scrolled')
  }
  menuHangul()
  app.exit(0)
}

/** M4a: the conflict screens, driven through the same store calls the buttons make. */
async function smokeConflicts(
  themes: string[],
  send: (a: MenuAction) => void,
  store: <T>(body: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const C = `const C=window.__tailConflict.getState();`
  const ui = (body: string) => store(`S.setFocus(R,null);S.setPreview(null);${C}${body}`)
  const each = async (name: string, ms = 500) => {
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await wait(ms)
      await shot(`m4a-${name}-${t}`)
    }
    send({ type: 'theme', id: themes[0] })
  }
  // ① ② merge stops: the band + the file list on the right (WIP row is picked by itself).
  await ui(`await S.run(R,{kind:'merge',name:'feature/refund',into:'main'},{confirmed:true})`)
  await wait(1500)
  await ui(`S.setBand(R,undefined)`)
  await wait(500)
  await each('01-band')
  // ③ 3-way: conflict 1 = mine, conflict 2 = one line of incoming, conflict 3 still open (focused).
  await ui(`await C.openMerge(R,'src/api/refund.ts')`)
  await wait(600)
  await ui(`const q=(p,h)=>{const n=h==='mine';return {...p,m:p.m.map(()=>n),i:p.i.map(()=>!n),decided:true}};
    C.setPick(R,0,p=>q(p,'mine'));
    C.setPick(R,1,p=>({...p,m:p.m.map(()=>false),i:p.i.map((_,j)=>j===0),decided:true}));
    C.setFocus(R,2)`)
  await each('03-merge')
  // direct edit: start from the picks (gaps become markers), as 「직접 고치기」 does
  await store(`document.querySelector('.mres .mph .btn')?.click()`)
  await wait(500)
  await shot(`m4a-03-edit-${themes[0]}`)
  await ui(`C.setEdited(R,undefined)`)
  // ⑦ whole-file cards: binary and deleted-on-one-side.
  await ui(`await C.openMerge(R,'public/refund-badge.png')`)
  await each('07-binary')
  await ui(`await C.openMerge(R,'docs/refund.md')`)
  await each('07-delete')
  await ui(`C.closeMerge(R)`)
  // ⑧ abort asks first (the toolbar's 「그만두기」 / ⌘Z make the same band).
  await ui(`S.run(R,{kind:'seq',op:'merge',step:'abort'})`)
  await each('08-abort')
  await ui(`S.setBand(R,undefined)`)
  // Resolve everything the way the buttons do: refund.ts picked, order.ts both, the badge from the
  // incoming side, the doc deleted.
  await ui(`await C.openMerge(R,'src/api/refund.ts')`)
  await wait(500)
  await ui(`const m=C.merge[R]; m.picks.forEach((_,i)=>C.setPick(R,i,p=>({...p,m:p.m.map(()=>i!==1),i:p.i.map(()=>i===1),decided:true})))`)
  await ui(`await C.save(R)`)
  await wait(800)
  await ui(`await C.openMerge(R,'src/api/order.ts')`)
  await wait(500)
  await ui(`C.setPick(R,0,p=>({...p,m:p.m.map(()=>true),i:p.i.map(()=>true),decided:true}))`)
  await each('03-both', 400)
  await ui(`await C.save(R)`)
  await wait(800)
  await ui(`C.closeMerge(R); await S.run(R,{kind:'checkout-side',path:'public/refund-badge.png',flag:'--theirs',who:${JSON.stringify(words('merge.incoming'))}},{confirmed:true,then:[{kind:'stage',paths:['public/refund-badge.png']}]})`)
  await wait(800)
  await ui(`await S.run(R,{kind:'resolve-delete',path:'docs/refund.md'},{confirmed:true})`)
  await wait(1200)
  // ⑤ all resolved: green band, message box, 「이어서」 on.
  await ui(`S.setBand(R,undefined); if(T.selected!==T.list[0].hash) await S.select(R,T.list[0].hash)`)
  await each('05-continue')
  // continue → a merge commit in the graph, and Undo offers ORIG_HEAD.
  await ui(`const r=C.repos[R]; await S.run(R,{kind:'seq',op:'merge',step:'continue',message:r.message},{confirmed:true})`)
  await wait(1500)
  await ui(`S.setBand(R,undefined); const c=window.__tailStore.getState().tabs.find(t=>t.root===R).list.find(c=>c.parents&&c.parents.length>1); if(c) await S.select(R,c.hash)`)
  await wait(600)
  await shot(`m4a-09-merged-${themes[0]}`)
  await ui(`S.askUndo(R)`)
  await wait(500)
  await shot(`m4a-09-undo-${themes[0]}`)
  await ui(`await S.undo(R)`)
  await wait(1500)
  // ⑥ rebase feature/refund onto main: stops at 1/3, sides flipped.
  await ui(`S.setBand(R,undefined); await S.run(R,{kind:'switch',name:'feature/refund'},{confirmed:true})`)
  await wait(1200)
  await ui(`await S.run(R,{kind:'rebase',onto:'main',branch:'feature/refund'},{confirmed:true})`)
  await wait(1500)
  await ui(`S.setBand(R,undefined)`)
  await wait(400)
  await each('06-rebase')
  await ui(`await C.openMerge(R,'src/api/refund.ts')`)
  await each('06-rebase-merge')
  await ui(`C.closeMerge(R); await S.run(R,{kind:'seq',op:'rebase',step:'skip'})`)
  await wait(400)
  await shot(`m4a-06-skip-${themes[0]}`)
  await ui(`S.setBand(R,undefined)`)
}

/** M4b: 다시 정리 · stopped badge · 설정 › 저장소 · PR — through the same store calls the UI makes. */
async function smokeM4b(
  themes: string[],
  send: (a: MenuAction) => void,
  store: <T>(body: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const B = `const B=window.__tailRebase.getState();const P=window.__tailPr.getState();`
  const ui = <T>(body: string) => store<T>(`S.setFocus(R,null);S.setPreview(null);${B}${body}`)
  const each = async (name: string, ms = 500) => {
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await wait(ms)
      await shot(`m4b-${name}-${t}`)
    }
    send({ type: 'theme', id: themes[0] })
  }
  const byMsg = (m: string) => `T.list.find(c=>c.subject===${JSON.stringify(m)}).hash`
  const sw = async (name: string) => {
    await ui(`await S.run(R,{kind:'switch',name:${JSON.stringify(name)}},{confirmed:true})`)
    await wait(1500)
  }
  await sw('feature/refund')
  // ① PR list (fake gh) + #42 on the graph label.
  await ui(`await P.refresh(R); await S.select(R, T.refs.head.hash)`)
  await wait(800)
  await each('01-pr-graph')
  // ② 다시 정리 from 「feat: refund API」: squash 사유 필수, reword 사유 저장 (editor open).
  await ui(`await B.open(R, ${byMsg('feat: refund API')})`)
  await wait(800)
  await ui(`B.setOp(R,1,'squash'); B.setOp(R,2,'reword'); B.setText(R,'feat: save the refund reason\\n\\nThe reason is required — empty is rejected'); B.select(R,2)`)
  await wait(300)
  await each('02-rebase-edit')
  await ui(`B.saveMessage(R); B.setOp(R,3,'fixup'); B.select(R,3)`)
  await wait(300)
  await each('03-rebase-list')
  await ui(`B.askStart(R,true)`)
  await wait(300)
  await each('04-rebase-confirm')
  await ui(`B.close(R)`)
  // ③ Stopped on a conflict: 「refactor: split out the math」 moved before 「fix: reason is required」.
  await ui(`await B.open(R, ${byMsg('feat: refund API')})`)
  await wait(800)
  await ui(`B.move(R,3,1); await B.start(R)`)
  await wait(2000)
  await ui(`S.setBand(R,undefined)`)
  await wait(500)
  await each('05-rebase-stopped')
  await ui(`await S.run(R,{kind:'seq',op:'rebase',step:'abort'},{confirmed:true})`)
  await wait(1500)
  // ④ 설정 › 저장소 with rules filled in.
  await ui(`await S.setRepoRules(R,{forcePush:false,protect:['main','release/*'],autoFetch:15}); S.toggleSettings(true,'repo')`)
  await wait(600)
  await each('06-settings-repo')
  await ui(`S.toggleSettings(false)`)
  // ⑤ PR 만들기 on a branch without a PR.
  await sw('feature/receipt')
  await ui(`P.openForm(R); P.setForm(R,{body:'## What\\nSend the receipt by email again\\n\\n## Checks\\n- [x] Tests'})`)
  await wait(500)
  await each('07-pr-form')
  await ui(`P.setForm(R,{confirm:true})`)
  await wait(300)
  await each('08-pr-confirm')
  await ui(`P.closeForm(R)`)
  // ⑥ gh not logged in: one line in the PR section.
  const dir = process.env.FAKE_GH_DIR
  if (dir) {
    writeFileSync(join(dir, 'auth'), '1')
    await ui(`await P.refresh(R)`)
    await wait(500)
    await each('09-pr-login')
  }
}

/** M4c: 충돌 미리 알림 and 별자리 움직임, through the same store calls the buttons make. */
async function smokeM4c(
  repo: string,
  themes: string[],
  send: (a: MenuAction) => void,
  store: <T>(body: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const Q = `const Q=window.__tailPredict.getState();const C=window.__tailConflict.getState();`
  const ui = <T>(body: string) => store<T>(`S.setFocus(R,null);S.setPreview(null);${Q}${body}`)
  const each = async (name: string, ms = 500) => {
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await wait(ms)
      await shot(`m4c-${name}-${t}`)
    }
    send({ type: 'theme', id: themes[0] })
  }
  const setFx = (kind: string) =>
    ui(`window.__tailStore.setState(s=>({tabs:s.tabs.map(x=>x.root===R?{...x,fx:{kind:'${kind}',at:Date.now()}}:x)}))`)
  // ① The band: wait for the trial merges (debounced after the first read).
  for (let i = 0; i < 80; i++) {
    if (await ui<boolean>(`return !!document.querySelector('.pdband')`)) break
    await wait(100)
  }
  await ui(`await S.select(R, T.refs.head.hash)`)
  await each('01-band', 1400)
  const found = await ui<string>(`return JSON.stringify(Q.repos[R].p.items.map(x=>[x.target,x.kind,x.state,x.ms,x.files.map(f=>f.path+' '+f.type+' '+JSON.stringify(f.ranges)).join(' · ')]))`)
  console.log(`smoke: predict ${found}`)
  writeFileSync(join(smokeOut!, 'm4c-predict.json'), found)
  // ② 파일 보기
  await ui(`Q.toggleFiles(R,true)`)
  await each('02-files')
  // ③ 미리 풀기 → it asks first.
  const into = `{kind:'merge',name:'origin/main',into:'feature/refund'}`
  await ui(`Q.toggleFiles(R,false); await S.run(R,${into})`)
  await each('03-confirm')
  // ④ … and stops on the conflict: the stars crash (mid-motion, then at rest).
  await ui(`S.setBand(R,undefined); await S.run(R,${into},{confirmed:true})`)
  await wait(1200)
  for (const t of themes) {
    send({ type: 'theme', id: t })
    // A new key replays the crash for this skin.
    await ui(`await C.refresh(R); const r=C.repos[R]; if(r&&r.c) window.__tailConflict.setState(s=>({repos:{...s.repos,[R]:{...r,c:{...r.c,key:r.c.key+'-${t}'}}}}))`)
    await wait(300)
    await shot(`m4c-04-clash-mid-${t}`)
    await wait(1000)
    await shot(`m4c-04-clash-${t}`)
  }
  send({ type: 'theme', id: themes[0] })
  await ui(`await S.run(R,{kind:'seq',op:'merge',step:'abort'},{confirmed:true})`)
  await wait(1500)
  // ⑤ 설정 › 움직임: every motion — mid-way, then at rest.
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await ui(`S.toggleSettings(true,'motion')`)
    await wait(480)
    await shot(`m4c-05-settings-mid-${t}`)
    await wait(1500)
    await shot(`m4c-05-settings-${t}`)
    await ui(`S.toggleSettings(false)`)
    await wait(200)
  }
  send({ type: 'theme', id: themes[0] })
  // ⑥ Cues. A commit for real (new star born, the polestar settles on the new row), then its Undo.
  writeFileSync(join(repo, 'NOTES.md'), 'Refund notes\n')
  await ui(`await S.run(R,{kind:'stage-all'})`)
  await wait(900)
  await ui(`await S.run(R,{kind:'commit',message:'docs: refund notes',amend:false})`)
  await wait(450)
  await shot('m4c-06-cue-commit-v3-01-midnight')
  await wait(1500)
  await ui(`await S.undo(R)`)
  await wait(450)
  await shot('m4c-07-cue-undo')
  await wait(1800)
  if (themes[1]) {
    send({ type: 'theme', id: themes[1] })
    await wait(300)
    await setFx('merge')
    await wait(500)
    await shot(`m4c-06-cue-merge-${themes[1]}`)
    send({ type: 'theme', id: themes[0] })
    await wait(1800)
  }
  // ⑦ fetch running: meteors fall (state set by hand — a local fetch is too quick to catch).
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await ui(`S.setRepoState(R,{running:'fetch',waiting:0,slow:false,progress:{phase:'Receiving objects',percent:40,count:'8/20'}})`)
    await wait(1000)
    await shot(`m4c-08-fetching-${t}`)
  }
  await ui(`S.setRepoState(R,{running:null,waiting:0,slow:false})`)
  send({ type: 'theme', id: themes[0] })
  await wait(600)
  // ⑧ 움직임 줄이기: the same band, standing still; the cue is not drawn.
  await ui(`S.setMotion('reduce')`)
  await wait(400)
  const mode = await ui<string>(`return document.documentElement.dataset.motion`)
  await setFx('commit')
  await wait(300)
  const cue = await ui<boolean>(`return !!document.querySelector('.fxcue')`)
  console.log(`smoke: motion reduce → data-motion=${mode} · cue drawn=${cue}`)
  writeFileSync(join(smokeOut!, 'm4c-reduce.txt'), `data-motion=${mode} cue=${cue}`)
  await each('09-reduce')
  await ui(`S.setMotion(undefined)`)
}

// M5 scenes. The repo is scripts/m4c-repo.sh (HEAD feature/refund, pushed; main collides on two files).
async function smokeM5(
  win: BrowserWindow,
  themes: string[],
  send: (a: MenuAction) => void,
  store: <T>(body: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const Q = `const Q=window.__tailPredict.getState();const C=window.__tailConflict.getState();const D=window.__tailDrop;const F=window.__tailFind;`
  const ui = <T>(body: string) =>
    store<T>(`S.setFocus(R,null);S.setPreview(null);${Q}${body}`).catch((e) => {
      console.log(`smoke: m5 step failed · ${String(e).slice(0, 200)} · ${body.slice(0, 80)}`)
      return undefined as T
    })
  const each = async (name: string, ms = 500) => {
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await wait(ms)
      await shot(`m5-${name}-${t}`)
    }
    send({ type: 'theme', id: themes[0] })
  }
  for (let i = 0; i < 80; i++) {
    if (await ui<boolean>(`return !!document.querySelector('.pdband')`)) break
    await wait(100)
  }
  await ui(`await S.select(R, T.refs.head.hash)`)
  // ① 좁은 창: buttons move into 「…」, nothing is cut off.
  const [w0, h0] = win.getSize()
  win.setSize(900, 720)
  await wait(700)
  await each('01-narrow')
  const tb = await ui<string>(`const t=document.querySelector('.tools');return JSON.stringify({sw:t.scrollWidth,cw:t.clientWidth,shown:[...t.querySelectorAll('.tb')].map(b=>b.getAttribute('aria-label'))})`)
  console.log(`smoke: toolbar 900 → ${tb}`)
  writeFileSync(join(smokeOut!, 'm5-toolbar.json'), tb)
  win.setSize(w0, h0)
  await wait(600)
  // ② ⌘K: a query that finds a branch, commits and files at once.
  send({ type: 'find' })
  await wait(300)
  await ui(`const i=document.querySelector('.findin input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'refund');i.dispatchEvent(new Event('input',{bubbles:true}))`)
  await wait(900)
  await each('02-find')
  await ui(`F.getState().toggle(false)`)
  send({ type: 'find' })
  await wait(400)
  await each('02-find-empty')
  await ui(`F.getState().toggle(false)`)
  // ③ 끌어 놓기: main held over feature/refund — they collide, the target's stars shake; then the menu.
  await ui(`D.getState().start(R,{kind:'local',name:'main'});D.getState().enter('refs/heads/feature/refund',{kind:'head',name:'feature/refund',head:true})`)
  await wait(900)
  await ui(`D.setState({over:'refs/heads/feature/refund'})`)
  const keys = await ui<string>(`return JSON.stringify({over:D.getState().over,clash:D.getState().clash,marks:[...document.querySelectorAll('.chip[data-drop]')].map(c=>c.textContent+':'+c.getAttribute('data-drop'))})`)
  console.log(`smoke: drop over → ${keys}`)
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await wait(350)
    await shot(`m5-03-drag-mid-${t}`)
  }
  send({ type: 'theme', id: themes[0] })
  await ui(`const c=[...document.querySelectorAll('[role=option] .chip')].find(e=>e.textContent.includes('feature/refund'));const r=c.getBoundingClientRect();D.getState().drop({kind:'head',name:'feature/refund',head:true},r.left+r.width/2,r.bottom+4)`)
  await wait(400)
  await each('03-drop-menu')
  await ui(`D.getState().closeMenu()`)
  // ④ 파일 보기 → a file opens the range diff (base...tip).
  await ui(`Q.toggleFiles(R,true)`)
  await wait(400)
  await ui(`document.querySelector('.pdp')?.click()`)
  await wait(900)
  await each('04-range-diff')
  await ui(`Q.toggleFiles(R,false); S.closeDiff && S.closeDiff(R)`)
  await wait(300)
  // ⑤ 3분할: 「편집기에서 열기」 next to the result.
  await ui(`await S.run(R,{kind:'merge',name:'origin/main',into:'feature/refund'},{confirmed:true})`)
  await wait(1500)
  await ui(`S.setBand(R,undefined); await C.refresh(R); await C.openMerge(R,'src/api/pay.ts')`)
  await wait(800)
  await each('05-merge-editor')
  await ui(`C.closeMerge(R); await S.run(R,{kind:'seq',op:'merge',step:'abort'},{confirmed:true})`)
  await wait(1500)
  // ⑥ push 거절 after amend: the remote still has the old commit → 강제 push… / 취소, not 「pull 후 다시 push」.
  await ui(`S.setBand(R,undefined); await S.run(R,{kind:'commit',message:'feat: subtract refunds from payments (fixed)',amend:true},{confirmed:true})`)
  await wait(900)
  await ui(`S.setBand(R,undefined); await S.run(R,{kind:'push',remote:'origin',branch:'feature/refund',setUpstream:false},{confirmed:true})`)
  await wait(1800)
  const band = await ui<string>(`return document.querySelector('.fband,.band,[class*=band]')?.textContent ?? ''`)
  console.log(`smoke: push band → ${band}`)
  writeFileSync(join(smokeOut!, 'm5-push-band.txt'), band)
  await each('06-push-force', 700)
  await ui(`S.setBand(R,undefined)`)
  // ⑦ 설정 › 일반 (also shows the darker backdrop).
  for (const t of themes) {
    send({ type: 'theme', id: t })
    await ui(`S.toggleSettings(true,'general')`)
    await wait(900)
    await shot(`m5-07-settings-general-${t}`)
    await ui(`S.toggleSettings(false)`)
    await wait(200)
  }
  send({ type: 'theme', id: themes[0] })
  // ⑧ 메뉴 막대 그림: the four frames, 4× for looking at.
  for (const [k, img] of Object.entries(trayFrames() ?? {})) writeFileSync(join(smokeOut!, `m5-08-tray-${k}.png`), img.resize({ height: 88 }).toPNG())
}
