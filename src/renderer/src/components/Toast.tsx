import { useEffect } from 'react'
import { plain, t } from '@shared/i18n'
import { motionInfo } from '@shared/motion'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'
import { BandArt } from './BandArt'
import { Motion } from './Motion'

/** How long the success toast stays (structure, not skin). */
const TOAST_MS = 4500
/** The cue of a local write: its motion (~1 s) and a moment to read the word. */
const CUE_MS = 1800

/** Bottom-right of the list after a remote write succeeds (성공 장면 — BandArt; M4c: push · fetch · pull move). */
export function Toast({ tab }: { tab: Tab }) {
  const dismiss = useStore((s) => s.dismissToast)
  const x = tab.toast
  useEffect(() => {
    if (!x) return
    const h = setTimeout(() => dismiss(tab.root), TOAST_MS)
    return () => clearTimeout(h)
  }, [x, tab.root, dismiss])
  if (!x) return <FxCue tab={tab} />
  const fx = x.fx === 'push' || x.fx === 'pull' ? x.fx : x.fx === 'fetch' ? 'fetched' : null
  return (
    <div className="toast" role="status" aria-live="polite">
      {fx ? <BandArt scene={fx} play={x.at} /> : <BandArt scene="success" />}
      <div>
        <b>{x.title}</b>
        <span>{x.sub}</span>
      </div>
      <button className="ib" aria-label={t('common.close')} onClick={() => dismiss(tab.root)}>
        <Icon name="x" small />
      </button>
    </div>
  )
}

/**
 * 별자리 움직임 of a local write (commit · branch · merge · rebase · cherry-pick · revert · reset ·
 * stash · pop · delete · Undo · 충돌 해결): one motion, one word, gone. Not drawn when motion is off —
 * the graph and the command line already say what happened.
 */
function FxCue({ tab }: { tab: Tab }) {
  const clear = useStore((s) => s.clearFx)
  const fx = tab.fx
  useEffect(() => {
    if (!fx) return
    const h = setTimeout(() => clear(tab.root), CUE_MS)
    return () => clearTimeout(h)
  }, [fx, tab.root, clear])
  if (!fx || document.documentElement.dataset.motion !== 'on') return null
  return (
    <div className="fxcue" role="status" aria-live="polite" data-fx={fx.kind}>
      <Motion key={fx.at} kind={fx.kind} size="xs" />
      <span className="t">{plain(motionInfo(fx.kind).git)}</span>
    </div>
  )
}
