<div align="center">

<img src="build/icon.png" width="112" alt="GitPolestar">

# GitPolestar

브랜치가 엉켜도 길은 잃지 않게.<br>그래프 · 커밋 · 브랜치 · PR 만 하는 가벼운 맥용 git 앱.

[![release](https://img.shields.io/github/v/release/kangsworkspace/GitPolestar?label=release&color=1c5fd6)](https://github.com/kangsworkspace/GitPolestar/releases/latest)
![macOS 13+](https://img.shields.io/badge/macOS-13%2B%20%C2%B7%20Apple%20Silicon-555)
[![MIT](https://img.shields.io/badge/license-MIT-555)](LICENSE)

**한국어** | [English](README.en.md)

[소개 페이지 · gitpolestar.healthycode.ai.kr](https://gitpolestar.healthycode.ai.kr)

![커밋 그래프와 커밋 내용](docs/images/ko/graph.png)

### [↓ macOS용 받기 (Apple Silicon)](https://github.com/kangsworkspace/GitPolestar/releases/latest/download/GitPolestar-arm64.dmg)

</div>

맥에 있는 `git` 과 `gh` 를 그대로 부른다. 버튼에 마우스를 올리면 실행할 명령이 먼저 보인다. AI 기능은 없다. 무료 · MIT.

## 설치

1. [`GitPolestar-arm64.dmg`](https://github.com/kangsworkspace/GitPolestar/releases/latest/download/GitPolestar-arm64.dmg) 를 받는다.
2. 열어서 앱을 「응용 프로그램」 폴더로 끈다.
3. 연다. Apple 서명 · 공증이 돼 있어 그냥 열린다.

새 버전이 나오면 창 맨 위에 「새 버전 · 업데이트」 단추가 뜬다. 누르면 받고, 다 받으면 「재시작해서 업데이트」. 알아서 받게 하려면 설정(⌘,) › 일반 › 자동 업데이트.

## 화면

| | |
|---|---|
| ![충돌 예상 띠와 부딪히는 파일](docs/images/ko/predict.png) | ![3분할 병합](docs/images/ko/merge.png) |
| **충돌 미리 알림** — merge · rebase 전에 부딪힐 파일을 본다 | **3분할 병합** — 내 쪽 · 들어오는 쪽 · 둘 다 |
| ![커밋 그래프](docs/images/ko/graph.png) | ![시작 화면](docs/images/ko/start.png) |
| **그래프** — 파란 북극성이 지금 있는 커밋 | **시작 화면** — 열기 · 복제 · 새로 만들기 |

앱 화면은 한국어 · 영어. 맥 언어를 따르고 설정 › 일반 › 언어에서 고른다.

## 필요한 것

- Apple Silicon 맥 · macOS 13 이상
- `git` (2.38 이상이면 충돌 미리 알림이 줄 단위까지 나온다)
- GitHub 를 쓰려면 [`gh`](https://cli.github.com). 없으면 앱 안에 「gh 설치」 버튼이 나온다

<details>
<summary><b>쓰기</b> — 하고 싶은 일을 어디서 하나</summary>

| 하고 싶은 일 | 어디서 |
|---|---|
| 저장소 열기 · 복제 · 새로 만들기 | 새 탭 화면(⌘T). 폴더를 창에 끌어다 놓아도 된다 |
| GitHub 로그인 | 첫 화면 「GitHub로 시작하기」, 또는 설정(⌘,) › 계정 |
| 커밋 | 목록 맨 위 「작업 중」 줄 → 파일이나 줄을 골라 담고 ⌘↵ |
| 여러 파일 한꺼번에 담기 · 빼기 · 버리기 | ⌘클릭으로 고르고 오른쪽 클릭. 담기 · 빼기는 Space 로도 |
| 원격 확인(Fetch) · 내려받기(Pull) · 올리기(Push) · 브랜치 · 임시 보관(Stash) · 꺼내기(Pop) | 툴바 |
| 파일만 골라 임시 보관 | 파일을 ⌘클릭으로 고르고 오른쪽 클릭. 이름은 커밋 요약에 적어 두거나 「메시지 붙여 임시 보관…」 |
| 임시 보관한 것 꺼내기 · 버리기 | 툴바 「꺼내기」(⌥⌘P)를 누르면 목록이 열린다. 커서를 올리면 담긴 파일과 바뀐 줄이 보인다 |
| 임시 보관한 것 다루기 | 그래프의 네모나 사이드바에서 오른쪽 클릭 — 꺼내기 · 적용 · 브랜치 만들기 · 메시지 고치기 · 숨기기 · 버리기 |
| GitHub 에 처음 올리기 | 원격이 없는 저장소면 올리기(Push) 자리에 「GitHub에 올리기」 |
| 병합(Merge) · 재배치(Rebase) | 브랜치 이름을 다른 브랜치 위로 끌기, 또는 브랜치 오른쪽 메뉴 |
| 커밋 순서 · 메시지 정리 | 커밋 오른쪽 메뉴 「여기부터 커밋 정리 (rebase -i)…」 |
| 충돌 해결 | 멈추면 화면이 바뀐다. 내 쪽 · 들어오는 쪽 · 둘 다를 고르거나 직접 고치기 |
| PR 만들기 | 브랜치를 다른 브랜치로 끌어 놓기 · 이름표 우클릭 · 툴바 「PR」(⇧⌘P) |
| PR 보기 · 병합 · 닫기 · 댓글 | 왼쪽 PR 목록이나 이름표의 `#번호` |
| 실행 취소(Undo) | ⌘Z — 무엇을 어떻게 되돌릴지 먼저 보여 준다 |
| 다른 폴더(워크트리)에 열린 브랜치 | 사이드바에서 두 번 누르면 그 폴더를 탭으로 연다 |
| 아무거나 찾기 | ⌘K — 명령 · 브랜치 · 커밋(작성자로도) · 파일 |

### GitHub 에 처음 올리기

1. 툴바 「GitHub에 올리기」. 로그인 전이면 그 자리가 「GitHub 로그인」이고, 커밋이 없으면 「커밋 필요」이 나온다.
2. 올릴 곳(내 계정 · 조직) · 이름 · 설명 · 비공개 / 공개. **처음 값은 비공개**다.
3. 「올리기…」 → 실행할 `gh repo create …` 를 확인 → 「올리기」. 저장소를 만들고 `origin` 을 잇고 지금 브랜치를 push 한다.

공개로 올리면 커밋에 적힌 메일도 공개된다. 그래서 공개를 고르면 이미 커밋에 있는 메일을 보여 주고, 「이 저장소는 noreply 이메일로 커밋」을 켜 둔다. 앞으로의 커밋에만 걸리고 이 저장소의 `--local` 설정만 바꾼다.

GitHub 에 빈 저장소가 이미 있거나 다른 서비스를 쓰면 시트 아래 「주소로 연결」, 또는 ⌘K 「주소로 연결…」(로그인 없이 된다).

### 저장소마다 규칙

설정(⌘,) › 저장소: 올리기 금지 · 강제 올리기 금지 · 보호 브랜치 · 자동 원격 확인 간격. 앱 설정에만 저장하고 저장소 안에는 아무것도 쓰지 않는다.

### 충돌 미리 알림

merge · rebase 를 하기 전에 지금 브랜치와 다른 브랜치가 부딪힐지 미리 본다. 시험 합치기는 임시 폴더에서만 하고 저장소는 그대로다.

</details>

<details>
<summary><b>단축키</b></summary>

| 어디 | 키 |
|---|---|
| 앱 · 파일 · 보기 | ⌘, 설정 · ⌘O 저장소 열기 · ⌘R 새로고침 · ⌘K 찾기 · ⌘⇧L 기록 패널 |
| 탭 | ⌘T 새 탭 · ⌘W 탭 닫기(마지막 탭이면 새 탭 화면) · ⇧⌘T 닫은 탭 다시 열기 · ⇧⌘[ / ⇧⌘] 앞 / 다음 탭 · ⌘1–⌘9 탭 고르기 · 탭 가운데 클릭 = 닫기 |
| 확대 | ⌘+ 확대 · ⌘- 축소 · ⌘0 실제 크기 (상태 막대의 % 를 눌러도 100%) |
| 편집 | ⌘Z 실행 취소 띠 열기 (입력칸에 초점이 있으면 글자 되돌리기 · 충돌로 멈춘 동안은 「중단」 띠) |
| 충돌 3분할 | F7 / ⇧F7 다음 / 앞 충돌 · 1 내 쪽 · 2 들어오는 쪽 · 3 둘 다 · 0 둘 다 빼기 · ⌘S 저장하고 해결(파일 쓰기 + `git add`) · Esc 닫기 |
| 충돌 칸 | ⌘↵ 계속 (병합 커밋 만들기) |
| 저장소 | ⌥⌘F 원격 확인 · ⌥⌘↓ 내려받기 · ⌥⌘↑ 올리기 · ⌘B 브랜치 만들기 · ⌥⌘S 임시 보관 · ⇧⌥⌘S 메시지 붙여 임시 보관 · ⌥⌘P 꺼내기 · ⇧⌘P PR 만들기 · ⌥⌘T 터미널에서 열기 |
| 커밋 정리 | ↑↓ 줄 고르기 · ⌥↑↓ 옮기기 · P pick · R reword · S squash · F fixup · D drop · ↵ 메시지 고치기(⌘↵ 적용) · Esc 닫기 |
| 커밋 목록 | ↑↓ / J K 커밋 이동 · PageUp/Down · Home/End |
| 커밋 패널 | ⌘↵ 커밋 · Space 담기 / 빼기 |
| 꺼내기 목록 | ↑↓ 고르기 · ↵ 꺼내기 · Delete 버리기(한 번 더 묻는다) · Esc 닫기 |
| diff | 줄 누르기 = 고르기 · ⇧누르기 = 범위 |
| 띠 | Esc 닫기 |

앱 안에서는 상태 막대의 ⌨ 로 본다.

</details>

## 개인정보

- 서버가 없다. 앱이 바깥과 주고받는 건 `git` · `gh` 가 하는 일, GitHub 프로필 그림, GitHub Releases 의 새 버전 확인뿐이다. 새 버전은 눌러야 받는다(「gh 설치」를 누르면 Homebrew).
- GitHub 토큰을 보거나 저장하지 않는다. 로그인은 `gh` 가 맡아 키체인에 둔다.
- 명령 기록은 켜 있는 동안 메모리에만 있다. 원격 주소에 토큰이 들어 있으면 명령 줄 · 기록 · 실패 띠에서 `***` 로 가린다.
- 앱이 파일로 남기는 건 설정(`~/Library/Application Support/GitPolestar/settings.json`) — 연 저장소 경로와 고른 값.

## 삭제

1. 앱을 끄고 `GitPolestar.app` 을 휴지통으로.
2. 설정 · 캐시까지 지우려면:

```sh
rm -rf ~/Library/Application\ Support/GitPolestar
rm -rf ~/Library/Caches/app.gitpolestar ~/Library/Caches/app.gitpolestar.ShipIt ~/Library/Caches/gitpolestar-updater
rm -rf ~/Library/HTTPStorages/app.gitpolestar
defaults delete app.gitpolestar
```

<details>
<summary>앱이 대신 해 준 일 — 다른 도구도 쓰는 것이라 남는다</summary>

| 남는 것 | 되돌리기 |
|---|---|
| GitHub 로그인 | `gh auth logout` |
| git 이 `gh` 로그인을 쓰는 설정 | `~/.gitconfig` 의 `credential` 칸 |
| git 이름 · 이메일 | `git config --global --unset user.name` · `user.email` |
| 복제하거나 만든 저장소 폴더 | 그대로 — 앱과 상관없는 보통 폴더 |

</details>

## 직접 만들기 · 함께 만들기

```sh
npm install
npm run dist       # release/GitPolestar-<버전>-arm64.dmg (임시 서명 — 처음 열 때 맥이 한 번 막는다)
```

개발 · 시험 · 릴리스는 [CONTRIBUTING.md](CONTRIBUTING.md), 참고한 오픈소스는 [docs/references.md](docs/references.md).

## 라이선스

[MIT](LICENSE)
