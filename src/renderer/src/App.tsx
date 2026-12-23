import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '@shared/i18n'
import { motionMode } from '@shared/motion'
import { rememberBg } from '@shared/windowBg'
import { CommandLine, StatusBar } from './components/CommandLine'
import { CommitList } from './components/CommitList'
import { Band } from './components/Band'
import { Dust } from './components/Dust'
import { Replay } from './components/Replay'
import { Tip } from './components/Tip'
import { Detail } from './components/Detail'
import { DiffView } from './components/DiffView'
import { HistoryPanel } from './components/HistoryPanel'
import { FilePast } from './components/FilePast'
import { Empty, OpenBand } from './components/Empty'
import { ShortcutSheet, useShortcuts } from './components/Shortcuts'
import { PatchNotes } from './components/PatchNotes'
import { startNotes, useNotes } from './notes'
import { SettingsSheet } from './components/Settings'
import { Sidebar } from './components/Sidebar'
import { Splitter } from './components/Splitter'
import { TitleBar } from './components/TitleBar'
import { runTool, Toolbar } from './components/Toolbar'
import { applyTheme, FOLLOW_SYSTEM, getTheme, themeName, THEMES } from './theme'
import { followFiles } from './follow'
import { selectThemeId, useStore } from './store'
import { MergeView } from './components/MergeView'
import { askAbort, useConflict } from './conflict'
import { useRebase } from './rebase'
import { RebaseView } from './components/RebaseView'
import { PrSheet } from './components/PrSheet'
import { PrView } from './components/PrView'
import { PublishSheet } from './components/PublishSheet'
import { openCurrent, usePr } from './pr'
import { dragSidebar, RAIL, SIDEBAR } from './rail'
import { usePublish } from './publish'
import { FindBox, useFind } from './components/Find'
import { DropMenu } from './components/DropMenu'
import { PopList } from './components/PopList'
import { useAttention } from './attention'
import { useLinger } from './linger'
import { installMenus } from './menuKit'
import { blankMenu } from './menuPlaces'
import { useAccount } from './account'
import { CloneSheet, Welcome } from './components/Welcome'

// Pane limits are structure, not theme (the sidebar's: rail.ts).
const DETAIL = { min: 240, max: 640 }
/** motion.css: the sidebar has folded or opened by then. */
const EASE_MS = 260

export function App() {
  const ready = useStore((s) => s.ready)
  const init = useStore((s) => s.init)
  const themeId = useStore(selectThemeId)
  const lang = useStore((s) => s.lang)
  const follow = useStore((s) => !!s.settings.themeFollowSystem)
  const layout = useStore((s) => s.settings.layout)
  const setLayout = useStore((s) => s.setLayout)
  const left = layout.rail ? RAIL : layout.sidebar
  // Folding / opening the sidebar glides (motion.css [data-ease]); dragging its edge follows the pointer as before.
  const rail = !!layout.rail
  const [railSettled, setRailSettled] = useState<boolean | null>(null)
  useEffect(() => {
    if (!ready || railSettled === rail) return
    const h = setTimeout(() => setRailSettled(rail), EASE_MS)
    return () => clearTimeout(h)
  }, [ready, rail, railSettled])
  const leftWas = useRef(layout.sidebar)
  const tabs = useStore((s) => s.tabs)
  const active = useStore((s) => s.active)
  const [dragging, setDragging] = useState(false)
  const wideDiff = useStore((s) => !!s.settings.diff?.wide)
  const historyOpen = useStore((s) => s.historyOpen)
  const settingsOpen = useStore((s) => s.settingsOpen)
  const theme = getTheme(themeId)
  const tab = tabs.find((t) => t.root === active) ?? null
  // The diff in the middle; just closed, it fades over the graph that is back.
  const wide = useLinger(tab?.diff && (wideDiff || tab.diff.req.kind === 'range') ? tab.diff : undefined, active ?? '')
  // The 3-way merge view takes the graph and the detail columns (M4a).
  const merging = useConflict((s) => (active ? !!s.merge[active] : false))
  // 「여기서부터 다시 정리」 (M4b) takes the same place.
  const rebasing = useRebase((s) => (active ? !!s.edits[active] : false))
  // So does a PR.
  const prView = usePr((s) => (active ? !!s.views[active] : false))
  const cover = merging || rebasing || prView
  const prOpen = usePr((s) => (active ? !!s.forms[active] : false))
  const publishOpen = usePublish((s) => (active ? !!s.forms[active] : false))
  const findOpen = useFind((s) => s.open)
  const welcome = useAccount((s) => !!s.welcome)
  const cloneOpen = useAccount((s) => s.cloneOpen)
  const keysOpen = useShortcuts((s) => s.open)
  const notesOpen = useNotes((s) => s.open)
  useAttention()
  // 계정 (12-14): who is logged in, and the 시작 화면 on the first run.
  useEffect(() => {
    if (!ready) return
    void useAccount.getState().refresh()
    void startNotes()
    void window.tail.welcomeNeeded().then((need) => need && useAccount.getState().setWelcome('start'))
  }, [ready])
  const motionSetting = useStore((s) => s.settings.motion)
  const [sysReduce, setSysReduce] = useState(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)

  // 별자리 움직임 (M4c): html[data-motion] = 설정 › 움직임, or the Mac's 「동작 줄이기」 when left alone.
  useEffect(() => {
    const mq = matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setSysReduce(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  useLayoutEffect(() => {
    document.documentElement.dataset.motion = motionMode(motionSetting, sysReduce)
  }, [motionSetting, sysReduce])

  useLayoutEffect(() => {
    applyTheme(theme)
    // The next launch paints this colour first (M5): no flash of another theme's bg.
    const keep = rememberBg(useStore.getState().settings.windowBg, theme.id, theme.c.bg)
    if (keep) {
      useStore.setState((s) => ({ settings: { ...s.settings, windowBg: keep } }))
      void window.tail.setSettings({ windowBg: keep })
    }
    window.tail.setThemeMenu(
      [...THEMES.map((x) => ({ id: x.id, name: themeName(x.id) })), { id: FOLLOW_SYSTEM, name: t('settings.followMac') }],
      follow ? FOLLOW_SYSTEM : theme.id
    )
  }, [theme, follow, lang])

  // 「맥 설정 따라」: the Mac switching dark ↔ light switches 밤 ↔ 낮 right away.
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => useStore.getState().setSystemDark(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  useEffect(() => {
    void init()
    const s = useStore.getState
    const offCmd = window.tail.onCommand((rec) => s().pushCommand(rec))
    // .git changed (our own write finished, or a terminal / another app): read again.
    const offChanged = window.tail.onChanged((root, why) => void s().reload(root, false, why))
    const offState = window.tail.onRepoState((root, st) => s().setRepoState(root, st))
    const offLook = followFiles(() => s().look())
    const offMenu = window.tail.onMenu((a) => {
      const cur = () => s().tabs.find((t) => t.root === s().active)
      if (a.type === 'git') {
        const t = cur()
        if (t) runTool(t, a.op)
      } else if (a.type === 'focus') void s().refreshStatus()
      else if (a.type === 'open') void s().pickAndOpen()
      else if (a.type === 'open-path') void s().open(a.path)
      else if (a.type === 'close-tab') s().close()
      else if (a.type === 'reload') void s().refresh()
      else if (a.type === 'theme') s().setTheme(a.id)
      else if (a.type === 'tab') s().activateIndex(a.index)
      else if (a.type === 'new-tab') s().newTab()
      else if (a.type === 'reopen-tab') void s().reopenTab()
      else if (a.type === 'tab-step') s().stepTab(a.dir)
      else if (a.type === 'zoom') s().zoom(a.dir)
      else if (a.type === 'history') s().toggleHistory()
      else if (a.type === 'settings') s().toggleSettings(true)
      else if (a.type === 'notes') useNotes.getState().toggle(true)
      else if (a.type === 'lang') s().setLang(a.lang)
      else if (a.type === 'find') useFind.getState().toggle()
      else if (a.type === 'terminal') {
        const t = cur()
        if (t) void window.tail.openTerminal(t.root)
      } else if (a.type === 'settings-sync') void window.tail.getSettings().then((st) => useStore.setState((x) => ({ settings: { ...x.settings, autoFetchMinutes: st.autoFetchMinutes } })))
      else if (a.type === 'pr') {
        const t = cur()
        if (t) openCurrent(t.root)
      }
      else if (a.type === 'undo') {
        // ⌘Z in a text field undoes typing; elsewhere it is the app's Undo.
        const el = document.activeElement as HTMLElement | null
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) document.execCommand('undo')
        else {
          const t = cur()
          // While stopped on conflicts, Undo is 「그만두기」 (M4a).
          if (t && !askAbort(t.root)) s().askUndo(t.root)
        }
      }
    })
    // Esc: close the diff (a band, if any, closes first — it listens too and wins by being open).
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const t = s().tabs.find((x) => x.root === s().active)
      if (!t) return
      if (s().historyOpen) s().toggleHistory(false)
      else if (!t.band && useConflict.getState().merge[t.root]) useConflict.getState().closeMerge(t.root)
      else if (!t.band && t.file) s().openFile(t.root, undefined)
      else if (!t.band && t.diff) s().closeDiff(t.root)
      else if (!t.band && t.compare) void s().compareWith(t.root, undefined)
    }
    window.addEventListener('keydown', esc)
    return () => {
      offCmd()
      offChanged()
      offState()
      offMenu()
      offLook()
      window.removeEventListener('keydown', esc)
    }
  }, [init])

  // Right click (12-16): the menu key, text fields, and the empty places of an open repository.
  useEffect(
    () =>
      installMenus((el) => {
        const t = useStore.getState().tabs.find((x) => x.root === useStore.getState().active)
        if (t && el.closest('.body')) blankMenu(t)
      }),
    []
  )

  // Drop a folder anywhere in the window.
  useEffect(() => {
    let depth = 0
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      depth++
      setDragging(true)
    }
    const leave = () => {
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      depth = 0
      setDragging(false)
      const files = Array.from(e.dataTransfer?.files ?? [])
      for (const f of files) {
        const p = window.tail.pathForFile(f)
        if (p) void useStore.getState().open(p)
      }
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  if (!ready) return <div className="app" />

  // key: every word on screen is read while drawing, so another language draws the page again.
  return (
    <div className="app" key={lang}>
      <TitleBar />
      {tab ? (
        <>
          <Toolbar tab={tab} />
          <OpenBand />
          <div
            className={dragging ? 'body dropping' : 'body'}
            data-ease={railSettled !== null && railSettled !== rail ? '' : undefined}
            style={{ gridTemplateColumns: `${left}px auto minmax(0,1fr) auto ${layout.detail}px` }}
          >
            <Sidebar tab={tab} laneCount={theme.L.length} />
            <Splitter
              label={t('pane.sidebar')}
              value={left}
              min={0}
              max={SIDEBAR.max}
              sign={1}
              onStart={() => (leftWas.current = layout.sidebar)}
              onChange={(v) => setLayout(dragSidebar(v, leftWas.current))}
              onFold={() => setLayout({ rail: !layout.rail })}
            />
            {merging ? (
              <div className="center mergewrap">
                <MergeView tab={tab} />
              </div>
            ) : rebasing ? (
              <div className="center mergewrap">
                <RebaseView tab={tab} />
              </div>
            ) : prView ? (
              <div className="center mergewrap">
                <PrView tab={tab} />
              </div>
            ) : tab.error && !tab.list.length ? (
              <div className="center fail">
                <p className="badmsg">{tab.error}</p>
              </div>
            ) : tab.file ? (
              <div className="center dwide">
                <Band tab={tab} />
                <FilePast key={tab.file.path + (tab.file.rev ?? '')} tab={tab} file={tab.file} />
              </div>
            ) : wide.value && !wide.leaving ? (
              <div className="center dwide">
                <Band tab={tab} />
                <DiffView tab={tab} diff={wide.value} wide />
              </div>
            ) : (
              <CommitList tab={tab} theme={theme}>
                {wide.value && (
                  <div className="dleave" inert>
                    <DiffView tab={tab} diff={wide.value} wide />
                  </div>
                )}
              </CommitList>
            )}
            {!cover && <Splitter label={t('pane.detail')} value={layout.detail} {...DETAIL} sign={-1} onChange={(v) => setLayout({ detail: v })} />}
            {!cover && <Detail tab={tab} laneCount={theme.L.length} />}
          </div>
        </>
      ) : (
        <div className="body solo">
          <Empty dragging={dragging} />
        </div>
      )}
      {tab && historyOpen && <HistoryPanel tab={tab} />}
      {tab && <Dust tab={tab} />}
      {tab && <PopList key={`pop:${tab.root}`} tab={tab} />}
      <Replay />
      <Tip />
      <CommandLine tab={tab} />
      <StatusBar tab={tab} />
      {settingsOpen && <SettingsSheet />}
      {tab && prOpen && <PrSheet tab={tab} />}
      {tab && publishOpen && <PublishSheet tab={tab} />}
      {findOpen && <FindBox tab={tab} />}
      <DropMenu />
      {welcome && <Welcome />}
      {cloneOpen && <CloneSheet />}
      {keysOpen && <ShortcutSheet />}
      {notesOpen && <PatchNotes />}
    </div>
  )
}
