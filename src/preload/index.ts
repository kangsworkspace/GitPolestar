import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ChangeReason, CommandRecord, MenuAction, RepoState, TailApi } from '../shared/types'
import type { LoginEvent } from '../shared/account'
import type { Progress } from '../shared/gitErrors'
import type { UpdateState } from '../shared/update'

const api: TailApi = {
  pickRepo: () => ipcRenderer.invoke('repo:pick'),
  resolveRepo: (path) => ipcRenderer.invoke('repo:resolve', path),
  log: (repo, skip, limit, view) => ipcRenderer.invoke('git:log', repo, skip, limit, view),
  refs: (repo) => ipcRenderer.invoke('git:refs', repo),
  show: (repo, hash, quiet) => ipcRenderer.invoke('git:show', repo, hash, quiet),
  status: (repo, quiet) => ipcRenderer.invoke('git:status', repo, quiet),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onCommand: (cb) => {
    const h = (_e: unknown, rec: CommandRecord) => cb(rec)
    ipcRenderer.on('git:command', h)
    return () => ipcRenderer.removeListener('git:command', h)
  },
  onMenu: (cb) => {
    const h = (_e: unknown, a: MenuAction) => cb(a)
    ipcRenderer.on('menu', h)
    return () => ipcRenderer.removeListener('menu', h)
  },
  setThemeMenu: (themes, current) => ipcRenderer.send('menu:themes', themes, current),
  write: (repo, action) => ipcRenderer.invoke('git:write', repo, action),
  undo: (repo) => ipcRenderer.invoke('git:undo', repo),
  diff: (repo, req, quiet, ws) => ipcRenderer.invoke('git:diff', repo, req, quiet, ws),
  images: (repo, req) => ipcRenderer.invoke('git:images', repo, req),
  conflict: (repo) => ipcRenderer.invoke('git:conflict', repo),
  mergeDoc: (repo, path) => ipcRenderer.invoke('git:merge-doc', repo, path),
  rebasePlan: (repo, from) => ipcRenderer.invoke('git:rebase-plan', repo, from),
  predict: (repo, picked) => ipcRenderer.invoke('git:predict', repo, picked),
  prs: (repo) => ipcRenderer.invoke('gh:prs', repo),
  createPr: (repo, draft) => ipcRenderer.invoke('gh:create', repo, draft),
  prView: (repo, n) => ipcRenderer.invoke('gh:view', repo, n),
  prDiff: (repo, n) => ipcRenderer.invoke('gh:diff', repo, n),
  prAct: (repo, act) => ipcRenderer.invoke('gh:act', repo, act),
  prRules: (repo) => ipcRenderer.invoke('gh:rules', repo),
  prChoices: (repo, base) => ipcRenderer.invoke('gh:choices', repo, base),
  history: (repo, writes) => ipcRenderer.invoke('git:history', repo, writes),
  cancel: (repo) => ipcRenderer.send('git:cancel', repo),
  watch: (repo) => ipcRenderer.invoke('repo:watch', repo),
  unwatch: (repo) => ipcRenderer.invoke('repo:unwatch', repo),
  openTerminal: (repo) => ipcRenderer.invoke('repo:terminal', repo),
  popupMenu: (items) => ipcRenderer.invoke('ui:menu', items),
  menuAt: (x, y) => ipcRenderer.send('ui:menu-at', x, y),
  onChanged: (cb) => {
    const h = (_e: unknown, repo: string, reason: ChangeReason) => cb(repo, reason)
    ipcRenderer.on('repo:changed', h)
    return () => ipcRenderer.removeListener('repo:changed', h)
  },
  probe: (repo) => ipcRenderer.invoke('app:probe', repo),
  openEditor: (repo, path, line) => ipcRenderer.invoke('editor:open', repo, path, line),
  editConflict: (repo, path, content, line) => ipcRenderer.invoke('conflict:edit', repo, path, content, line),
  conflictMarkers: (repo, path) => ipcRenderer.invoke('conflict:markers', repo, path),
  pushGap: (repo, remote, branch) => ipcRenderer.invoke('git:push-gap', repo, remote, branch),
  find: (repo, query) => ipcRenderer.invoke('git:find', repo, query),
  files: (repo) => ipcRenderer.invoke('git:files', repo),
  lastTouch: (repo, path) => ipcRenderer.invoke('git:last-touch', repo, path),
  stashFiles: (repo) => ipcRenderer.invoke('git:stashFiles', repo),
  compare: (repo, hash, quiet) => ipcRenderer.invoke('git:compare', repo, hash, quiet),
  fileLog: (repo, path, rev) => ipcRenderer.invoke('git:file-log', repo, path, rev),
  blame: (repo, path, rev) => ipcRenderer.invoke('git:blame', repo, path, rev),
  revealFile: (repo, path) => ipcRenderer.send('repo:reveal-file', repo, path),
  setAttention: (alert) => ipcRenderer.send('ui:attention', alert),
  account: (repo) => ipcRenderer.invoke('account:state', repo),
  login: (repo) => ipcRenderer.invoke('account:login', repo),
  cancelLogin: () => ipcRenderer.send('account:login-cancel'),
  onLogin: (cb) => {
    const h = (_e: unknown, ev: LoginEvent) => cb(ev)
    ipcRenderer.on('account:login-event', h)
    return () => ipcRenderer.removeListener('account:login-event', h)
  },
  logout: (repo) => ipcRenderer.invoke('account:logout', repo),
  identity: (repo) => ipcRenderer.invoke('account:identity', repo),
  setIdentity: (name, email, repo) => ipcRenderer.invoke('account:set-identity', name, email, repo),
  installGh: (repo) => ipcRenderer.invoke('account:install-gh', repo),
  ghRepos: (repo) => ipcRenderer.invoke('account:repos', repo),
  pickFolder: (kind) => ipcRenderer.invoke('account:pick-folder', kind),
  clone: (parent, url, folder) => ipcRenderer.invoke('account:clone', parent, url, folder),
  onCloneProgress: (cb) => {
    const h = (_e: unknown, p: Progress) => cb(p)
    ipcRenderer.on('account:clone-progress', h)
    return () => ipcRenderer.removeListener('account:clone-progress', h)
  },
  initRepo: (dir) => ipcRenderer.invoke('account:init', dir),
  remoteUrl: (repo, remote) => ipcRenderer.invoke('git:remote-url', repo, remote),
  publishInfo: (repo) => ipcRenderer.invoke('publish:info', repo),
  publish: (repo, draft) => ipcRenderer.invoke('publish:create', repo, draft),
  publishConnect: (repo, url) => ipcRenderer.invoke('publish:connect', repo, url),
  openUrl: (url) => ipcRenderer.send('app:open-url', url),
  welcomeNeeded: () => ipcRenderer.invoke('app:welcome'),
  checkRepos: (paths) => ipcRenderer.invoke('repo:check', paths),
  initHere: (dir) => ipcRenderer.invoke('repo:init-here', dir),
  reveal: (path) => ipcRenderer.send('repo:reveal', path),
  appVersion: () => ipcRenderer.invoke('app:version'),
  update: () => ipcRenderer.invoke('update:get'),
  onUpdate: (cb) => {
    const h = (_e: unknown, s: UpdateState) => cb(s)
    ipcRenderer.on('update:state', h)
    return () => ipcRenderer.removeListener('update:state', h)
  },
  checkUpdate: () => ipcRenderer.send('update:check'),
  downloadUpdate: () => ipcRenderer.send('update:download'),
  cancelUpdate: () => ipcRenderer.send('update:cancel'),
  restartUpdate: () => ipcRenderer.send('update:restart'),
  about: () => ipcRenderer.send('app:about'),
  shortcuts: () => ipcRenderer.invoke('app:shortcuts'),
  setZoom: (factor) => ipcRenderer.send('ui:zoom', factor),
  onRepoState: (cb) => {
    const h = (_e: unknown, repo: string, state: RepoState) => cb(repo, state)
    ipcRenderer.on('repo:state', h)
    return () => ipcRenderer.removeListener('repo:state', h)
  }
}

contextBridge.exposeInMainWorld('tail', api)
