# 개발

## 시작

```sh
npm install
git config core.hooksPath scripts/hooks   # 커밋 전 공개 검사 (이 저장소에만 걸린다)
npm run dev          # 개발 창
npm test             # Vitest — out/ 이 있으면 Playwright 로 앱도 돌린다 (TAIL_E2E=0 이면 건너뜀)
npm run typecheck
npm run build        # release/mac-arm64/GitPolestar.app (임시 서명)
npm run dist         # .dmg · .zip · latest-mac.yml (임시 서명)
scripts/release.sh   # 릴리스 — 서명 · 공증 · GitHub 초안 (아래 「릴리스」)
npm run check:public # 공개하면 안 되는 것이 들어갔는지
```

흐름 시험(`test/e2e*`)이 실패하면 그 순간의 창이 `test-results/` 에 남는다 — `.png` 화면 · `.html` · `.log`(콘솔 · 못 읽은 파일 · 앱 출력 · 설정). 올라가지 않는다.

`npm install` 뒤 Electron 실행 파일이 없으면 `node node_modules/electron/install.js`.

코드의 `tail` · `TAIL_*` 은 개발 중 이름이 남은 것이다.

## 넣으면 안 되는 것 — `check:public`

한 번 올라간 건 지워도 이력 · 포크 · 캐시에 남는다. `scripts/check-public.mjs` 가 올라갈 파일 전부에서 토큰 · 열쇠 · 비밀번호 꼴, 개인 메일 · 전화번호 · 홈 폴더 경로 · 맥 이름, 5MB 넘는 파일, 빌드 결과물, 글자가 든 그림을 찾는다. 커밋할 때(훅: 담은 내용 · 커밋하는 사람 · 메시지)와 PR(Actions)에서 돈다.

- 자기 이름 · 회사 · 다른 프로젝트 이름은 **저장소 밖** `~/.config/gitpolestar/forbidden.txt` 에 한 줄에 하나씩 적으면 같이 찾는다. 걸린 곳은 파일 · 줄 번호만 나오고 낱말은 안 찍힌다.
- 공개 저장소니 커밋 메일은 noreply 로: `git config --local user.email <ID>+<아이디>@users.noreply.github.com`.
- 잘못 걸린 것은 스크립트의 `ALLOW` 에 파일 · 규칙 · 까닭을 적는다.
- README 두 개에서만 지나가는 주소가 둘 있다: 이 저장소 주소와 소개 페이지 주소(`SITE_HOST`). 다른 파일에 적으면 다시 걸린다.
- `.gitignore` 는 **허용 목록**이다. 맨 위에 새 파일 · 폴더를 만들면 거기 이름을 적어야 올라간다. 메모 · 시안은 이 폴더에 두지 않는다.
- 그림 속 글자는 검사가 못 읽는다. 새 그림은 직접 열어 본다(`node scripts/check-public.mjs --images`).

## 지킬 것

- **화면에 설명 문장을 넣지 않는다.** 버튼 이름 · 아이콘 · 짧은 tooltip · 메뉴로 알리고, 할 수 있을 때만 버튼이 나타난다.
- **실행할 명령을 먼저 보여 준다.** 미리보기와 실제 실행은 같은 함수가 만든다(`commandFor`, `createArgs`).
- **컴포넌트에 색 · 크기를 박지 않는다.** 테마 토큰만 쓴다(`test/tokens.test.ts`).
- **쓰기는 저장소마다 한 줄로** — `hub.ts` 의 `write` · `job`.
- 시험은 임시 폴더의 저장소와 가짜 `gh` · `brew` 로만 한다. 진짜 GitHub · 전역 git 설정은 건드리지 않는다. 예시 이름은 가상의 `shop-web`, 메일은 `*@shop-web.test`.
- 라이선스가 맞지 않는 저장소의 코드를 옮기지 않는다([docs/references.md](docs/references.md)).

## 구조

```
src/main/        메인 프로세스 — 창 · 메뉴 · IPC · 설정 파일
  git/runGit.ts  모든 git 호출이 지나는 한 곳 (인자는 배열, GIT_TERMINAL_PROMPT=0, LANG=C)
  git/repo.ts    log · refs · show · status · diff 읽기
  git/hub.ts     저장소별 쓰기 줄 · Undo 한 칸 · 바깥 변경 감시
  git/undo.ts    Undo — 쓰기 전후 HEAD · reflog 로 되돌릴 명령을 정한다 (순수 + 검사)
  git/history.ts 기록 패널 — 이번 실행에서 부른 git 명령
  git/rebase.ts  다시 정리(interactive rebase) 계획 읽기 — todo 는 shared/rebase.ts
  git/predict.ts 충돌 미리 알림 — merge-tree 로 시험 합치기(저장소는 그대로) · 옛 git 이면 겹친 파일
  gh.ts          사용자의 gh 를 부르는 곳 · PR 목록 · 만들기. 시험은 scripts/fake-gh/gh 만
  prView.ts      PR 하나 읽기(대화 · diff) · 병합 · 닫기 · 댓글 · 리뷰 · 만들기 칸의 템플릿 · 사람 · 라벨
  publish.ts     「GitHub에 올리기」 · 「주소로 연결」
  settings.ts    ~/Library/Application Support/GitPolestar/settings.json (저장소 안엔 아무것도 안 씀)
  migrate.ts     첫 실행 때 옛 이름 폴더(Tail)의 settings.json 을 복사해 온다 (옛 폴더는 그대로)
src/preload/     window.tail — 화면이 부를 수 있는 것 전부
src/shared/      타입 · git 출력 파서 · diff 파서와 부분 패치(diff.ts) · 명령 미리보기(commands.ts) · todo(rebase.ts) · 저장소 규칙(rules.ts) · PR(pr.ts) · 충돌 미리 알림 파서 · 대상 고르기 · 문구(predict.ts) · PR 본문(md.ts) · 움직임 목록(motion.ts) · 올리기(publish.ts) · 토큰 가림(redact.ts) — 순수 함수
src/renderer/    React 화면
  src/graph/layout.ts   레인 배정 (순수, Web Worker 에서 돈다)
  src/graph/render.ts   줄 → SVG 경로 (순수, 테마 토큰을 받는다)
  src/theme/            테마 (themes/ = 앱이 읽는 둘, 밤 · 낮 · archive/ = 보관)
test/            Vitest — 레인 스냅샷 · 파서 · 그리기 · 토큰 검사 · 임시 저장소 git 시험
assets-src/      손으로 그린 원본 — 아이콘 스프라이트 · 앱 아이콘 모서리 모양
scripts/make-fixtures.sh   시험용 git log 고정 파일을 임시 저장소에서 다시 만든다
```

## 테마

앱 테마는 밤(`v3-01-midnight`) · 낮(`v3-03-marshmallow`) 둘. `src/renderer/src/theme/themes/` 의 파일 하나가 테마 하나다. 순서는 `theme/index.ts` 의 `THEME_ORDER`. `theme/archive/` 는 앱이 읽지 않지만 타입 검사 · 토큰 시험은 받는다.

**테마는 색만 다르다.** 모양(그래프 선 · 점 · 줄 높이 · 글꼴 · 간격 · 모서리 · 이름표 · 툴바)은 `theme/design.ts` 한 곳에 있고 모든 테마가 같이 쓴다. `test/one-design.test.ts` · `test/e2e-one-design.test.ts` 가 지킨다.

새 테마: 기존 파일을 복사해 `id` 와 색을 고치고 `THEME_ORDER` 에 넣는다(이름은 `src/locales` 의 `theme.<id>.name`).

- `c` 색 · `L` 레인 색 · `scene` 별자리 장면 색(빠진 값은 `resolveLook` 이 계산)
- 이름과 뜻은 `theme/types.ts`. 하나를 빠뜨리면 `npm run typecheck` 가 막는다.

## 에셋

전부 직접 그린 것이다. 생성물은 손으로 고치지 않는다.

- `node scripts/brand-assets.mjs` — 별자리 장면 · 마크 · 움직임 그림 → `assets/brand/`, 앱 · 메뉴 막대 아이콘 → `build/`. PNG · icns 는 Chrome 이 필요하고 `--no-raster` 면 SVG 만. `--preview <폴더>` 는 두 테마로 칠한 확인 장.
- `node scripts/icons.mjs` — `assets-src/icons/sprite.svg` → `assets/icons.gen.ts`(선 굵기는 `--icon-stroke`).
- 앱 이름은 `src/shared/brand.ts` 의 `APP_NAME` + `package.json` · `electron-builder.yml` 의 `productName`(`test/brand.test.ts` 가 맞춘다).

## PR · 올리기 (gh)

시스템 `gh` 를 그대로 부른다 — 앱은 GitHub 토큰을 들지 않는다. 사이드바 「PR · gh」 칸에 열린 PR, 그래프 이름표에 `#번호`. 툴바 「PR」 또는 ⇧⌘P 는 지금 브랜치의 PR 을 열고, 없으면 PR 만들기를 연다.

- **만들기** — 브랜치를 다른 브랜치 위로 끌어 놓거나 이름표를 우클릭한다. 받을 브랜치는 원격에 있어야 한다(`prPair`). 안 올린 커밋이 있으면 확인 띠에 `git push …` 와 `gh pr create …` 가 같이 보이고, push 가 안 되면 거기서 멈춘다. 템플릿은 원격의 받을 브랜치에서 읽는다(`templatePaths`).
- **보기** — 목록이나 이름표의 `#번호` 를 누르면 그래프 자리에 대화 · 커밋 · 바뀐 파일(`gh pr diff`)이 나온다. 본문은 `shared/md.ts` 가 조각으로 읽고 React 가 그린다 — HTML 로 넣지 않는다.
- **병합 · 닫기** — 명령이 보이는 확인 띠를 거친다. 병합은 화면에서 본 커밋에만 한다(`--match-head-commit`). 병합 뒤 브랜치 지우기는 원격 브랜치만이고 기본은 끔.
- 검사 정보를 못 읽는 토큰이면 검사만 빼고 다시 읽는다.

 gh 가 없으면 PR 칸에 「gh 설치」, 로그인 안 됐으면 「GitHub 로그인」. gh 자리는 `TAIL_GH` → PATH → `/opt/homebrew/bin` · `/usr/local/bin`.

「GitHub에 올리기」는 `gh repo create <올릴 곳>/<이름> --private|--public --source . --remote origin --push`. gh 는 저장소를 먼저 만들고 push 를 나중에 하므로, 실패 뒤 `origin` 이 있으면 「만들어졌고 push 만 실패」로 보고 보통 Push 실패 띠로 넘긴다. 「주소로 연결」는 `git remote add origin` + `push -u` 이고, 안 되는 주소면 `origin` 을 도로 뺀다.

## 충돌 미리 알림

merge · rebase 를 하기 전에, 지금 브랜치를 다른 브랜치와 합치면 부딪힐지 앱이 미리 본다.
`git merge-tree --write-tree`(git 2.38+)로 **시험 삼아 합쳐 보고**, 만든 객체는 임시 폴더에만 쓴다 — 저장소 · 작업 폴더 · 인덱스는 그대로다.
git 이 2.38 보다 낮으면 「양쪽이 같은 파일을 고쳤나」로 대신 보고 「충돌 가능」이라고 말한다.

- **언제** — 탭을 열 때 · `.git` 이 바뀔 때(커밋 · fetch · 브랜치 전환) 뒤 0.9초 묶어서. 타이핑마다 돌지 않는다. 결과는 (HEAD, 상대 tip) 쌍으로 기억한다.
- **누구와** — 고른 브랜치(브랜치 메뉴 「… 와 충돌 미리 보기」) → 추적 원격 → 기본 브랜치(`origin/HEAD`, 없으면 main · master) → 다른 로컬 브랜치(최대 16개).
- **어디에** — 띠 「충돌 예상 · feature/refund ↔ main · 파일 2개」(지금 병합 = 그 브랜치를 merge → 충돌 화면 · 파일 보기 = 파일과 줄 · 닫기 = 두 tip 이 그대로인 동안 숨김) · 그래프 이름표와 사이드바 줄에 기운 별 둘.
- **멈추는 때** — 충돌을 푸는 중 · 브랜치 위에 있지 않을 때(detached).
- 큰 저장소(파일 3,000 · 커밋 300 · 브랜치 18)에서 대상 17개를 0.53초, 하나가 가장 오래 걸린 게 39ms(`test/predict.test.ts` speed).

## 문구 · 언어

화면 글자는 전부 `src/locales/ko.json` · `en.json` 에 있다. 코드에는 쓰지 않는다 — `test/i18n.test.ts` 가 남은 한국어 글자, 두 파일의 키 차이, 안 쓰는 키를 잡는다.

- 키는 **화면.요소**(`predict.band.title` · `toolbar.push`). 여러 화면이 같이 쓰면 `common.*`. 같은 동작은 키도 하나.
- 부르기: `t('common.files', { n })` — `src/shared/i18n.ts`, 창과 메인 프로세스(메뉴 막대 · Tray · 오류)가 같이 쓴다. 모듈을 읽을 때가 아니라 **그릴 때** 부른다.
- `{n}` 은 값, `{n|file|files}` 는 1 일 때 앞 · 아니면 뒤.
- 키로 만들지 않는 것: git 명령 · 브랜치 · 파일 이름 · 커밋 메시지 · git 과 gh 가 낸 말.
- 문구를 값으로 견주지 않는다. 갈래는 `kind` · `code` 같은 표식으로 나눈다.
- 고른 문구를 한꺼번에 넣기: `node scripts/apply-copy.mjs <picked.json>` (`{ "키": "문구" }`). 시험이나 문서가 옛 문구를 쓰고 있으면 목록으로 알려 준다.
- 영어 화면에 한국어가 남았는지: `TAIL_LANG=en scripts/smoke.sh <폴더>` → `hangul.txt` 가 비어 있어야 한다.

## 릴리스

`feature/*` → `develop` → 릴리스할 때만 `main`. `main` 의 커밋 하나가 릴리스 하나다.

1. `develop` 에서 `package.json` 버전을 올리고 `CHANGELOG.md` · `CHANGELOG.en.md` 의 그 버전에 날짜를 적은 뒤, `develop` → `main` PR 을 합친다.
2. `main` 을 받아 그 커밋에 태그 `v<버전>` 을 달고 태그를 올린다.
3. `main` 에서 `scripts/release.sh` — 서명 · 공증 · 확인 뒤 `.dmg` · `.zip` · `.zip.blockmap` · `latest-mac.yml` 을 **초안**으로 올린다. 시험판은 `--prerelease`.
4. GitHub 에서 초안을 보고 공개한다. 깔린 앱은 그때부터 새 버전을 본다(시험판은 보지 않는다).

달라진 점은 `CHANGELOG.md`(한국어) · `CHANGELOG.en.md`(영어)에만 적는다 — 앱의 패치노트와 GitHub 릴리스가 같은 글을 쓴다. `## 버전 · 날짜` · `- 줄` · `> “한마디”`. 날짜가 없는 다음 버전은 만들면서 적어 두고, 앱에는 그 버전이 되면 보인다.

`main` 이 아니거나, 커밋하지 않은 변경이 있거나, `origin/main` · 태그와 어긋나거나, 그 버전의 달라진 점이 없으면 서명 전에 멈춘다. 서명만 시험할 때는 `GITPOLESTAR_RELEASE_ALLOW_ANY_BRANCH=1` — 이때는 올리지 않는다. Actions 에는 비밀을 두지 않는다.

## 자동 업데이트

`electron-updater` 가 빌드한 복제본의 `origin` 저장소 릴리스를 본다(`scripts/builder-config.cjs` 가 앱에 적는다). 켜고 15초 뒤와 4시간마다 **확인만** 한다. 새 판이 있으면 창 맨 위에 「새 버전 · 업데이트」 단추가 나오고, 눌러야 받는다(진행 막대 · 취소). 설정 › 일반 › 자동 업데이트(기본 꺼짐)를 켠 사람만 찾는 대로 받는다.

- `src/shared/update.ts` 상태(순수) · `src/main/update.ts` 언제 볼지 · `src/main/updateEngine.ts` 받기.
- 「재시작해서 업데이트」는 macOS 가 새 앱의 서명을 받아들인 뒤에만 나온다. 스스로 재시작하지 않는다. 받아 둔 것은 앱을 끌 때 들어간다.
- Developer ID 로 서명한 빌드에서만 켜진다. 실패는 설정 폴더의 `update.log` 와 설정 화면 한 줄에만 남는다.
- 흐름 시험은 `TAIL_FAKE_UPDATE=1` 로 서버 자리를 대신한다(`TAIL_PROFILE_DIR` 과 같이만).

## 서명 · 공증

`CSC_NAME` 이 없으면 `npm run build` · `dist` 는 임시 서명이고 Apple 에 아무것도 보내지 않는다. 있으면 `scripts/builder-config.cjs` 가 Developer ID · hardened runtime · 공증으로 바꾼다.

`scripts/release.sh` 의 순서 — 앱 서명 · 공증 · 공증표 → 업데이트 파일 확인 → `.dmg` 서명 · 공증 · 공증표 → `codesign` · `spctl` 확인 → 초안 올리기. `--check` 는 인증서와 공증 로그인만 본다(빌드 · 전송 없음).

값은 환경 변수나 저장소 밖 `~/.config/gitpolestar/release.env`(권한 600, `이름=값`)에서 읽는다.

| 이름 | 뜻 |
|---|---|
| `CSC_NAME` | 키체인의 Developer ID Application 인증서 — 이름 · 팀 ID · SHA-1 중 하나 |
| `APPLE_KEYCHAIN_PROFILE` | 공증 로그인 ① `xcrun notarytool store-credentials` 로 저장한 이름 |
| `APPLE_API_KEY` · `APPLE_API_KEY_ID` · `APPLE_API_ISSUER` | ② App Store Connect API 키(`.p8` 파일 경로) |
| `APPLE_ID` · `APPLE_APP_SPECIFIC_PASSWORD` · `APPLE_TEAM_ID` | ③ Apple ID + 앱 암호 |

①②③ 중 하나만. entitlements 는 둘뿐이다 — `allow-jit`(V8)과, 앱 본체에만 `automation.apple-events`(터미널 편집기를 `osascript` 로 연다. 빠지면 hardened runtime 에서 묻지도 않고 거절된다).

## 움직임

git 동작마다 1초 안팎의 별자리 움직임이 한 번 — commit · branch · merge · rebase · cherry-pick · revert · reset · push · fetch · pull · stash · pop · tag · 지우기 · Undo · 충돌 예상 · 충돌 · 해결 (목록과 말 `src/shared/motion.ts` · `src/locales` 의 `motion.*`).

주요 버튼에 마우스를 0.6초 올려 두면 **동작 설명 카드**가 그 아래에 뜬다 — 이름 · 단축키 · 무엇을 하는지 한 줄 · 지금 상태(꺼진 이유) · 그 동작의 별자리 움직임(되풀이). 툴바 버튼 · 커밋 버튼 · 이름표의 충돌 예상 별. 누르거나 치거나 벗어나면 사라지고, 포인터를 가로채지 않는다. 버튼은 `tipAttrs(…)`(`src/renderer/src/tip.ts`)로 `data-tip*` 속성만 달면 되고, 듣는 쪽은 `components/Tip.tsx` 하나다. PR · 새로고침은 카드에서 쓰는 움직임(`pr` · `reload`)을 따로 가진다.
원격 동작은 토스트 그림으로, 로컬 쓰기는 목록 오른쪽 아래 작은 표시(1.8초)로 나온다. fetch · pull 중에는 진행 띠에 별똥별이 계속 떨어진다. HEAD 북극성은 천천히 숨 쉰다.

- 그림은 `scripts/brand-assets.mjs` → `assets/brand/fx/*.svg`(색은 `--sc-*` 토큰만), 움직임은 `src/renderer/src/motion.css`, 그리는 곳은 `components/Motion.tsx` · `BandArt.tsx` · `Toast.tsx`.
- **끄기** — 설정(⌘,) › 움직임: 맥 설정 따라(기본) · 켜기 · 줄이기. 앱은 `<html data-motion="on|reduce">` 를 두고, 모든 움직임 CSS 는 `html[data-motion='on']` 아래에만 쓴다(`test/motion.test.ts` 가 지킨다). 줄이면 끝 모습으로 멈춰 보인다.

## 화면 확인

빌드한 앱을 임시 저장소 · 가짜 `gh` 로 띄워 스크린숏을 뽑는다. `<폴더>` 는 저장소 밖으로.

```sh
scripts/smoke.sh <폴더>                # 그래프 · diff · 커밋
zsh scripts/smoke-conflict.sh <폴더>   # 충돌
zsh scripts/smoke-m4b.sh <폴더>        # 다시 정리 · 저장소 설정 · PR
zsh scripts/smoke-pr.sh <폴더>         # PR 목록 · 끌어 놓기 · 만들기 · 보기 · 병합
zsh scripts/smoke-menus.sh <폴더>      # 우클릭에서 열리는 화면 · 숨김 줄 · 태그 띠 (한국어 · 영어)
zsh scripts/smoke-m4c.sh <폴더>        # 충돌 미리 알림 · 움직임
zsh scripts/smoke-m5.sh <폴더>         # 좁은 툴바 · ⌘K · 끌어 놓기 · 편집기
zsh scripts/smoke-account.sh <폴더>    # 첫 실행 · 로그인 · 계정
zsh scripts/smoke-frame.sh <폴더>      # 탭 막대 · 새 탭 화면 · 상태 막대
zsh scripts/readme-images.sh           # README 사진(docs/images/ko · en) — 올리기 전에 하나씩 열어 본다
zsh scripts/conflict-repo.sh           # 손으로 만져 볼 충돌 저장소를 만들고 경로를 찍는다
```

환경변수: `TAIL_GH`(gh 자리, `none` = 없음) · `TAIL_BREW` · `TAIL_GIT` · `TAIL_PROFILE_DIR`(설정 폴더) · `TAIL_WELCOME=skip` · `TAIL_HOME`(`~` 로 줄일 폴더, 시험 · 화면 확인에서만).
