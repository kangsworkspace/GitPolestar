# 참고한 오픈소스

GitPolestar 는 MIT 다. 아래 저장소에서 **코드를 한 줄도 옮겨 오지 않았다.** 모두 「접근 방식을 읽고 생각만 가져온」 것이고, 그래서 표기할 MIT 조각도 없다. 나중에 코드 조각을 가져오면 이 표의 「가져온 것」 칸과 파일 머리에 출처 · 라이선스를 같이 적는다.

확인한 날: 2026-12-09

| 프로젝트 | 라이선스 | 읽은 곳 | 가져온 것 |
|---|---|---|---|
| [mhutchie/vscode-git-graph](https://github.com/mhutchie/vscode-git-graph) | **MIT 가 아니다.** MIT 꼴 문구에 「파생물을 publish · distribute · sublicense · sell 할 권한은 주지 않는다」가 붙어 있다 ([LICENSE](https://github.com/mhutchie/vscode-git-graph/blob/develop/LICENSE)) | `web/graph.ts` (레인 · 색), `src/dataSource.ts` (git log 호출) | 생각만. ① 필드를 긴 구분자로 이어 한 번에 읽는 방식 → GitPolestar 는 git 이 지원하는 `%x1f` · `%x1e` 로 같은 일을 한다. ② 「n+1 개를 요청해서 더 있는지 안다」 → GitPolestar 는 `n` 보다 적게 오면 끝으로 본다. ③ 색을 「끝난 브랜치의 색을 다시 쓴다」 방식은 **가져오지 않았다** — 색이 레인이 열릴 때 붙어 따라간다. ⛔ 코드는 라이선스 때문에 앞으로도 옮기지 않는다 |
| [JetpackDuba/Gitnuro](https://github.com/JetpackDuba/Gitnuro) | GPL-3.0 | README (Compose + JGit 기반이라는 것) | 없음. JGit 의 `PlotCommitList` 위에서 그린다는 것만 확인. ⛔ GPL 이라 코드를 옮기지 않는다 |
| [desktop/desktop](https://github.com/desktop/desktop) (GitHub Desktop) | MIT (상표 제외) | `app/src/lib/git/log.ts` | 생각만. `--no-show-signature` · `--no-color` 를 붙여 출력이 설정에 따라 흔들리지 않게 하는 것, 커밋이 하나도 없는 저장소(unborn HEAD)를 오류가 아니라 빈 목록으로 다루는 것 → `src/shared/gitParse.ts` 의 `logArgs` · `isUnbornError`. 페이지는 `--max-count` + `--skip` 으로 같은 방식 |
| [pvigier, Commit graph drawing algorithms (2019)](https://pvigier.github.io/2019/05/06/commit-graph-drawing-algorithms.html) | 글 (라이선스 표기 없음) | 「곧은 브랜치」 · 「휘는 브랜치」 비교, 가상 스크롤 절 | 생각만. 빈 칸(nil)을 남겨 두고 줄이지 않아 **선이 옆으로 밀리지 않게** 하는 「곧은 브랜치」 쪽을 골랐다. 「보이는 줄만 그린다」 → GitPolestar 는 줄마다 자기 SVG 를 그려 `@tanstack/react-virtual` 이 보이는 줄 ± 20 만 만든다 |

## 레인 배정 — 첫째 부모는 곧게

첫째 부모는 언제나 같은 레인을 이어 쓰고, 「이미 기다리는 레인으로 합치기」는 둘째 이후 부모에만 한다. 첫째 부모까지 합치면 브랜치가 갈라진 자리에서 `main` 의 선이 옆 레인으로 옮겨 가고 색도 바뀐다. 지금 방식은 같은 커밋을 여러 레인이 기다리다가 그 줄에서 모두 모이고, `main` 은 한 줄로 곧게 내려간다.

## diff — Monaco 대신 자체 렌더러 (M3)

**자체 렌더러**(`src/shared/diff.ts` 파서 + `src/renderer/src/components/DiffView.tsx`)를 골랐다. 다른 저장소 코드는 옮기지 않았다.

| | Monaco diff editor | 자체 렌더러 |
|---|---|---|
| 무게 | 에디터 본체 + 워커 수 MB, 오프라인으로 묶으려면 워커 경로 설정이 따로 든다 | 파서 · 화면 합쳐 수백 줄, 의존성 0 |
| 줄 단위 stage | Monaco 는 hunk · 줄 모델을 모른다. 결국 우리 hunk 모델을 옆에 두고 장식(decoration)으로 덧그려야 한다 | 화면이 곧 hunk 모델이라 「고른 줄 → 부분 패치(`git apply --cached --recount`)」가 바로 이어진다 |
| 테마 | 색을 **hex 값**으로 넘겨야 한다 → 「테마 밖 색 금지」 시험(`test/tokens.test.ts`)과 충돌 | CSS 변수(`--ok` · `--err` · `--acc`)만 쓴다. 모든 테마가 자동으로 따라온다 |

잃은 것: **문법 강조가 없다.** 대신 바뀐 줄 한 쌍에서 달라진 구간만 옅게 칠한다(`changedSpan`). 3000 줄이 넘으면 「나머지 N줄 보기」로 끊고, git 출력이 4 MB 를 넘으면 잘라서 「잘림」을 알린다.

## 충돌 해결 — node-diff3 대신 `git merge-file` (M4a)

3분할 계산은 **git 이 직접** 한다: `git show :1:/:2:/:3:` 으로 세 판을 꺼내 임시 파일에 쓰고
`git merge-file -p --diff3 --marker-size=31 -L tail-mine -L tail-base -L tail-incoming` 의 출력을
`src/shared/conflict.ts` `parseMerged` 가 덩어리로 나눈다. 31자 표식이라 파일 안의 평범한 `<<<<<<<` 와 섞이지 않는다.

| | node-diff3 (MIT, bhousel/node-diff3) | `git merge-file` |
|---|---|---|
| 충돌 구간 | 자체 diff 알고리즘 — git 과 덩어리 경계가 다를 수 있다 | **터미널의 git 과 같은 경계** (가까운 충돌을 합치는 규칙까지) |
| 의존성 | npm 패키지 하나 | 0 (시스템 git) |
| 바이너리 · 줄바꿈 | 직접 처리 | git 이 처리 |

다른 저장소 코드는 옮기지 않았다.

## 충돌 미리 알림 — GitKraken Conflict Prevention 조사 (M4c, 2026-12-14)

웹으로 공개 문서만 읽었다. 코드 · 그림은 옮기지 않았고, 생김새도 따라 하지 않았다(GitPolestar 는 별자리 띠 · 기운 별 둘).

- GitKraken Desktop 10.8 에서 미리보기로 나왔다(유료 Pro 이상). 지금 브랜치를 **대상 브랜치**(main · develop 등)와 비교해 PR 을 열기 전에 충돌을 알린다. 혼자 써도 동작한다.
- 알림을 펼치면 충돌 브랜치 · **rebase · merge · 이 대상은 그만 보기 · 대상 설정** 버튼. 충돌이 없으면 「충돌 없음」 표시.
- 대상은 저장소마다 설정(Preferences › Conflict Prevention), `**` 와일드카드 · `!` 제외.
- 조직(Org) 동료가 아직 합치지 않은 커밋과 겹치는 편집을 알리는 기능은 따로 있다 — 서버 · 계정이 필요해 GitPolestar 1.0 범위 밖(자체 회원 서버 없음 — 계정은 GitHub 계정).

GitPolestar 가 다르게 한 것: `git merge-tree --write-tree` 로 실제 시험 합치기(저장소는 그대로) · 대상을 자동으로(추적 원격 → 기본 브랜치 → 로컬) + 이름표 메뉴로 고르기 · 파일과 줄 번호까지 · 옛 git 은 겹친 파일로 대신 · 무료 · 계정 없음.

출처: [GitKraken 도움말 — Conflict Prevention](https://help.gitkraken.com/gitkraken-desktop/conflict-prevention) · [GitKraken 블로그 — 10.8](https://gitkraken.com/blog/stop-merge-conflicts-before-they-happen-with-gitkraken-desktop-10-8)

## 계정 연결 — gh 비대화 로그인 · GitKraken 첫 실행 (2026-12-14)

코드는 옮기지 않았다. gh 는 소스를 읽기만 했고(MIT), GitKraken 은 공개 도움말만 읽었다.

**gh `auth login --web` 을 stdin 없이 부를 때** (cli/cli `trunk`, 2026-12-14 읽음)

- stdin 이 터미널이 아니고 `GH_PROMPT_DISABLED=1` 이면 대화 모드가 꺼진다. `--web` 이면 묻지 않고 기기 코드 흐름으로 간다. `--web` · `--with-token` 둘 다 없으면 「… required when not running interactively」로 끝난다 — 앱은 이걸 「묻는 줄」로 보고 실패 띠 + 「터미널」.
- 출력(stderr): `! First copy your one-time code: XXXX-XXXX` → `Open this URL to continue in your web browser: https://github.com/login/device` → 폴링 → `✓ Authentication complete.` · `- gh config set -h github.com git_protocol https` · `✓ Configured git protocol` · `✓ Logged in as <login>`. `--clipboard` 를 주면 첫 줄이 「one-time code (XXXX-XXXX) copied to clipboard」 꼴이 된다 — 앱은 쓰지 않지만 `parseLogin` 은 두 꼴 다 읽는다.
- 비대화 모드에선 「git 자격 증명을 gh 로 할까요」 단계를 **건너뛴다** → 끝나면 `gh auth setup-git --hostname github.com` 을 따로 부른다.
- 토큰은 gh 가 키체인(없으면 설정 파일)에 둔다. 앱은 출력에서 코드 · URL · 로그인 이름만 읽는다.
- 버전 차이: 출력 문구는 gh 2.x 내내 같았다(코드 줄의 「First copy your one-time code」). 예전 gh 는 `Press Enter to open github.com in your browser...` 를 기다렸지만 stdin 이 없으면 그 줄을 건너뛴다.
- 출처: [internal/authflow/flow.go](https://github.com/cli/cli/blob/trunk/internal/authflow/flow.go) · [pkg/cmd/auth/login/login.go](https://github.com/cli/cli/blob/trunk/pkg/cmd/auth/login/login.go) · [pkg/cmd/auth/shared/login_flow.go](https://github.com/cli/cli/blob/trunk/pkg/cmd/auth/shared/login_flow.go)

**git 이름 · 이메일** — GitHub 가 주는 비공개 이메일은 `ID+login@users.noreply.github.com`(`gh api user` 의 `id` · `login`). 맥 git 2.50.1 은 이름 · 이메일이 없어도 커밋을 받는다.

**GitKraken 첫 실행에서 가져온 원칙** (생김새 · 문구는 안 따라 함)

- 첫 실행 = 계정 만들기 · 프로필. 브라우저로 넘어가 GitHub 같은 공급자를 고르면 로그인이 저절로 끝나 앱으로 돌아온다 → GitPolestar: 공급자는 GitHub 하나, 기기 코드를 앱에 크게 보이고 완료를 저절로 감지.
- 연결된 계정의 저장소 목록에서 골라 복제(Repository Management · File › Clone) → GitPolestar: 시작 화면 「복제」 · 빈 화면 「복제」 · ⌘K 「복제…」 가 `gh repo list` 목록 하나를 쓴다.
- GitPolestar 가 다르게 한 것: 자체 계정 · 서버 없음(GitKraken 은 자기 계정이 먼저) · 「건너뛰기」로 바로 쓰기 · 설명 문장 없음.
- 출처: [GitKraken 도움말 — GitHub 연동](https://help.gitkraken.com/gitkraken-client/github-gitkraken-client/) · [GitKraken 도움말 — 열기 · 복제 · 만들기](https://help.gitkraken.com/working-with/open-clone-init/)

## 그래프 위의 작성자 — GitKraken 조사 (2026-12-16)

공개 도움말의 글과 화면 그림만 보았다. 코드 · 그림은 옮기지 않았다.

- GitKraken Desktop 의 기본 칸은 브랜치 / 태그 · 그래프 · 메시지 셋이고, 작성자 · 날짜 · SHA 는 골라 켜는 칸이다.
- 도움말 화면 그림에서 **보통 커밋은 작성자 원**(줄기 색 테두리), **머지 커밋은 작은 점**이다. 원은 사진 또는 머리글자를 고를 수 있다.

GitPolestar 가 다르게 한 것: 원을 커밋마다 되풀이하지 않는다 — 줄기가 시작되는 커밋(머지로 들어온 가지의 끝)과 사람이 바뀌는 커밋에만(`src/renderer/src/graph/faces.ts`), 나머지는 점이고 가리키거나 고르면 그 자리에 떠오른다 · 북극성(HEAD) · 태그 별 · 머지 고리는 그대로 · 사진은 받지 않는다(메일 주소를 밖으로 보내지 않는다).

출처: [GitKraken 도움말 — Interface](https://help.gitkraken.com/start-here/interface) · [GitKraken 도움말 — Preferences](https://help.gitkraken.com/start-here/preferences/)
