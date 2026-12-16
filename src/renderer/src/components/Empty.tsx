import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { useAccount } from '../account'
import { Icon, Scene } from './Icon'
import { INIT_ARGS } from '@shared/frame'
import { shortHome } from '@shared/home'
import { t } from '@shared/i18n'

/**
 * 새 탭 화면 = 저장소 관리 (창 틀 12-15): a small 별자리 ·
 * 열기 · 복제 · 새로 만들기 · 최근. No sentences, no links. A folder dropped anywhere opens too (App).
 */
export function Empty({ dragging }: { dragging: boolean }) {
  return (
    <div className={dragging ? 'nt over' : 'nt'}>
      <div className="ntin">
        <Scene scene="empty" size="md" />
        <OpenBand />
        <RepoActions />
        <RecentList />
      </div>
    </div>
  )
}

/** The three ways in — the same on the 새 탭 screen and the 시작 화면's 첫 저장소. */
export function RepoActions({ onOpened }: { onOpened?: () => void }) {
  const pick = useStore((s) => s.pickAndOpen)
  const toggleClone = useAccount((s) => s.toggleClone)
  const s = useStore.getState
  const opened = () => {
    if (s().active && !s().openError) onOpened?.()
  }
  const open = async () => {
    await pick()
    opened()
  }
  const fresh = async () => {
    const dir = await window.tail.pickFolder('new')
    if (!dir) return
    const r = await window.tail.initRepo(dir)
    if (!r.ok) {
      // Not empty: the same as opening it — a repository opens, anything else gets the band with 「git init」.
      if (r.code === 'not-empty') {
        await s().open(dir)
        return opened()
      }
      return s().setOpenError({ text: r.error, path: dir, code: 'git' })
    }
    await s().open(r.value)
    opened()
  }
  return (
    <div className="ntact" role="group" aria-label={t('common.repo')}>
      <button className="btn" onClick={() => void open()} title={t('open.openTip')}>
        <Icon name="folder" small />
        {t('common.open')}
      </button>
      <button className="btn" onClick={() => toggleClone(true)} title="git clone">
        <Icon name="cloud" small />
        {t('clone.do')}
      </button>
      <button className="btn" onClick={() => void fresh()} title={`git ${INIT_ARGS.join(' ')}`}>
        <Icon name="plus" small />
        {t('open.create')}
      </button>
    </div>
  )
}

/**
 * A folder that did not open, right where it was tried (창 틀 12-15 — it used to do nothing). The way on is on the
 * band, like GitKraken · GitHub Desktop (결정 2026-12-15):
 *   not a repository → its name · 「git init」 (one press: init, then a tab; nothing is committed) · 「다른 폴더」
 *   inside one       → repository/sub-folder · 「상위 저장소 열기」 · 「다른 폴더」 (no init: a repository in a repository)
 */
export function OpenBand({ onOpened }: { onOpened?: () => void }) {
  const err = useStore((s) => s.openError)
  const [busy, setBusy] = useState(false)
  const s = useStore.getState
  if (!err) return null
  const fresh = err.code === 'not-repo' && !!err.path
  const name = err.path?.split('/').filter(Boolean).pop() ?? ''
  const done = () => {
    if (s().active && !s().openError) onOpened?.()
  }
  const other = async () => {
    s().setOpenError(null)
    await s().pickAndOpen()
    done()
  }
  const init = async () => {
    setBusy(true)
    s().setPreview(null)
    try {
      if (await s().initAndOpen(err.path!)) onOpened?.()
    } finally {
      setBusy(false)
    }
  }
  const parent = async () => {
    await s().open(err.parent!)
    done()
  }
  const command = `git ${INIT_ARGS.join(' ')}`
  const show = (on: boolean) => () => s().setPreview(on ? command : null, on ? t('open.initHere') : undefined)
  return (
    <div className="obnd" role="alert" aria-label={shortHome(err.text)}>
      <Icon name={fresh || err.parent ? 'folder' : 'warn'} small />
      <span className={fresh || err.parent ? 'obt mono' : 'obt'} title={shortHome(err.path ?? err.text)}>
        {fresh ? name : shortHome(err.text)}
      </span>
      <span className="sp" />
      {fresh && (
        <button className="btn pri sm" title={command} disabled={busy} onMouseEnter={show(true)} onFocus={show(true)} onMouseLeave={show(false)} onBlur={show(false)} onClick={() => void init()}>
          git init
        </button>
      )}
      {err.parent && (
        <button className="btn pri sm" title={shortHome(err.parent)} onClick={() => void parent()}>
          {t('open.parent')}
        </button>
      )}
      <button className="btn sm" disabled={busy} onClick={() => void other()}>
        <Icon name="folder" small />
        {t('open.other')}
      </button>
      <button className="ib" aria-label={t('common.close')} title={t('common.close')} onClick={() => s().setOpenError(null)}>
        <Icon name="x" small />
      </button>
    </div>
  )
}

/** 최근: name · path. A path that is no longer a repository is dimmed (12-15). Right click: 목록에서 빼기 · Finder. */
function RecentList() {
  const recent = useStore((s) => s.settings.recent)
  const open = useStore((s) => s.open)
  const forget = useStore((s) => s.forgetRecent)
  const [ok, setOk] = useState<Record<string, boolean>>({})
  const key = recent.join('\n')
  useEffect(() => {
    let live = true
    void window.tail.checkRepos(recent).then((r) => live && setOk(Object.fromEntries(recent.map((p, i) => [p, r[i]]))))
    return () => {
      live = false
    }
  }, [key])
  if (!recent.length) return null
  const menu = async (p: string) => {
    const id = await window.tail.popupMenu([
      { id: 'forget', label: t('open.forget') },
      { id: 'finder', label: t('common.finder') }
    ])
    if (id === 'forget') forget(p)
    else if (id === 'finder') window.tail.reveal(p)
  }
  return (
    <div className="recent">
      <h3 className="dsec">{t('open.recent')}</h3>
      <ul className="rl">
        {recent.slice(0, 10).map((p) => (
          <li key={p}>
            <button
              className={ok[p] === false ? 'gone' : undefined}
              onClick={() => void open(p)}
              onContextMenu={(e) => {
                e.preventDefault()
                void menu(p)
              }}
              title={shortHome(p)}
            >
              <Icon name="folder" small />
              <b>{p.split('/').filter(Boolean).pop()}</b>
              <span className="p">{shortHome(p)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
