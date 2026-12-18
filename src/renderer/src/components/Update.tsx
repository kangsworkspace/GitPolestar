import { APP_NAME } from '@shared/brand'
import { t } from '@shared/i18n'
import { useStore } from '../store'
import { useUpdate } from '../update'

/** 「재시작해서 업데이트」: there only when a new version is downloaded (창 맨 위 · 설정). Off while git writes. */
export function UpdateRestart() {
  const u = useUpdate((s) => s.state)
  const busy = useStore((s) => s.tabs.some((x) => x.repo?.running))
  if (u.phase !== 'ready') return null
  return (
    <button className="btn sm pri upd" disabled={busy} title={`${APP_NAME} ${u.version}`} onClick={() => window.tail.restartUpdate()}>
      {t('update.restart')}
    </button>
  )
}

/** 설정 › 일반. A copy that cannot update itself shows nothing. */
export function UpdateSettings() {
  const u = useUpdate((s) => s.state)
  const auto = useStore((s) => s.settings.autoUpdate !== false)
  if (u.phase === 'off') return null
  const save = (on: boolean) => {
    const patch = { autoUpdate: on ? undefined : false }
    useStore.setState((x) => ({ settings: { ...x.settings, ...patch } }))
    void window.tail.setSettings(patch)
  }
  const busy = u.phase === 'checking' || u.phase === 'downloading'
  const note = u.phase === 'downloading' ? t('update.downloading', { version: u.version }) : u.phase === 'idle' && u.last ? t(`update.${u.last}`) : null
  return (
    <div className="rsblk">
      <label className="rsck">
        <input type="checkbox" checked={auto} onChange={(e) => save(e.target.checked)} />
        <span>
          <b>{t('update.auto')}</b>
        </span>
      </label>
      <span className="rsupd">
        {u.phase === 'ready' ? (
          <UpdateRestart />
        ) : (
          <button className="btn sm" disabled={busy} onClick={() => window.tail.checkUpdate()}>
            {t(u.phase === 'checking' ? 'update.checking' : 'update.check')}
          </button>
        )}
        {note && (
          <span className={u.phase === 'idle' && u.last === 'failed' ? 'rsnote er' : 'rsnote'} role="status">
            {note}
          </span>
        )}
      </span>
    </div>
  )
}
