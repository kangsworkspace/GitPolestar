// 계정 visual check (12-14) — scripts/smoke-account.sh. ⛔ Fake gh · fake brew only, git config in a
// temp file, clones from a local bare repository, push refusals from a local hook: nothing leaves
// the machine. Shoots every step in each theme (밤 · 낮):
//   01 시작 화면, gh missing + brew → 「gh 설치」 · 02 no brew → cli.github.com · 03 installing ·
//   04 시작 화면 → 「GitHub로 시작하기」 · 05 the code · 06 프로필 (noreply filled) · 07 첫 저장소 ·
//   08 복제 list · 09 cloned (avatar in the toolbar) · 10 empty screen with 복제 · 11 설정 › 계정
//   (logged in, --local mark) · 12 commit panel asking for name · email · 13 설정 › 계정 logged out ·
//   14 sidebar PR 칸 + PR sheet 「GitHub 로그인」 · 15 push refused, HTTPS → 「GitHub 로그인」 ·
//   16 SSH → 「터미널」 · 17 ⌘K 「github」
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { t } from '../shared/i18n'
import type { MenuAction } from '../shared/types'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function smokeAccount(
  out: string,
  themes: string[],
  send: (a: MenuAction) => void,
  js: <T>(code: string) => Promise<T>,
  shot: (name: string) => Promise<void>
): Promise<void> {
  const fake = process.env.FAKE_GH_DIR!
  const deny = process.env.TAIL_SMOKE_DENY ?? ''
  const notes: string[] = []
  const A = `window.__tailAccount.getState()`
  const S = `window.__tailStore.getState()`
  const each = async (name: string, ms = 450) => {
    for (const t of themes) {
      send({ type: 'theme', id: t })
      await wait(ms)
      await shot(`acc-${name}-${t}`)
    }
    send({ type: 'theme', id: themes[0] })
    await wait(150)
  }
  /** Click the first visible button whose text (or aria-label) includes `text`, inside `scope`. */
  const click = async (text: string, scope = 'document') => {
    const ok = await js<boolean>(
      `(()=>{const b=[...${scope}.querySelectorAll('button')].find(b=>!b.disabled&&((b.textContent||'').includes(${JSON.stringify(text)})||b.getAttribute('aria-label')===${JSON.stringify(text)}));if(b){b.click();return true}return false})()`
    )
    if (!ok) notes.push(`missing button: ${text}`)
    return ok
  }
  const until = async (cond: string, ms = 10000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      if (await js<boolean>(`!!(${cond})`)) return true
      await wait(100)
    }
    notes.push(`timed out: ${cond}`)
    return false
  }
  const id = { GIT_AUTHOR_NAME: 'mina', GIT_AUTHOR_EMAIL: 'mina@shop-web.test', GIT_COMMITTER_NAME: 'mina', GIT_COMMITTER_EMAIL: 'mina@shop-web.test' }
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...id } }).trim()
  const gcfg = process.env.GIT_CONFIG_GLOBAL!

  await until(`document.querySelector('.wl')`)
  // 01 · 02: no gh yet (TAIL_GH points at a file the fake brew will make).
  await js(`${A}.refresh()`)
  await wait(400)
  await each('01-start-install')
  const brew = process.env.TAIL_BREW
  process.env.TAIL_BREW = 'none'
  await js(`${A}.refresh()`)
  await wait(400)
  await each('02-start-link')
  process.env.TAIL_BREW = brew
  await js(`${A}.refresh()`)
  await wait(300)
  // 03: 「gh 설치」 → fake brew (2 s) → gh appears, not logged in.
  writeFileSync(join(fake, 'auth'), '1')
  writeFileSync(join(fake, 'login-delay'), '3')
  await click(t('account.installGh'))
  await wait(500)
  await each('03-installing', 250)
  await until(`${A}.auth&&${A}.auth.kind==='login'`, 15000)
  await wait(300)
  await each('04-start')
  // 05: 「GitHub로 시작하기」 → the code (gh waits 3 s for the 「browser」).
  await click(t('welcome.github'))
  await until(`document.querySelector('[data-testid=login-code]')`)
  await each('05-code', 300)
  // 06: done by itself → 프로필.
  await until(`${A}.welcome==='profile'`, 15000)
  await wait(500)
  await each('06-profile')
  notes.push(`profile fields: ${await js<string>(`[...document.querySelectorAll('.wl input')].map(i=>i.value).join(' | ')`)}`)
  await click(t('welcome.done'), `document.querySelector('.wl')`)
  await until(`${A}.welcome==='repo'`)
  await wait(300)
  await each('07-first-repo')
  // 08 · 09: 복제 → the list → shop-web → cloned into TAIL_PICK_DIR → a tab.
  await click(t('clone.do'))
  await until(`document.querySelector('.clr')`)
  await wait(300)
  await each('08-clone')
  await click('mina/shop-web', `document.querySelector('.cls')`)
  await until(`${S}.tabs.length>0 && document.querySelectorAll('.row').length>1`, 20000)
  await wait(1200)
  await each('09-cloned', 600)
  const root = await js<string>(`${S}.active`)
  notes.push(`cloned to ${root} · welcome=${await js<string>(`${S}.settings.welcome`)}`)
  // 10: empty screen (new tab) offers 복제 next to 저장소 열기 when logged in.
  await js(`${S}.activate(null)`)
  await wait(500)
  await each('10-empty-clone')
  await js(`${S}.activate(${JSON.stringify(root)})`)
  await wait(600)
  // 11: 설정 › 계정, logged in; this repository has its own email (--local) → the mark.
  git(root, 'config', '--local', 'user.email', 'mina@work.test')
  await js(`${S}.toggleSettings(true,'account')`)
  await wait(900)
  await each('11-settings')
  await js(`${S}.toggleSettings(false)`)
  git(root, 'config', '--local', '--unset', 'user.email')
  // 12: no name · email anywhere → the commit panel asks, GitHub's values filled in.
  writeFileSync(gcfg, '')
  writeFileSync(join(root, 'pay.ts'), 'export const pay = 4\n')
  git(root, 'add', '--', 'pay.ts')
  await js(`(async()=>{const s=${S};await s.reload(s.active)})()`)
  await wait(900)
  await js(`(async()=>{const s=${S};const t=s.tabs.find(x=>x.root===s.active);await s.select(t.root,t.list[0].hash);s.setDraft(t.root,{summary:'fix: payment 4'})})()`)
  await wait(400)
  await js(`${A}.loadIdentity(${JSON.stringify(root)})`)
  await wait(700)
  await each('12-commit-ask')
  // 13: 로그아웃 → 설정 › 계정 shows the login again.
  await js(`${A}.logout()`)
  await wait(500)
  await js(`${S}.toggleSettings(true,'account')`)
  await wait(700)
  await each('13-settings-login')
  await js(`${S}.toggleSettings(false)`)
  // 14: sidebar PR 칸 + PR sheet: 「GitHub 로그인」 in place of 「터미널」.
  await js(`window.__tailPr.getState().refresh(${JSON.stringify(root)})`)
  await wait(600)
  await js(`window.__tailPr.getState().openForm(${JSON.stringify(root)})`)
  await wait(600)
  await each('14-pr-login')
  await js(`window.__tailPr.getState().closeForm(${JSON.stringify(root)})`)
  // 15 · 16: push refused for credentials (local hook) — HTTPS github.com vs SSH.
  if (deny) {
    git(root, 'commit', '-q', '-m', 'fix: payment 4')
    git(root, 'remote', 'set-url', 'origin', 'https://github.com/mina/shop-web.git')
    git(root, 'config', 'remote.origin.pushurl', deny)
    await js(`(async()=>{const s=${S};await s.reload(s.active)})()`)
    await wait(800)
    await js(`(async()=>{const s=${S};await s.run(s.active,{kind:'push',remote:'origin',branch:'main',setUpstream:false},{confirmed:true})})()`)
    await until(`document.querySelector('.strip.err')`)
    await wait(600)
    await each('15-band-https')
    notes.push(`https band: ${await js<string>(`document.querySelector('.strip.err')?.textContent??''`)}`)
    await js(`(()=>{const s=${S};s.setBand(s.active,undefined)})()`)
    git(root, 'remote', 'set-url', 'origin', 'git@github.com:mina/shop-web.git')
    await js(`(async()=>{const s=${S};await s.run(s.active,{kind:'push',remote:'origin',branch:'main',setUpstream:false},{confirmed:true})})()`)
    await until(`document.querySelector('.strip.err')`)
    await wait(600)
    await each('16-band-ssh')
    notes.push(`ssh band: ${await js<string>(`document.querySelector('.strip.err')?.textContent??''`)}`)
    await js(`(()=>{const s=${S};s.setBand(s.active,undefined)})()`)
  }
  // 17: ⌘K with 「github」.
  send({ type: 'find' })
  await wait(300)
  await js(`(()=>{const i=document.querySelector('.findin input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(i,'git');i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await wait(700)
  await each('17-find')
  await js(`window.__tailFind.getState().toggle(false)`)
  writeFileSync(join(out, 'account-notes.txt'), notes.join('\n'))
}
