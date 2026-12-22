// 별자리 (브랜드 컨셉, 결정 2026-12-13) → 앱 에셋. 다듬은 그림의 정본은 이 스크립트다.
//   node scripts/brand-assets.mjs              장면 넷 · 마크 (renderer) + 앱 아이콘 · 메뉴 막대 (build/)
//   node scripts/brand-assets.mjs --no-raster  SVG 만 (PNG · icns 는 Chrome + sips + iconutil 이 필요)
//   node scripts/brand-assets.mjs --preview <dir>   앱 테마 둘(밤 · 낮)로 칠한 확인 장 (PNG) — 직접 열어 본다
//   별자리 움직임(M4c) 그림 20장 → src/renderer/src/assets/brand/fx/*.svg
//
// 다듬은 것 (2026-12-13):
// - 장면 색은 --sc-* 테마 토큰만 쓴다 (fallback 색 없음 → test/tokens.test.ts). 별은 --sc-star — 테마의 warn 이 아니다
//   (밝은 테마에서 warn 은 갈색이라 별이 갈색으로 보였다). 장면마다 옅은 밤하늘(--sc-sky) 한 조각을 깐다.
// - 띠 · 토스트용 작은 판(-sm): 주제만 잘라(viewBox) 선을 굵게, 먼지는 뺀다 — 56px 안팎에서 별이 보이게.
// - 반짝임은 class(tw · pole · comet · ln = 성공 때 그어지는 선)만 달고 움직임은 styles.css 가 「동작 줄이기」를 보고 정한다.
// - 앱 아이콘은 16 · 32px 전용 판을 따로 그린다 (선 굵게 · 별 크게 · 먼지 없음).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'src/renderer/src/assets/brand')
const BUILD = join(ROOT, 'build')
const SQ = readFileSync(join(ROOT, 'assets-src/squircle.txt'), 'utf8').trim()
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const f = (n) => +n.toFixed(1)
const sc = (n) => `var(--sc-${n})`

/** 4갈래 별. k = 허리 굵기 (작을수록 뾰족). */
export function sparkle(x, y, r, k = 0.24) {
  const a = r * k
  return `M${f(x)} ${f(y - r)}Q${f(x + a)} ${f(y - a)} ${f(x + r)} ${f(y)}Q${f(x + a)} ${f(y + a)} ${f(x)} ${f(y + r)}Q${f(x - a)} ${f(y + a)} ${f(x - r)} ${f(y)}Q${f(x - a)} ${f(y - a)} ${f(x)} ${f(y - r)}Z`
}

// ───────────────────────── 장면 (320×240, 작은 판은 4:3 으로 잘라 냄)
function sceneSvg(k, body, { sm, view }) {
  const vb = sm ? view : '0 0 320 240'
  return `<svg class="sc-${k}${sm ? ' sm' : ''}" xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`
}
const sky = (id, cx, cy, rx, ry, o) =>
  `<defs>${halos(o)}<radialGradient id="${id}"><stop offset="0" stop-color="${sc('sky')}"/><stop offset=".62" stop-color="${sc('sky')}"/><stop offset="1" stop-color="${sc('sky')}" stop-opacity="0"/></radialGradient></defs><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#${id})"/>`
const dust = (pts, sm) =>
  sm ? '' : pts.map(([x, y, r], i) => `<circle class="tw t${i % 3}" cx="${x}" cy="${y}" r="${r}" fill="${sc('mute')}" opacity=".7"/>`).join('')
/** 둥근 빛 (가운데 진하고 가장자리로 사라짐). 평평한 원은 어두운 테마에서 탁한 얼룩이 됐다. */
const halos = (o) =>
  ['glow', 'acc', 'err']
    .map((c) => `<radialGradient id="${o.id}-${c}"><stop offset="0" stop-color="${sc(c)}" stop-opacity=".55"/><stop offset=".45" stop-color="${sc(c)}" stop-opacity=".22"/><stop offset="1" stop-color="${sc(c)}" stop-opacity="0"/></radialGradient>`)
    .join('')
const halo = (x, y, r, o, c = 'glow', cls = '') => `<circle${cls ? ` class="${cls}"` : ''} cx="${x}" cy="${y}" r="${f(r)}" fill="url(#${o.id}-${c})"/>`
/** 빛나는 별: 후광 + 테두리 두른 4갈래. */
const star = (x, y, r, o, fill = sc('star'), cls = '') =>
  `${halo(x, y, r * 2.3, o)}<path${cls ? ` class="${cls}"` : ''} d="${sparkle(x, y, r)}" fill="${fill}" stroke="${sc('ink')}" stroke-width="${f(o.w * 2.6)}"/>`
/** 아직 안 뜬 별: 점선 테두리만. */
const ghost = (x, y, r, o) => `<path d="${sparkle(x, y, r)}" stroke="${sc('mute')}" stroke-width="${f(o.w * 2.2)}" stroke-dasharray="${f(o.w * 3.5)} ${f(o.w * 3.5)}"/>`
const link = (pts, o, dash = '', cls = '') =>
  `<path${cls ? ` class="${cls}" pathLength="1"` : ''} d="M${pts.map((p) => p.join(' ')).join('L')}" stroke="${sc('line')}" stroke-width="${f(o.w * 2.6)}" opacity=".7"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
const glint = (x, y, r, fill) => `<path class="tw t1" d="${sparkle(x, y, r, 0.2)}" fill="${fill}"/>`
const badge = (x, y, r, fill, inner) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>${inner}`

const SCENES = {
  // 빈 화면: 망원경이 아직 별이 뜨지 않은 하늘(점선 별)을 본다
  empty: {
    view: '0 0 320 240',
    draw: (o) => {
      const x = 92, y = 150
      const scope = `<g><path stroke="${sc('ink')}" stroke-width="4" d="M${x} ${y}L${x - 30} ${y + 58}M${x} ${y}L${x + 2} ${y + 62}M${x} ${y}L${x + 32} ${y + 56}"/>
<g transform="rotate(-34 ${x} ${y - 8})"><rect x="${x - 54}" y="${y - 22}" width="112" height="28" rx="9" fill="${sc('l0')}" stroke="${sc('ink')}" stroke-width="3"/>
<rect x="${x + 52}" y="${y - 27}" width="15" height="38" rx="4.5" fill="${sc('f2')}" stroke="${sc('ink')}" stroke-width="3"/><rect x="${x - 67}" y="${y - 15}" width="15" height="14" rx="3.5" fill="${sc('f2')}" stroke="${sc('ink')}" stroke-width="3"/>
<path stroke="${sc('f1')}" stroke-width="3.2" opacity=".5" d="M${x - 44} ${y - 15}H${x + 40}"/></g>
<circle cx="${x}" cy="${y - 2}" r="6.5" fill="${sc('f3')}" stroke="${sc('ink')}" stroke-width="3"/></g>`
      return `${sky('sc-empty-sky', 210, 88, 112, 80, o)}${dust([[150, 30, 2], [300, 136, 2.2], [130, 90, 1.7], [282, 196, 2], [306, 30, 1.8], [40, 60, 1.8]], false)}
${link([[188, 56], [252, 84], [230, 140]], o, '1 9')}${ghost(188, 56, 15, o)}${ghost(252, 84, 12, o)}${ghost(230, 140, 13, o)}
${glint(286, 46, 7, sc('star'))}
<ellipse cx="96" cy="212" rx="58" ry="5.5" fill="${sc('sh')}"/>${scope}`
    }
  },
  // 진행 중: 혜성이 다음 별(점선)까지 선을 긋는다
  busy: {
    view: '20 30 280 210',
    draw: (o) =>
      `${sky(o.id + '-sky', 160, 128, 150, 100, o)}${dust([[40, 60, 2], [292, 178, 2.2], [150, 212, 1.8], [84, 102, 1.6], [240, 200, 1.8]], o.sm)}
${link([[50, 190], [110, 122], [176, 152]], o)}${link([[176, 152], [266, 64]], o, `${f(o.w * 2)} ${f(o.w * 9)}`)}
${ghost(266, 64, 16, o)}
<g class="comet"><path d="M176 152L222 108" stroke="${sc('acc')}" stroke-width="${f(o.w * 5)}" opacity=".28"/><path d="M194 135L222 108" stroke="${sc('acc')}" stroke-width="${f(o.w * 7)}" opacity=".5"/>
<circle cx="227" cy="103" r="${o.sm ? 13 : 10}" fill="${sc('acc')}" stroke="${sc('ink')}" stroke-width="${f(o.w * 3)}"/><circle cx="${o.sm ? 223 : 224}" cy="${o.sm ? 99 : 100}" r="${o.sm ? 4 : 3}" fill="${sc('f1')}" opacity=".85"/></g>
${star(50, 190, o.sm ? 17 : 13, o, sc('star'), 'tw t0')}${star(110, 122, o.sm ? 21 : 17, o)}${star(176, 152, o.sm ? 18 : 14, o, sc('star'), 'tw t2')}`
  },
  // 성공: 별자리가 다 이어졌다 — 맨 위 북극성(= HEAD, 강조색)
  success: {
    view: '24 8 284 213',
    draw: (o) =>
      `${sky(o.id + '-sky', 150, 118, 150, 104, o)}${dust([[30, 46, 2], [300, 196, 2.2], [140, 214, 1.8], [292, 96, 1.6], [250, 30, 1.8]], o.sm)}
${link([[58, 192], [100, 130], [68, 74], [198, 54]], o, '', 'ln')}${link([[100, 130], [172, 116], [198, 54]], o, '', 'ln l2')}
${halo(198, 54, o.sm ? 62 : 56, o, 'acc', 'pole-glow')}
${star(58, 192, o.sm ? 17 : 13, o)}${star(100, 130, o.sm ? 21 : 17, o)}${star(68, 74, o.sm ? 16 : 13, o, sc('star'), 'tw t1')}${star(172, 116, o.sm ? 18 : 14, o)}
<path class="pole" d="${sparkle(198, 54, o.sm ? 30 : 25, 0.22)}" fill="${sc('acc')}" stroke="${sc('ink')}" stroke-width="${f(o.w * 2.8)}"/><circle cx="198" cy="54" r="${o.sm ? 5 : 4}" fill="${sc('f1')}" opacity=".9"/>
${badge(266, 150, o.sm ? 24 : 19, sc('ok'), `<path stroke="${sc('f1')}" stroke-width="${o.sm ? 5.5 : 4.4}" d="${o.sm ? 'M255 150.5L262.5 158L277.5 142' : 'M257 150.5L263.5 157L275 144'}"/>`)}
${o.sm ? '' : `${glint(240, 70, 6, sc('l1'))}${glint(134, 184, 5, sc('l0'))}`}`
  },
  // 충돌: 별똥별 둘이 부딪혔다
  conflict: {
    view: '26 36 280 210',
    draw: (o) => {
      const cx = 166, cy = 124
      const burst =
        Array.from({ length: 16 }, (_, i) => {
          const a = (i * Math.PI) / 8 - Math.PI / 2, r = i % 2 ? 15 : o.sm ? 36 : 31
          return `${i ? 'L' : 'M'}${f(cx + Math.cos(a) * r)} ${f(cy + Math.sin(a) * r)}`
        }).join('') + 'Z'
      return `${sky(o.id + '-sky', 166, 130, 150, 100, o)}${dust([[40, 196, 2], [292, 204, 2.2], [120, 34, 1.8], [250, 34, 1.6]], o.sm)}
<path d="M44 58L136 110" stroke="${sc('l0')}" stroke-width="${f(o.w * 5)}" opacity=".3"/><path d="M88 84L136 110" stroke="${sc('l0')}" stroke-width="${f(o.w * 8)}" opacity=".6"/>
<path d="M292 66L198 112" stroke="${sc('l1')}" stroke-width="${f(o.w * 5)}" opacity=".3"/><path d="M246 88L198 112" stroke="${sc('l1')}" stroke-width="${f(o.w * 8)}" opacity=".6"/>
${halo(cx, cy, o.sm ? 66 : 60, o, 'err')}
<path class="burst" d="${burst}" fill="${sc('err')}" stroke="${sc('ink')}" stroke-width="${f(o.w * 3)}"/><circle cx="${cx}" cy="${cy}" r="${o.sm ? 8 : 7}" fill="${sc('lamp')}"/>
<path stroke="${sc('mute')}" stroke-width="${f(o.w * 3)}" d="M144 170l-7 12M166 176v14M188 170l7 12"/>
${badge(268, 170, o.sm ? 23 : 18, sc('err'), `<path stroke="${sc('f1')}" stroke-width="${o.sm ? 5.5 : 4.4}" d="M268 ${o.sm ? 159 : 161}V${o.sm ? 172 : 171}"/><circle cx="268" cy="${o.sm ? 180.5 : 178.5}" r="${o.sm ? 3.3 : 2.7}" fill="${sc('f1')}"/>`)}`
    }
  }
}

// ───────────────────────── 별자리 움직임 (M4c) — git 동작마다 하나. 64×48 (작은 장면과 같은 4:3).
// 그림만 여기서 그린다. 움직임은 src/renderer/src/motion.css 가 class 로 붙인다 (a · b · c … 는 그 이름표).
// 움직임 목록 · 말은 src/shared/motion.ts (MOTIONS) — 시험이 두 목록을 맞춘다.
const FW = 1.15
const fdefs = (k) =>
  `<defs>${['glow', 'acc', 'err', 'ok'].map((c) => `<radialGradient id="sc-fx-${k}-${c}"><stop offset="0" stop-color="${sc(c)}" stop-opacity=".6"/><stop offset=".5" stop-color="${sc(c)}" stop-opacity=".2"/><stop offset="1" stop-color="${sc(c)}" stop-opacity="0"/></radialGradient>`).join('')}<radialGradient id="sc-fx-${k}-sky"><stop offset="0" stop-color="${sc('sky')}"/><stop offset=".6" stop-color="${sc('sky')}"/><stop offset="1" stop-color="${sc('sky')}" stop-opacity="0"/></radialGradient></defs><ellipse cx="32" cy="24" rx="33" ry="25" fill="url(#sc-fx-${k}-sky)"/>`
const fhalo = (k, x, y, r, c = 'glow', cls = '') => `<circle${cls ? ` class="${cls}"` : ''} cx="${x}" cy="${y}" r="${r}" fill="url(#sc-fx-${k}-${c})"/>`
/** 별 하나 (후광 없이). 움직일 별은 <g class> 로 감싼다. */
const fstar = (x, y, r, fill = sc('star'), k = 0.26) => `<path d="${sparkle(x, y, r, k)}" fill="${fill}" stroke="${sc('ink')}" stroke-width="${FW}"/>`
const fg = (cls, body) => `<g class="${cls}">${body}</g>`
const fline = (d, cls = '', dash = '') =>
  `<path${cls ? ` class="${cls}" pathLength="1"` : ''} d="${d}" stroke="${sc('line')}" stroke-width="${FW * 1.3}" opacity=".8"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
const fghost = (x, y, r, cls = '') => `<path${cls ? ` class="${cls}"` : ''} d="${sparkle(x, y, r)}" stroke="${sc('mute')}" stroke-width="${FW}" stroke-dasharray="1.6 1.6"/>`
const fdot = (x, y, r, cls = 'tw t0') => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}" fill="${sc('mute')}" opacity=".7"/>`
/** 성운: 나선 팔 둘 · 안에 잔별. 뒤(neb)와 앞(nebf) 사이로 별이 들고 난다 */
const nebula = (x, y) =>
  `<g class="neb"><ellipse cx="${x}" cy="${y}" rx="19" ry="8" fill="${sc('l0')}" opacity=".2"/><ellipse cx="${x - 6}" cy="${y - 1}" rx="10" ry="5.5" fill="${sc('acc')}" opacity=".22"/><ellipse cx="${x + 7}" cy="${y + 1}" rx="10" ry="5" fill="${sc('l1')}" opacity=".26"/><path d="M${x + 1} ${y - 1.5}C${x + 8} ${y - 5} ${x + 17} ${y - 3} ${x + 17} ${y + 1}" stroke="${sc('l1')}" stroke-width="${FW * 1.5}" opacity=".75"/></g>`
const nebulaFront = (x, y) =>
  `<g class="neb"><path d="M${x - 1} ${y + 1.5}C${x - 8} ${y + 5} ${x - 17} ${y + 3} ${x - 17} ${y - 1}" stroke="${sc('l0')}" stroke-width="${FW * 1.5}" opacity=".75"/><path d="M${x - 9} ${y - 3.5}C${x - 4} ${y - 6} ${x + 2} ${y - 5.5} ${x + 5} ${y - 4}M${x + 9} ${y + 3.5}C${x + 4} ${y + 6} ${x - 2} ${y + 5.5} ${x - 5} ${y + 4}" stroke="${sc('line')}" stroke-width="${FW}" opacity=".5"/><circle cx="${x + 12}" cy="${y - 1}" r=".8" fill="${sc('star')}"/><circle cx="${x - 11}" cy="${y + 0.5}" r=".9" fill="${sc('star')}"/></g>`
/** 별똥별: 머리가 별, 꼬리는 가늘어진다. (x, y) = 내려앉는 자리 */
const fmeteor = (x, y) =>
  `<path d="M${x - 1.6} ${y - 1.6}L${x + 14} ${y - 14}L${x + 1.6} ${y + 1.6}Z" fill="${sc('acc')}" opacity=".3"/><path d="M${x - 1} ${y - 1}L${x + 9} ${y - 9}L${x + 1} ${y + 1}Z" fill="${sc('acc')}" opacity=".6"/><path d="${sparkle(x, y, 4)}" fill="${sc('acc')}"/>`

const FX = {
  // 커밋: 새 별이 반짝 태어나 앞 별과 이어진다
  commit: (k) => `${fdot(54, 38, 1)}${fdot(8, 10, 0.9, 'tw t1')}
${fline('M16 34L40 18', 'a')}${fstar(16, 34, 4.5)}
<circle class="c" cx="40" cy="18" r="6" stroke="${sc('star')}" stroke-width="${FW}"/>${fhalo(k, 40, 18, 13, 'glow', 'h')}${fg('b', fstar(40, 18, 7.5))}`,
  // 브랜치: 별에서 작은 별이 갈라져 나온다
  branch: (k) => `${fdot(52, 40, 1)}${fline('M8 40L20 30', '')}${fline('M20 30L46 15', 'a')}
${fstar(8, 40, 3.5)}${fhalo(k, 20, 30, 12)}${fstar(20, 30, 6.5)}${fg('b', fstar(46, 15, 4.8, sc('l1')))}`,
  // merge: 두 별이 합쳐져 한층 밝게 빛난다
  merge: (k) => `${fdot(8, 40, 1)}${fdot(56, 8, 0.9, 'tw t1')}
${fg('a', fstar(14, 24, 5, sc('l0')))}${fg('b', fstar(50, 24, 5, sc('l1')))}
${fhalo(k, 32, 24, 20, 'glow', 'h')}<circle class="d" cx="32" cy="24" r="8" stroke="${sc('star')}" stroke-width="${FW}"/>${fg('c', fstar(32, 24, 8.5))}`,
  // rebase: 별이 궤도를 옮겨 새 자리에 앉는다 (옛 자리는 점선으로 남았다 사라짐)
  rebase: (k) => `${fdot(56, 40, 1)}
<path class="o" pathLength="1" d="M14 36Q12 10 38 12" stroke="${sc('mute')}" stroke-width="${FW}" stroke-dasharray=".04 .04"/>
${fghost(14, 36, 5, 'g')}${fline('M50 32L38 12', 'a')}${fstar(50, 32, 5)}${fhalo(k, 38, 12, 11, 'glow', 'h')}${fg('b', fstar(38, 12, 6))}`,
  // cherry-pick: 별 하나를 집어 다른 별자리로 옮긴다 (원래 별은 그대로 — 복사)
  cherry: (k) => `${fline('M8 38L18 22')}${fstar(8, 38, 3.5)}${fstar(18, 22, 5)}
${fline('M54 36L46 16', 'a')}${fstar(54, 36, 4)}${fhalo(k, 46, 16, 11, 'glow', 'h')}${fg('b', fstar(46, 16, 5))}`,
  // revert: 별빛이 거꾸로 흘러 옅어진다
  revert: (k) => `${fdot(10, 38, 1)}${fline('M12 34L32 22')}${fg('a', fstar(12, 34, 4))}
${fhalo(k, 32, 22, 15, 'glow', 'h')}${fghost(32, 22, 7.5)}${fg('b', fstar(32, 22, 7.5))}
${fg('s', `<path d="${sparkle(32, 22, 4)}" fill="${sc('acc')}"/>`)}`,
  // reset: 별들이 희미해지며 뒤로 물러난다
  reset: (k) => `${fline('M12 34L30 26', 'a2')}${fline('M30 26L50 16', 'a')}${fhalo(k, 12, 34, 11)}${fstar(12, 34, 5.5)}
${fg('b', fstar(30, 26, 4.8))}${fg('c', fstar(50, 16, 4.8))}`,
  // push: 내 별이 하늘로 올라가 별자리의 빈자리를 채우고 이어진다 (결정 12-22). 아래 = 내 컴퓨터, 위 = 원격.
  // a 의 길은 motion.css 의 offset-path 와 같다 (test/motion.test.ts)
  push: (k) => `<path d="M6 30H58" stroke="${sc('mute')}" stroke-width="1" stroke-dasharray="1.5 3" opacity=".6"/>
${fline('M12 12L29 16')}${fline('M29 16L48 10', 'd')}${fstar(12, 12, 4)}${fstar(29, 16, 4.4)}${fghost(48, 10, 6, 'g')}
<path class="a" pathLength="1" d="M26 40Q46 38 48 10" stroke="${sc('acc')}" stroke-width="${FW * 1.7}"/>
${fhalo(k, 48, 10, 13, 'acc', 'h')}<circle class="c" cx="48" cy="10" r="6" stroke="${sc('acc')}" stroke-width="${FW}"/>
${fg('b', fstar(0, 0, 5.6, sc('acc')))}${fg('s', fstar(26, 40, 5.6, sc('acc')))}`,
  // fetch: 별똥별이 내려와 옅은 별로 앉는다 — 아직 내 별자리 밖
  fetch: (k) => `${fline('M10 38L24 30')}${fstar(10, 38, 3.5)}${fstar(24, 30, 5)}
${fg('a', fmeteor(46, 20))}
${fg('b', fghost(46, 20, 5.5))}`,
  // pull: 별똥별이 내려와 내 별자리에 이어진다
  pull: (k) => `${fline('M10 38L24 30')}${fline('M24 30L44 18', 'c')}${fstar(10, 38, 3.5)}${fstar(24, 30, 5)}
${fg('a', fmeteor(44, 18))}
${fhalo(k, 44, 18, 11, 'glow', 'h')}${fg('b', fstar(44, 18, 5.5))}`,
  // stash: 별을 성운 주머니에 넣는다
  stash: (k) => `${fdot(10, 10, 1)}${fdot(56, 12, 0.9, 'tw t1')}${nebula(32, 36)}${fg('c', fstar(32, 36, 2.6))}${fg('b', fstar(32, 12, 5.5))}${nebulaFront(32, 36)}`,
  // pop: 성운에서 별이 다시 나온다
  pop: (k) => `${fdot(10, 10, 1)}${fdot(56, 12, 0.9, 'tw t1')}${nebula(32, 36)}${fg('c', fstar(32, 36, 2.6))}${fhalo(k, 32, 12, 11, 'glow', 'h')}${fg('b', fstar(32, 12, 5.5))}${nebulaFront(32, 36)}`,
  // tag: 이름 붙은 별이 한 번 크게 빛난다
  tag: (k) => `${fdot(8, 40, 1)}${fline('M10 40L26 26')}${fstar(10, 40, 3.5)}
${fhalo(k, 26, 26, 17, 'glow', 'h')}${fg('b', fstar(26, 26, 7))}
<path class="a" pathLength="1" d="M33 21L41 15" stroke="${sc('line')}" stroke-width="${FW}"/><g class="c"><rect x="40" y="10" width="18" height="8" rx="2.5" fill="${sc('f2')}" stroke="${sc('ink')}" stroke-width="${FW}"/><path class="d" pathLength="1" d="M44 14H54" stroke="${sc('mute')}" stroke-width="${FW * 1.4}"/></g>`,
  // 지우기: 별이 조용히 사라진다
  delete: (k) => `${fline('M12 36L32 24', 'a')}${fstar(12, 36, 4)}${fg('b', fstar(32, 24, 6))}
${fg('d1', `<path d="${sparkle(32, 24, 2.2)}" fill="${sc('star')}"/>`)}${fg('d2', `<path d="${sparkle(32, 24, 1.8)}" fill="${sc('star')}"/>`)}${fg('d3', `<path d="${sparkle(32, 24, 2)}" fill="${sc('star')}"/>`)}`,
  // Undo: 북극성을 두고 하늘이 거꾸로 돌아 별자리가 전 모습으로 (결정 12-22). 꼬리는 별이 온 길, 100도
  undo: (k) => {
    const at = (r, deg) => [f(32 + r * Math.cos((deg * Math.PI) / 180)), f(25 + r * Math.sin((deg * Math.PI) / 180))]
    const sky = [[12.5, 205, 3.6], [17, 262, 4.2], [20.5, 318, 4.6], [14, 20, 3.4]]
    return `${sky.map(([r, deg]) => `<path class="a" pathLength="1" d="M${at(r, deg).join(' ')}A${r} ${r} 0 0 1 ${at(r, deg + 100).join(' ')}" stroke="${sc('star')}" stroke-width="${FW * 1.15}"/>`).join('')}
${fline(`M${sky.map(([r, deg]) => at(r, deg).join(' ')).join('L')}`, 'c')}${fg('b', sky.map(([r, deg, size]) => fstar(...at(r, deg), size)).join(''))}
${fhalo(k, 32, 25, 12, 'acc', 'h')}${fg('d', fstar(32, 25, 6.2, sc('acc')))}`
  },
  // 충돌 예상: 두 별이 서로 끌려 가까워진다 — 아직 안 부딪힘
  approach: (k) => `${fdot(8, 10, 1)}${fdot(56, 40, 0.9, 'tw t1')}
<path class="p" d="M22 24H42" stroke="${sc('err')}" stroke-width="${FW}" stroke-dasharray="1.4 2.2" opacity=".75"/>
${fg('a', `${fhalo(k, 20, 24, 10, 'glow')}${fstar(20, 24, 6, sc('l0'))}`)}${fg('b', `${fhalo(k, 44, 24, 10, 'glow')}${fstar(44, 24, 6, sc('l1'))}`)}`,
  // 충돌: 두 별이 부딪쳐 불꽃이 튄다
  clash: (k) => {
    const burst = Array.from({ length: 12 }, (_, i) => {
      const a = (i * Math.PI) / 6 - Math.PI / 2, r = i % 2 ? 4.5 : 11
      return `${i ? 'L' : 'M'}${f(32 + Math.cos(a) * r)} ${f(24 + Math.sin(a) * r)}`
    }).join('') + 'Z'
    return `${fg('a', `<path d="M4 14L18 21" stroke="${sc('l0')}" stroke-width="${FW * 2}" opacity=".4"/>${fstar(22, 23, 5.5, sc('l0'))}`)}
${fg('b', `<path d="M60 14L46 21" stroke="${sc('l1')}" stroke-width="${FW * 2}" opacity=".4"/>${fstar(42, 23, 5.5, sc('l1'))}`)}
${fhalo(k, 32, 24, 20, 'err', 'h')}${fg('c', `<path d="${burst}" fill="${sc('err')}" stroke="${sc('ink')}" stroke-width="${FW}"/><circle cx="32" cy="24" r="2.4" fill="${sc('lamp')}"/>`)}
${fg('d1', `<path d="M27 33l-2 4" stroke="${sc('err')}" stroke-width="${FW * 1.2}"/>`)}${fg('d2', `<path d="M37 33l2 4" stroke="${sc('err')}" stroke-width="${FW * 1.2}"/>`)}${fg('d3', `<path d="M32 12v-4" stroke="${sc('err')}" stroke-width="${FW * 1.2}"/>`)}`
  },
  // 해결: 두 별 사이에 별자리 선이 그어진다
  resolve: (k) => `${fdot(8, 40, 1)}${fdot(56, 8, 0.9, 'tw t1')}
<path class="a" pathLength="1" d="M18 26L46 20" stroke="${sc('ok')}" stroke-width="${FW * 1.8}"/>
${fhalo(k, 18, 26, 11, 'glow', 'h')}${fhalo(k, 46, 20, 11, 'glow', 'h h2')}${fg('b', fstar(18, 26, 6, sc('l0')))}${fg('c', fstar(46, 20, 6, sc('l1')))}`,
  // PR: 내 별이 큰 별자리로 선을 뻗는다 — 닿은 별이 한 번 울린다 (합쳐 달라는 청)
  pr: (k) => `${fdot(56, 10, 0.9, 'tw t1')}${fline('M8 30L26 16')}${fstar(8, 30, 3.5, sc('l0'))}
<path class="a" pathLength="1" d="M48 36L26 16" stroke="${sc('acc')}" stroke-width="${FW * 1.6}"/>
<circle class="c" cx="26" cy="16" r="6" stroke="${sc('star')}" stroke-width="${FW}"/>${fhalo(k, 26, 16, 12, 'glow', 'h')}${fstar(26, 16, 6, sc('l0'))}${fg('b', fstar(48, 36, 5, sc('l1')))}`,
  // 새로고침: 별들이 차례로 다시 켜진다
  reload: (k) => `${fdot(54, 38, 1)}${fdot(8, 10, 0.9, 'tw t1')}${fline('M12 36L30 24', 'a')}${fline('M30 24L50 14', 'a2')}
${fg('b', fstar(12, 36, 4.5))}${fg('c', fstar(30, 24, 5.5))}${fhalo(k, 50, 14, 11, 'glow', 'h')}${fg('d', fstar(50, 14, 6))}`
}

export function motionGlyphs() {
  const out = {}
  for (const [k, draw] of Object.entries(FX)) {
    out[k] = `<svg class="fx fx-${k}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48" fill="none" stroke-linecap="round" stroke-linejoin="round">${fdefs(k)}${draw(k).replace(/\n/g, '')}</svg>\n`
  }
  return out
}

// ───────────────────────── 마크 (탭 · 제목 막대, 64 격자, currentColor + 북극성만 강조색)
function markSvg() {
  const s = (x, y, r) => `<path d="${sparkle(x, y, r, 0.22)}" fill="currentColor"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" stroke-linecap="round" stroke-linejoin="round"><path stroke="currentColor" stroke-width="4.2" opacity=".75" d="M16 56L22 40L13 24L44 14M22 40L41 31L44 14"/>${s(16, 56, 8)}${s(22, 40, 9.5)}${s(13, 24, 8)}${s(41, 31, 8)}<path d="${sparkle(45, 14, 14, 0.2)}" fill="var(--acc)"/></svg>\n`
}

// ───────────────────────── 메뉴 막대 템플릿 (18pt, 검정 — macOS 가 밝음 · 어두움에 맞춰 칠한다)
function menubarSvg() {
  const s = (x, y, r) => `<path d="${sparkle(x, y, r, 0.22)}" fill="#000"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.2" d="M4.6 16L6.4 11.2L3.8 6.6L12.6 3.6M6.4 11.2L11.8 8.6L12.6 3.6"/>${s(4.6, 16, 2.1)}${s(6.4, 11.2, 2.5)}${s(3.8, 6.6, 2.1)}${s(11.8, 8.6, 2.1)}${s(12.8, 3.4, 3.4)}</svg>\n`
}

// ───────────────────────── 앱 아이콘 (1024 squircle). 색은 고정 — Dock 은 테마를 따르지 않는다
function appIconSvg(small) {
  const P = { a: [372, 826], b: [430, 616], c: [318, 420], d: [648, 508], e: [664, 262] }
  const seg = [['a', 'b'], ['b', 'c'], ['b', 'd'], ['c', 'e'], ['d', 'e']].map(([p, q]) => `M${P[p][0]} ${P[p][1]}L${P[q][0]} ${P[q][1]}`).join('')
  let dust = ''
  if (!small) {
    const rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(11)
    for (let i = 0; i < 52; i++) {
      const x = 120 + rnd() * 784, y = 120 + rnd() * 784
      // 별자리 선 · 별 위엔 먼지를 두지 않는다
      if (Object.values(P).some(([px, py]) => Math.hypot(px - x, py - y) < 90)) continue
      dust += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(2 + rnd() * 4.5)}" fill="#fff" opacity="${f(0.18 + rnd() * 0.4)}"/>`
    }
  }
  const W = small ? { line: 46, lo: 0.85, s: [118, 138, 112, 118], pole: 210, halo: 0 } : { line: 14, lo: 0.62, s: [54, 66, 52, 54], pole: 124, halo: 1 }
  const lit = ['a', 'b', 'c', 'd']
    .map((k, i) => `${W.halo ? `<circle cx="${P[k][0]}" cy="${P[k][1]}" r="120" fill="url(#ic-w)"/>` : ''}<path d="${sparkle(P[k][0], P[k][1], W.s[i], small ? 0.24 : 0.16)}" fill="#f6f7ff"/>`)
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
<defs>
<linearGradient id="ic-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2f6e"/><stop offset="1" stop-color="#0b0c26"/></linearGradient>
<linearGradient id="ic-hl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".18"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>
<filter id="ic-sh" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="14" stdDeviation="14" flood-color="#000" flood-opacity=".28"/></filter>
<clipPath id="ic-clip"><path d="${SQ}"/></clipPath>
<radialGradient id="ic-g"><stop offset="0" stop-color="#9cc8ff" stop-opacity=".75"/><stop offset="1" stop-color="#9cc8ff" stop-opacity="0"/></radialGradient>
<radialGradient id="ic-w"><stop offset="0" stop-color="#cfd8ff" stop-opacity=".45"/><stop offset="1" stop-color="#cfd8ff" stop-opacity="0"/></radialGradient>
<radialGradient id="ic-neb" cx=".28" cy=".78" r=".75"><stop offset="0" stop-color="#7356e6" stop-opacity=".5"/><stop offset="1" stop-color="#7356e6" stop-opacity="0"/></radialGradient>
</defs>
<g filter="url(#ic-sh)"><path d="${SQ}" fill="url(#ic-bg)"/></g>
<g clip-path="url(#ic-clip)"><rect width="1024" height="1024" fill="url(#ic-neb)"/>${dust}
<path d="${seg}" stroke="#dfe5ff" stroke-width="${W.line}" stroke-linecap="round" stroke-linejoin="round" opacity="${W.lo}"/>
${lit}
<circle cx="${P.e[0]}" cy="${P.e[1]}" r="${small ? 250 : 240}" fill="url(#ic-g)"/><path d="${sparkle(P.e[0], P.e[1], W.pole, small ? 0.22 : 0.18)}" fill="#5aa9ff"/><circle cx="${P.e[0]}" cy="${P.e[1]}" r="${small ? 36 : 24}" fill="#ffffff"/></g>
<path d="${SQ}" fill="url(#ic-hl)"/>
<path d="${SQ}" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="3"/>
</svg>\n`
}

// ───────────────────────── 쓰기
function assertClean(name, s) {
  const bad = s.match(/#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?)\(|\d+(\.\d+)?px\b/)
  if (bad) throw new Error(`${name}: colour/size literal in a themed asset: ${bad[0]}`)
}

export function scenes() {
  const out = {}
  for (const [k, s] of Object.entries(SCENES)) {
    out[k] = sceneSvg(k, s.draw({ sm: false, w: 1, id: `sc-${k}` }), { sm: false })
    // 빈 화면은 크게만 쓴다 — 작은 판 없음
    if (k !== 'empty') out[`${k}-sm`] = sceneSvg(k, s.draw({ sm: true, w: 1.7, id: `sc-${k}-sm` }), { sm: true, view: s.view })
  }
  return out
}

function chromeShot(html, png, w, h, scale = 1) {
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--default-background-color=00000000', `--force-device-scale-factor=${scale}`, `--window-size=${w},${h}`, `--screenshot=${png}`, pathToFileURL(html).href], { stdio: 'ignore' })
}

function raster() {
  if (!existsSync(CHROME)) return console.warn('Chrome not found — skipped icon.icns · tray PNG')
  const tmp = mkdtempSync(join(tmpdir(), 'tail-brand-'))
  const shot = (svg, name, size) => {
    const html = join(tmp, `${name}.html`)
    writeFileSync(html, `<!doctype html><html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`)
    const png = join(tmp, `${name}.png`)
    chromeShot(html, png, size, size)
    return png
  }
  const big = shot(appIconSvg(false), 'big', 1024)
  const small = shot(appIconSvg(true), 'small', 1024)
  const set = join(tmp, 'icon.iconset')
  mkdirSync(set)
  const sz = (src, px, name) => execFileSync('sips', ['-z', String(px), String(px), src, '--out', join(set, name)], { stdio: 'ignore' })
  for (const s of [16, 32, 128, 256, 512]) {
    sz(s <= 32 ? small : big, s, `icon_${s}x${s}.png`)
    sz(s * 2 <= 32 ? small : big, s * 2, `icon_${s}x${s}@2x.png`)
  }
  execFileSync('iconutil', ['-c', 'icns', set, '-o', join(BUILD, 'icon.icns')])
  execFileSync('sips', ['-z', '512', '512', big, '--out', join(BUILD, 'icon.png')], { stdio: 'ignore' })
  // 메뉴 막대: 18 · 36 (Template 이름이라 macOS 가 단색으로 칠한다). Tray 는 M5 에서 붙인다.
  mkdirSync(join(BUILD, 'tray'), { recursive: true })
  const tray = menubarSvg()
  const t1 = shot(tray, 'tray', 18 * 8)
  execFileSync('sips', ['-z', '18', '18', t1, '--out', join(BUILD, 'tray/trayTemplate.png')], { stdio: 'ignore' })
  execFileSync('sips', ['-z', '36', '36', t1, '--out', join(BUILD, 'tray/trayTemplate@2x.png')], { stdio: 'ignore' })
  rmSync(tmp, { recursive: true, force: true })
  console.log('build/icon.icns · build/icon.png · build/tray/trayTemplate(@2x).png')
}

async function preview(dir) {
  // 테마 토큰을 앱 코드에서 그대로 읽는다 (.ts 를 node 로: 확장자 없는 import 만 풀어 준다)
  const { register } = await import('node:module')
  register(
    'data:text/javascript,' +
      encodeURIComponent(`export async function resolve(s,c,n){try{return await n(s,c)}catch(e){if(s.startsWith('.'))return n(s+'.ts',c);throw e}}`)
  )
  const T = join(ROOT, 'src/renderer/src/theme')
  const { toCssVars } = await import(pathToFileURL(join(T, 'css.ts')).href)
  const ids = ['v3-01-midnight', 'v3-03-marshmallow'] // 앱 테마 둘 (밤 · 낮)
  const themes = await Promise.all(ids.map(async (id) => (await import(pathToFileURL(join(T, 'themes', `${id}.ts`)).href)).default))
  const sv = scenes()
  const icon = (small, s) => appIconSvg(small).replace('<svg ', `<svg width="${s}" height="${s}" `)
  const rows = themes
    .map((t) => {
      const vars = Object.entries(toCssVars(t)).map(([k, v]) => `${k}:${v}`).join(";").replaceAll(`"`, "&quot;")
      const bg = 'background:var(--bg)'
      const lg = ['empty', 'busy', 'success', 'conflict'].map((k) => `<div class="lg">${sv[k]}</div>`).join('')
      const sm = ['busy', 'success', 'conflict'].map((k) => `<div class="sm">${sv[`${k}-sm`]}</div>`).join('')
      return `<section style="${vars};${bg};color:var(--ink)"><h2>${t.name}</h2><div class="r">${lg}</div><div class="r">${sm}<span class="mk" style="color:var(--ink)">${markSvg()}</span><span style="font:13px -apple-system">shop-web</span></div></section>`
    })
    .join('')
  const icons = `<section style="background:#f3f1ee"><div class="r">${[512, 128, 64, 32, 16].map((s) => icon(s <= 32, s)).join('')}<span style="width:24px"></span>${[32, 16].map((s) => icon(false, s)).join('')} ← 큰 판을 줄인 것</div></section>
<section style="background:#1e1e1e"><div class="r">${[128, 64, 32, 16].map((s) => icon(s <= 32, s)).join('')}<span style="display:inline-block;background:#ddd;padding:4px">${menubarSvg()}</span><span style="display:inline-block;background:#ddd;padding:4px">${menubarSvg().replace('width="18" height="18"', 'width="36" height="36"')}</span></div></section>`
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:14px -apple-system}section{padding:16px 20px}h2{margin:0 0 8px;font-size:15px}.r{display:flex;gap:14px;align-items:center;margin:6px 0}.lg svg{width:272px;height:204px;display:block}.sm svg{width:68px;height:51px;display:block}.mk svg{width:15px;height:15px;display:block}
@keyframes x{}</style>${icons}${rows}`
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'brand-preview.html')
  writeFileSync(file, html)
  chromeShot(file, join(dir, 'brand-preview.png'), 1180, 1900, 2)
  console.log(join(dir, 'brand-preview.png'))
}

const args = process.argv.slice(2)
if (args[0] === '--preview') {
  await preview(args[1])
} else {
  mkdirSync(OUT, { recursive: true })
  for (const [k, s] of Object.entries(scenes())) {
    assertClean(k, s)
    writeFileSync(join(OUT, `${k}.svg`), s)
  }
  const FXDIR = join(OUT, 'fx')
  mkdirSync(FXDIR, { recursive: true })
  for (const [k, svg] of Object.entries(motionGlyphs())) {
    assertClean(`fx/${k}`, svg)
    writeFileSync(join(FXDIR, `${k}.svg`), svg)
  }
  const m = markSvg()
  assertClean('mark', m)
  writeFileSync(join(OUT, 'mark.svg'), m)
  mkdirSync(join(BUILD, 'brand'), { recursive: true })
  writeFileSync(join(BUILD, 'brand/app-icon.svg'), appIconSvg(false))
  writeFileSync(join(BUILD, 'brand/app-icon-small.svg'), appIconSvg(true))
  writeFileSync(join(BUILD, 'brand/menubar-template.svg'), menubarSvg())
  if (!args.includes('--no-raster')) raster()
  console.log('scenes 4 (+ -sm) · mark · fx 20 → src/renderer/src/assets/brand · build/brand/*.svg')
}
