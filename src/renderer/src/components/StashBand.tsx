import { useEffect, useRef, useState, type ReactNode } from 'react'
import { branchNameProblem, type WriteAction } from '@shared/commands'
import { t } from '@shared/i18n'
import { renamed, stashParts, stashTitle } from '@shared/stash'
import { preview } from '../actions'
import { defaultName, pushStash } from '../stash'
import { useStore, type Band, type Tab } from '../store'
import { BandArt } from './BandArt'
import { Icon } from './Icon'
import { tx } from './Term'

type StashBandT = Extract<Band, { k: 'stash' | 'stash-rename' | 'stash-branch' | 'stash-left' }>

/** Everything a stash asks in the band: a message · a new message · a branch name · 「still in the list」. */
export function StashBand({ tab, band }: { tab: Tab; band: StashBandT }) {
  const run = useStore((s) => s.run)
  const close = () => useStore.getState().setBand(tab.root, undefined)
  if (band.k === 'stash-left') return <Left tab={tab} band={band} />
  if (band.k === 'stash') return <PushForm key="push" tab={tab} value={band.value} close={close} />
  const s = band.stash
  if (band.k === 'stash-rename') {
    const list = tab.refs?.stashes ?? []
    const above = list.slice(0, list.findIndex((x) => x.hash === s.hash)).map((x) => ({ hash: x.hash, message: x.raw }))
    const make = (v: string): WriteAction | null => (v && v !== s.message ? { kind: 'stash-rename', hash: s.hash, message: renamed(s, v), above } : null)
    return <Form key={s.hash} label={t('band.input.stash')} start={stashTitle(s)} go={t('common.save')} make={make} run={(a) => void run(tab.root, a)} close={close} />
  }
  const problem = (v: string) => (v ? (branchNameProblem(v) ?? (tab.refs?.refs.some((r) => r.kind === 'local' && r.name === v) ? t('band.input.exists') : null)) : null)
  return (
    <Form
      key={`b${s.hash}`}
      icon="branch"
      label={`${t('band.input.branch')} · ${stashTitle(s)}`}
      hint={t('band.input.example')}
      go={t('band.input.createGo')}
      problem={problem}
      make={(v) => (v && !problem(v) ? { kind: 'stash-branch', name: v, ref: s.ref, hash: s.hash } : null)}
      fallback={['stash', 'branch', `<${t('common.name')}>`, s.ref]}
      run={(a) => void run(tab.root, a)}
      close={close}
    />
  )
}

function PushForm({ tab, value, close }: { tab: Tab; value: string; close: () => void }) {
  const [all, setAll] = useState(true)
  const n = stashParts(tab.status).untracked
  const only = stashParts(tab.status).files === n
  return (
    <Form
      label={t('band.input.stash')}
      start={value}
      hint={defaultName(tab)}
      go={tx('stash.do')}
      make={(message) => ({ kind: 'stash-push', message, ...(all ? {} : { tracked: true }) })}
      run={(a) => void pushStash(tab, a)}
      close={close}
    >
      {n > 0 && (
        <label className="chk">
          <input type="checkbox" checked={all} disabled={only} onChange={(e) => setAll(e.target.checked)} />
          {t('stash.untracked', { n })}
        </label>
      )}
    </Form>
  )
}

function Form(p: {
  icon?: 'stash' | 'branch'
  label: string
  start?: string
  hint?: string
  go: ReactNode
  make: (value: string) => WriteAction | null
  problem?: (value: string) => string | null
  fallback?: string[]
  run: (a: WriteAction) => void
  close: () => void
  children?: ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [v, setV] = useState(p.start ?? '')
  useEffect(() => ref.current?.select(), [])
  const action = p.make(v.trim())
  const problem = p.problem?.(v.trim())
  return (
    <form
      className="strip neu anim"
      onSubmit={(e) => {
        e.preventDefault()
        if (action) p.run(action)
      }}
    >
      <Icon name={p.icon ?? 'stash'} />
      <label className="inl">
        <span>{p.label}</span>
        <input ref={ref} className="in" autoFocus value={v} spellCheck={false} placeholder={p.hint} aria-invalid={!!problem} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && p.close()} />
      </label>
      {problem && <span className="er">{problem}</span>}
      {p.children}
      <span className="sp" />
      <span className="bx">
        <button className="btn sm pri" type="submit" disabled={!action}>
          {p.go}
        </button>
        <button className="btn sm ghost" type="button" onClick={p.close}>
          {t('common.cancel')}
        </button>
      </span>
      <span className="cmdp">{preview(action, p.fallback)}</span>
    </form>
  )
}

/** A pop that stopped on conflicts: git kept the stash. They are resolved, so it can go now. */
function Left({ tab, band }: { tab: Tab; band: Extract<StashBandT, { k: 'stash-left' }> }) {
  const drop: WriteAction = { kind: 'stash-drop', ref: band.ref, hash: band.hash }
  return (
    <div className="strip ok anim" role="alertdialog" aria-label={t('stash.left.title', { ref: band.ref })}>
      <div className="sl">
        <BandArt scene="resolve" />
        <span className="tx">
          <b>{t('stash.left.title', { ref: band.ref })}</b>
        </span>
        <span className="sp" />
        <span className="bx">
          <button className="btn sm pri" autoFocus onClick={() => void useStore.getState().run(tab.root, drop, { confirmed: true })}>
            {t('stash.left.drop')}
          </button>
          <button className="btn sm ghost" onClick={() => useStore.getState().setBand(tab.root, undefined)}>
            {t('stash.left.keep')}
          </button>
        </span>
      </div>
      <span className="cmdp">{preview(drop)}</span>
    </div>
  )
}
