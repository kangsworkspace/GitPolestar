import { APP_NAME } from '@shared/brand'
import { t } from '@shared/i18n'
import { progressText, type UpdateState } from '@shared/update'
import { useStore } from '../store'
import { useUpdate } from '../update'
import { Icon } from './Icon'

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

/** 「새 버전 0.1.8 · 업데이트」: nothing of it is downloaded until this is pressed. */
function UpdateGet({ u }: { u: Extract<UpdateState, { phase: 'available' }> }) {
  return (
    <button className="btn sm pri upd" onClick={() => window.tail.downloadUpdate()}>
      {t('update.get', { version: u.version })}
    </button>
  )
}

/** The download: a bar, how far, and × to stop it. */
function UpdateBar({ u }: { u: Extract<UpdateState, { phase: 'downloading' }> }) {
  const label = t('update.downloading', { version: u.version })
  return (
    <span className="updp" title={label}>
      <span className="updbar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(u.percent)}>
        <i style={{ width: `${u.percent}%` }} />
      </span>
      <span className="updn">{progressText(u)}</span>
      <button className="ib" aria-label={t('update.cancel')} title={t('update.cancel')} onClick={() => window.tail.cancelUpdate()}>
        <Icon name="x" small />
      </button>
    </span>
  )
}

/** 창 맨 위: nothing → 「새 버전 · 업데이트」 → the bar → 「재시작해서 업데이트」. A failure shows nothing here. */
export function UpdateChip() {
  const u = useUpdate((s) => s.state)
  if (u.phase === 'available') return <UpdateGet u={u} />
  if (u.phase === 'downloading') return <UpdateBar u={u} />
  return <UpdateRestart />
}

/** 설정 › 일반. A copy that cannot update itself shows nothing. */
export function UpdateSettings() {
  const u = useUpdate((s) => s.state)
  const auto = useStore((s) => s.settings.autoUpdate === true)
  if (u.phase === 'off') return null
  const save = (on: boolean) => {
    const patch = { autoUpdate: on }
    useStore.setState((x) => ({ settings: { ...x.settings, ...patch } }))
    void window.tail.setSettings(patch)
  }
  const failed = (u.phase === 'idle' || u.phase === 'available') && u.last === 'failed'
  const note = u.phase === 'available' ? (failed ? t('update.getFailed') : null) : u.phase === 'idle' && u.last ? t(`update.${u.last}`) : null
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
        ) : u.phase === 'available' ? (
          <UpdateGet u={u} />
        ) : u.phase === 'downloading' ? (
          <UpdateBar u={u} />
        ) : (
          <button className="btn sm" disabled={u.phase === 'checking'} onClick={() => window.tail.checkUpdate()}>
            {t(u.phase === 'checking' ? 'update.checking' : 'update.check')}
          </button>
        )}
        {note && (
          <span className={failed ? 'rsnote er' : 'rsnote'} role="status">
            {note}
          </span>
        )}
      </span>
    </div>
  )
}
