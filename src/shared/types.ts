// Types shared by the main process, preload and renderer.
// Keep this file free of Node / DOM imports.
import type { WriteAction } from './commands'
import type { Failure, Progress } from './gitErrors'

export type RefKind = 'head' | 'local' | 'remote' | 'tag' | 'stash' | 'other'

export interface Ref {
  /** Full ref name, e.g. refs/heads/main */
  full: string
  /** Short display name, e.g. main, origin/main, v1.0 */
  name: string
  kind: RefKind
  /** True for the branch HEAD points at (or HEAD itself when detached). */
  isHead?: boolean
}

export interface Commit {
  hash: string
  parents: string[]
  author: string
  email: string
  /** Author time, unix seconds */
  time: number
  refs: Ref[]
  subject: string
  /** Set on rows that stand for a stash entry: the selector, e.g. stash@{0} */
  stash?: string
}

/** One entry of `git stash list`. */
export interface StashEntry {
  hash: string
  /** The commit the stash was made on (first parent) */
  base: string
  /** stash@{n} */
  ref: string
  time: number
  /** Message without the 「On main: 」 prefix */
  message: string
  /** Branch it was made on, if git recorded one */
  branch?: string
  /** The whole line of the list: 「On main: msg」, or git's own 「WIP on main: abc1234 subject」 */
  raw: string
}

export interface ChangedFile {
  /** Single-letter status: A M D R C T U X */
  status: string
  path: string
  /** Original path for renames / copies */
  from?: string
  /** Similarity score for R / C */
  score?: number
  /** Lines added / removed (numstat); undefined for binary files */
  adds?: number
  dels?: number
  binary?: boolean
  /** A stash keeps new (untracked) files in a commit of their own: read this file's diff there */
  at?: string
}

/** Which diff to read (M3). Paths are repository-relative. */
export type DiffReq =
  /** One file of a commit, against its first parent (root commit: against nothing). */
  | { kind: 'commit'; hash: string; path: string; from?: string; /** read here instead (ChangedFile.at) */ at?: string }
  /** Uncommitted: staged = HEAD → index, else index → worktree. untracked = a new file not in the index. */
  | { kind: 'work'; path: string; staged: boolean; untracked?: boolean; from?: string }
  /** What `tip` changed in one file since it split from `base` (`git diff base...tip`) — 충돌 미리 알림 「파일 보기」 (M5). */
  | { kind: 'range'; base: string; tip: string; path: string; label?: string }
  /** A commit → the file on disk now (「작업 폴더와 비교」, 12-16) */
  | { kind: 'against'; hash: string; path: string; from?: string }

/** Which branches · tags the graph draws (숨기기 · 이것만 보기, 12-16). Full ref names; `only` wins over `hide`. */
export interface GraphView {
  hide?: string[]
  only?: string[]
}

/** One commit of a file's history; `path` is the file's name back then. */
export interface FileRev {
  hash: string
  author: string
  email: string
  time: number
  subject: string
  status: string
  path: string
  from?: string
}

/** One line of a file and the commit it comes from (null = not committed yet). */
export interface BlameLine {
  hash: string | null
  line: number
  text: string
  author: string
  email: string
  time: number
  subject: string
}

export interface DiffResult {
  /** null = no difference (any more) */
  file: import('./diff').FileDiff | null
  /** The output was cut at the size limit */
  truncated: boolean
}

export interface CommitDetail {
  hash: string
  parents: string[]
  author: string
  email: string
  authorTime: number
  committer: string
  committerEmail: string
  commitTime: number
  message: string
  files: ChangedFile[]
}

export interface StatusFile {
  /** Index (staged) status letter or '.' */
  x: string
  /** Worktree status letter or '.' */
  y: string
  path: string
  from?: string
  kind: 'changed' | 'renamed' | 'unmerged' | 'untracked' | 'ignored'
}

export interface WorkStatus {
  oid?: string
  head?: string
  upstream?: string
  ahead?: number
  behind?: number
  files: StatusFile[]
}

export interface BranchRef {
  full: string
  name: string
  kind: RefKind
  /** Commit hash the ref points at (annotated tags are peeled). */
  target: string
  upstream?: string
  /** Remote name of the upstream (`%(upstream:remotename)`) */
  upstreamRemote?: string
  /** Where git pushes it, when a setting says so (`%(push:remotename)`) */
  pushRemote?: string
  track?: string
}

/** Why the window reads a repository again: the app's own write · .git changed outside (a terminal, an agent) · an automatic fetch brought something. */
export type ChangeReason = 'self' | 'external' | 'auto'

export interface RefList {
  head: { detached: boolean; branch?: string; hash?: string }
  refs: BranchRef[]
  /** `git remote` names */
  remotes?: string[]
  /** Remote → its default branch, where git knows it (origin/HEAD) */
  defaults?: Record<string, string>
  stashes?: StashEntry[]
  /** Branches checked out in other folders of this repository (git worktree). This folder is not among them. */
  worktrees?: Worktree[]
}

export interface Worktree {
  path: string
  branch: string
}

/** One git invocation, shown in the bottom command bar. */
export interface CommandRecord {
  id: number
  repo: string
  args: string[]
  /** Exit code, null while running or when killed */
  code: number | null
  ms: number
  startedAt: number
  stderr?: string
  /** Still running (a write, or the long-lived log stream) */
  running?: boolean
  /** Not run at all — blocked by a repository rule (「실행 안 함」) */
  blocked?: string
  /** Write commands are marked so the command line can tell them from reads */
  write?: boolean
  /** Not git: the GitHub CLI (PR, M4b). Missing = git */
  tool?: 'gh' | 'brew'
}

export interface RepoInfo {
  root: string
  name: string
  /** The folder asked for is inside this repository, not its top: `src/api` */
  inside?: string
}

export interface LogPage {
  commits: Commit[]
  /** True when git returned fewer than requested — no more history. */
  end: boolean
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string; code?: OpenFailCode }

/** Why a folder did not open (창 틀 12-15): each one gets its own band, never silence. */
export type OpenFailCode = 'not-repo' | 'inside' | 'missing' | 'not-dir' | 'not-empty' | 'git'

/** Per-repository rules (설정 › 저장소, M4b). Kept in the app's settings file, never in the repository. Missing = allowed. */
export interface RepoRules {
  push?: boolean
  forcePush?: boolean
  pr?: boolean
  /** Branches that ask first for commit / reset / rebase / merge, and can't be force-pushed or deleted remotely. `*` = one level */
  protect?: string[]
  /** Minutes between automatic fetches (0 = off); missing = the app default */
  autoFetch?: number
}

export interface Settings {
  recent: string[]
  openTabs: string[]
  activeTab?: string
  theme: string
  /** 「맥 설정 따라」: macOS dark mode = 밤, light mode = 낮 (theme is kept for when it is turned off). Off by default. */
  themeFollowSystem?: boolean
  /**
   * rail: the sidebar is folded to icons + numbers (its width is kept in `sidebar`).
   * cols: commit list columns the user resized (missing = the theme's width); graph null = auto
   */
  layout: { sidebar: number; detail: number; graph: number | null; rail?: boolean; cols?: { ref?: number; hash?: number } }
  window?: { width: number; height: number; x?: number; y?: number }
  /** Minutes between automatic fetches; 0 = off (plan: every 5 minutes, can be turned off) */
  autoFetchMinutes: number
  /** Keyed by repository root */
  repos?: Record<string, RepoRules>
  /** 숨기기 · 이것만 보기 (12-16), keyed by repository root. Missing = the whole graph */
  graphView?: Record<string, GraphView>
  /** Diff view: side by side or one column, inside the detail pane or over the graph (M3) */
  diff?: { split: boolean; wide: boolean; /** leave out changes of white space only */ ws?: boolean }
  /** Sidebar groups that are folded: local · remote · tag · stash · pr */
  collapsed?: string[]
  /** Stashes left out of the graph (their hashes), keyed by repository root */
  hiddenStashes?: Record<string, string[]>
  /** PR section: all (missing) · mine · waiting for my review */
  prFilter?: import('./pr').PrFilter
  /** 별자리 움직임 (M4c): 'on' · 'reduce'. Unset = the Mac's 「동작 줄이기」 decides. */
  motion?: 'on' | 'reduce'
  /** Last bg colour of each theme id shown (M5): the window's first paint before the page loads */
  windowBg?: Record<string, string>
  /** git to run (설정 › 일반, M5). Unset = TAIL_GIT, else `git` on PATH */
  gitPath?: string
  /** 「편집기에서 열기」 command (설정 › 일반, M5). Unset = $VISUAL · $EDITOR · VS Code · TextEdit */
  editor?: string
  /** 설정 › 일반 › 언어. Unset = the Mac's language */
  lang?: import('./i18n').Lang
  /** 설정 › 일반 › 바깥 작업 재생 (12-21): show what was done outside the app, one thing after another. Unset = on */
  replay?: boolean
  /** 설정 › 일반 › 자동 업데이트: download a new version without being asked. Unset = off (it still looks) */
  autoUpdate?: boolean
  /** 확대 (⌘+ ⌘- ⌘0, 창 틀 12-15). Unset = 100% */
  zoom?: number
  /** 시작 화면 (12-14): finished or skipped. Unset = show it on the next start */
  welcome?: import('./account').WelcomeRecord
  /** 패치노트: the newest version whose start has been seen. An update shows them once */
  notesSeen?: string
}

export const DEFAULT_SETTINGS: Settings = {
  recent: [],
  openTabs: [],
  theme: 'v3-01-midnight',
  layout: { sidebar: 220, detail: 320, graph: null },
  autoFetchMinutes: 5
}

/** Result of one write command (main/git/hub.ts). */
export interface WriteResult {
  ok: boolean
  /** The argv that ran (or would have run, when blocked) */
  args: string[]
  code: number | null
  ms: number
  stdout: string
  stderr: string
  failure?: Failure
  /** Exit 0 but worth a line, e.g. 「No local changes to save」 */
  notice?: string
  /** One line from git's output for the band */
  line?: string
}

/** Write queue of one repository, as the window sees it. */
export interface RepoState {
  /** Label of the write running now */
  running: string | null
  /** What it is, whatever the language of the label (WriteKind · 'publish') */
  kind?: string
  /** The clock's own fetch runs (then `running` is null: a click may come before it) */
  auto?: boolean
  /** Writes waiting behind it */
  waiting: number
  /** The running write passed 30 s: offer 「터미널에서 이어서」 */
  slow: boolean
  progress?: Progress
  /** Auto-fetch stopped for this repository because of this failure */
  autoFetchError?: string
  /** What Undo would do now (toolbar button · ⌘Z) */
  undo?: UndoView
  /** Said once: a pop stopped on conflicts, they are resolved now, and git kept the stash */
  stashLeft?: { ref: string; hash: string }
}

/** The Undo button as the window sees it (M3). */
export interface UndoView {
  /** Short name of the app action it undoes, e.g. 「커밋」 */
  label?: string
  /** Set when the button is off: why */
  off?: string
  /** Sentence for the confirmation band */
  text?: string
  /** git commands it will run, formatted */
  steps?: string[]
  /** The reflog line of the action (HEAD@{0}) when it moved HEAD */
  reflog?: string
}

/** One theme in the 보기 › 테마 menu. */
export interface ThemeMenuItem {
  id: string
  name: string
}

export interface MenuItem {
  id: string
  label: string
  enabled?: boolean
  separator?: boolean
  /** Opens to the side (the ids are still unique in the whole menu) */
  submenu?: MenuItem[]
  /** Ticked: the choice that holds now */
  checked?: boolean
  /** A text field's own command: macOS does it, nothing is returned */
  role?: 'cut' | 'copy' | 'paste' | 'selectAll'
  /** Shortcut shown on the item (Electron accelerator, e.g. CmdOrCtrl+R) — shown only, the menu bar runs it */
  accel?: string
}

/** The API exposed on window.tail by the preload script. */
export interface TailApi {
  pickRepo(): Promise<string | null>
  resolveRepo(path: string): Promise<Result<RepoInfo>>
  log(repo: string, skip: number, limit: number, view?: GraphView): Promise<Result<LogPage>>
  refs(repo: string): Promise<Result<RefList>>
  show(repo: string, hash: string, quiet?: boolean): Promise<Result<CommitDetail>>
  /** `quiet` (also diff · compare): not in the command line — nobody asked, the window only looks (renderer/follow.ts) */
  status(repo: string, quiet?: boolean): Promise<Result<WorkStatus>>
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  pathForFile(file: File): string
  onCommand(cb: (rec: CommandRecord) => void): () => void
  onMenu(cb: (action: MenuAction) => void): () => void
  /** Tell the main process which skins exist so the View menu can list them. */
  setThemeMenu(themes: ThemeMenuItem[], current: string): void
  /** Run a write through the repository's queue. */
  write(repo: string, action: WriteAction): Promise<WriteResult>
  /** Undo the last app action of this repository (M3). */
  undo(repo: string): Promise<WriteResult>
  /** One file's diff (M3). */
  /** `ws`: changes of white space only are left out */
  diff(repo: string, req: DiffReq, quiet?: boolean, ws?: boolean): Promise<Result<DiffResult>>
  /** A changed picture, before and after */
  images(repo: string, req: DiffReq): Promise<import('./images').ImagePair>
  /** What is stopped on conflicts (M4a), or null */
  conflict(repo: string): Promise<import('./conflict').ConflictState | null>
  /** The 3-way document of one conflicted file (M4a) */
  mergeDoc(repo: string, path: string): Promise<Result<import('./conflict').MergeDoc>>
  /** The commits 「여기서부터 다시 정리…」 would rewrite (M4b) */
  rebasePlan(repo: string, from: string): Promise<Result<import('./rebase').RebasePlan>>
  /** 충돌 미리 알림 (M4c): trial merges of the current branch with its targets (merge-tree, nothing written). `into`: only `picked` into that branch */
  predict(repo: string, picked?: string, into?: string): Promise<import('./predict').Prediction>
  /** Open PRs through the logged-in gh (M4b) */
  prs(repo: string): Promise<{ state: import('./pr').GhState; prs: import('./pr').PullRequest[] }>
  /** gh pr create (M4b) */
  createPr(repo: string, draft: import('./pr').PrDraft): Promise<Result<import('./pr').PrCreated>>
  /** One PR: its text, commits, checks, reviews and comments */
  prView(repo: string, n: number): Promise<Result<import('./pr').PrDetail>>
  /** Its changed files, each with its diff */
  prDiff(repo: string, n: number): Promise<Result<import('./diff').FileDiff[]>>
  /** Merge · close · reopen · ready · comment · review · checkout */
  prAct(repo: string, act: import('./pr').PrAct): Promise<Result<void>>
  /** Ways of merging the repository allows (null = could not be read) */
  prRules(repo: string): Promise<import('./pr').PrRules | null>
  /** Templates · people · labels for 「PR 만들기」 */
  prChoices(repo: string, base: string): Promise<import('./pr').PrChoices>
  /** Commands the app ran in this repository this session, newest first (「기록」). */
  history(repo: string, writes: boolean): Promise<CommandRecord[]>
  /** Stop the running write (「중단」). */
  cancel(repo: string): void
  /** Start / stop watching .git of a repository shown in a tab. */
  watch(repo: string): Promise<void>
  unwatch(repo: string): Promise<void>
  /** 「터미널에서 열기」 */
  openTerminal(repo: string): Promise<void>
  /** Native context menu at the pointer; resolves with the chosen id or null. */
  popupMenu(items: MenuItem[]): Promise<string | null>
  /** The next menu was asked for with a key: it opens here (page coordinates) instead */
  menuAt(x: number, y: number): void
  onChanged(cb: (repo: string, reason: ChangeReason) => void): () => void
  onRepoState(cb: (repo: string, state: RepoState) => void): () => void
  /** 설정 › 일반 (M5): the git and editor the app would use */
  probe(repo?: string): Promise<Probe>
  /** 「편집기에서 열기」 (M5) */
  openEditor(repo: string, path: string, line?: number): Promise<EditorResult>
  /** 3분할 「편집기에서 열기」: write `content` (unless null) into the work file, then open it */
  editConflict(repo: string, path: string, content: string | null, line?: number): Promise<EditorResult>
  /** Conflict markers left in the work file (null = can't read) */
  conflictMarkers(repo: string, path: string): Promise<boolean | null>
  /** Push rejected (M5): old commits of a rewritten branch, or someone else's? */
  pushGap(repo: string, remote: string, branch: string): Promise<import('./pushGap').PushGap>
  /** ⌘K 찾기 (M5): commits beyond the loaded ones (message · hash) */
  find(repo: string, query: string): Promise<FoundCommit[]>
  /** ⌘K 찾기: tracked files */
  files(repo: string): Promise<string[]>
  /** The last commit that touched a file */
  lastTouch(repo: string, path: string): Promise<string | null>
  /** 우클릭 (12-16): files that differ between a commit and the working tree */
  compare(repo: string, hash: string, quiet?: boolean): Promise<Result<ChangedFile[]>>
  /** 꺼내기 목록 (12-22): how many files each stash holds, by its hash */
  stashFiles(repo: string): Promise<Record<string, number>>
  /** The commits that changed a file, through renames */
  fileLog(repo: string, path: string, rev?: string): Promise<Result<FileRev[]>>
  blame(repo: string, path: string, rev?: string): Promise<Result<BlameLine[]>>
  /** Finder: show the file in its folder */
  revealFile(repo: string, path: string): void
  /** Menu bar (Tray) dot: stopped on conflicts / a failure on screen */
  setAttention(alert: 'conflict' | 'fail' | null): void
  /** 계정 (12-14): gh here · logged in · who */
  account(repo?: string): Promise<import('./account').GhAuth>
  /** 「GitHub 로그인」: gh auth login --web; the code arrives through onLogin, the end here */
  login(repo?: string): Promise<import('./account').LoginEvent>
  cancelLogin(): void
  onLogin(cb: (e: import('./account').LoginEvent) => void): () => void
  logout(repo?: string): Promise<Result<void>>
  /** git user.name · user.email as git would use them in `repo` (or globally) */
  identity(repo?: string): Promise<import('./account').Identity>
  /** git config --global user.name · user.email */
  setIdentity(name: string, email: string, repo?: string): Promise<Result<import('./account').Identity>>
  /** 「gh 설치」 = brew install gh */
  installGh(repo?: string): Promise<Result<void>>
  /** gh repo list (「복제」) */
  ghRepos(repo?: string): Promise<Result<import('./account').GhRepo[]>>
  /** Folder dialog: where a clone goes · an empty folder for 「새 저장소」 */
  pickFolder(kind: 'clone' | 'new'): Promise<string | null>
  clone(parent: string, url: string, folder: string): Promise<Result<string>>
  onCloneProgress(cb: (p: Progress) => void): () => void
  initRepo(dir: string): Promise<Result<string>>
  remoteUrl(repo: string, remote: string): Promise<string | null>
  openUrl(url: string): void
  /** 「GitHub에 올리기」 (결정 2026-12-15): organizations · addresses in the commits */
  publishInfo(repo: string): Promise<import('./publish').PublishInfo>
  /** gh repo create … --source . --push */
  publish(repo: string, draft: import('./publish').PublishDraft): Promise<import('./publish').PublishResult>
  /** 「주소로 잇기」: git remote add origin + push -u */
  publishConnect(repo: string, url: string): Promise<import('./publish').PublishResult>
  /** First run: no record of the 시작 화면 in settings */
  welcomeNeeded(): Promise<boolean>
  /** 창 틀 (12-15): which of these paths are git repositories now (최근 목록 흐림) */
  checkRepos(paths: string[]): Promise<boolean[]>
  /** `git init` in a folder that already has files (「git init」 on the band) */
  initHere(dir: string): Promise<Result<string>>
  /** Finder: show the folder */
  reveal(path: string): void
  appVersion(): Promise<string>
  update(): Promise<import('./update').UpdateState>
  onUpdate(cb: (s: import('./update').UpdateState) => void): () => void
  checkUpdate(): void
  /** 「새 버전 · 업데이트」: download what the last look found */
  downloadUpdate(): void
  cancelUpdate(): void
  /** Quit, install the downloaded version, start again */
  restartUpdate(): void
  /** The 단축키 sheet, made from the menu bar */
  shortcuts(): Promise<import('./frame').ShortcutRow[]>
  setZoom(factor: number): void
}

export interface Probe {
  git: { bin: string; version?: string; error?: string }
  editor: { name: string; from: string }
}

export type EditorResult = { ok: true; editor: string } | { ok: false; error: string }

export interface FoundCommit {
  hash: string
  subject: string
  author: string
  time: number
}

export type MenuAction =
  | { type: 'open' }
  | { type: 'open-path'; path: string }
  | { type: 'close-tab' }
  | { type: 'reload' }
  | { type: 'theme'; id: string }
  | { type: 'tab'; index: number }
  | { type: 'git'; op: 'fetch' | 'pull' | 'push' | 'branch' | 'stash' | 'stash-message' | 'pop' }
  | { type: 'focus' }
  | { type: 'undo' }
  | { type: 'history' }
  | { type: 'settings' }
  | { type: 'notes' }
  | { type: 'pr' }
  | { type: 'new-tab' }
  | { type: 'reopen-tab' }
  | { type: 'tab-step'; dir: 1 | -1 }
  | { type: 'zoom'; dir: 1 | -1 | 0 }
  | { type: 'find' }
  | { type: 'terminal' }
  /** The main process changed settings (menu 「자동 fetch」): read them again */
  | { type: 'settings-sync' }
  /** The language changed (설정 › 일반 › 언어) */
  | { type: 'lang'; lang: import('./i18n').Lang }
