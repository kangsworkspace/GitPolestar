import { conflictTitle, seqOp } from '@shared/conflict'
import { t } from '@shared/i18n'
import { preview } from '../actions'
import { abortAction, conflictFiles, continueAction, firstOpenFile, runContinue, runSkip, skipAction, useConflict } from '../conflict'
import { useStore, type Tab } from '../store'
import { BandArt } from './BandArt'

/**
 * 「충돌 났다」 band (M4a): what stopped, how many files are left,
 * and 이어서 · 건너뛰기 · 그만두기 — each with its git command on the line below.
 */
export function ConflictBand({ tab }: { tab: Tab }) {
  const r = useConflict((s) => s.repos[tab.root])
  const openMerge = useConflict((s) => s.openMerge)
  const run = useStore((s) => s.run)
  const setPreview = useStore((s) => s.setPreview)
  const c = r?.c
  if (!c) return null
  const files = conflictFiles(tab, r)
  const left = files.filter((f) => !f.resolved).length
  const done = left === 0
  const cont = continueAction(c, r.message)
  const skip = skipAction(c)
  const abort = abortAction(c)
  const op = seqOp(c.op)
  const hover = (a: Parameters<typeof preview>[0], label: string) => ({
    onMouseEnter: () => setPreview(preview(a), label),
    onMouseLeave: () => setPreview(null)
  })
  const sub = done ? t('conflict.band.files', { n: files.length }) : t('conflict.band.filesLeft', { n: files.length, left })
  const step = c.step && (
    <span className="cf-steps" aria-label={t('conflict.band.step', { n: c.step.n, m: c.step.m })}>
      {Array.from({ length: Math.min(c.step.m, 24) }, (_, i) => (
        <i key={i} className={i < c.step!.n - 1 ? 'ok' : i === c.step!.n - 1 ? 'now' : ''} />
      ))}
      <em>
        {t('conflict.band.step', { n: c.step.n, m: c.step.m })}
        {c.step.subject ? ` 「${c.step.subject}」` : ''}
      </em>
    </span>
  )
  const first = firstOpenFile(tab.root)
  return (
    <div className={done ? 'strip ok anim cfband' : 'strip err anim cfband'} role="status" aria-live="polite">
      <div className="sl">
        <BandArt scene={done ? 'resolve' : 'conflict'} play={c.key} />
        <span className="tx">
          <b>{done ? `${conflictTitle(c)} · ${t('conflict.band.allResolved')}` : conflictTitle(c)}</b>
          <span className="sub">{sub}</span>
          {step}
        </span>
        <span className="sp" />
        <span className="bx">
          {!done && first && (
            <button className="btn sm pri" onClick={() => void openMerge(tab.root, first)}>
              {t('conflict.band.resolve')}
            </button>
          )}
          {cont && done && (
            <button className="btn sm pri" onClick={() => runContinue(tab.root)} {...hover(cont, t('conflict.continue'))}>
              {done && c.op === 'merge' ? t('conflict.band.continueMerge') : t('conflict.continue')}
            </button>
          )}
          {done && c.op === 'stash' && c.stashRef && (
            <button className="btn sm" onClick={() => void run(tab.root, { kind: 'stash-drop', ref: c.stashRef! })}>
              {t('conflict.band.dropStash', { ref: c.stashRef })}
            </button>
          )}
          {skip && (
            <button className="btn sm" onClick={() => runSkip(tab.root)} {...hover(skip, t('conflict.skip'))}>
              {c.op === 'rebase' ? t('conflict.band.skipCommit') : t('conflict.band.skip')}
            </button>
          )}
          {(op || c.op === 'stash' || !done) && (
            <button className="btn sm ghost" onClick={() => void run(tab.root, abort)} {...hover(abort, t('cmd.abort.label'))}>
              {t('conflict.band.abort')}
            </button>
          )}
        </span>
      </div>
    </div>
  )
}
