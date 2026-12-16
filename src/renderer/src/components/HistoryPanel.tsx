import { useEffect, useState } from 'react'
import { shownArg } from '@shared/commands'
import { formatCommand } from '@shared/gitParse'
import { t } from '@shared/i18n'
import type { CommandRecord } from '@shared/types'
import { useStore, type Tab } from '../store'
import { Icon } from './Icon'

const two = (n: number) => String(n).padStart(2, '0')
const clock = (ms: number) => {
  const d = new Date(ms)
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}
const dur = (ms: number) => (ms < 1000 ? `${ms}ms` : t('common.seconds', { n: (ms / 1000).toFixed(1) }))

/**
 * 「기록」 (plan 「명령 실행기 규칙」): every git command the app ran in this repository this session —
 * time, exit code, duration, the command. Kept by the main process (src/main/git/history.ts).
 */
export function HistoryPanel({ tab }: { tab: Tab }) {
  const toggle = useStore((s) => s.toggleHistory)
  // Re-read when a command of this repository comes or ends.
  const last = useStore((s) => s.commands.find((c) => c.repo === tab.root))
  const [writes, setWrites] = useState(false)
  const [list, setList] = useState<CommandRecord[]>([])
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    let live = true
    void window.tail.history(tab.root, writes).then((l) => live && setList(l))
    return () => {
      live = false
    }
  }, [tab.root, writes, last?.id, last?.code, last?.running])

  return (
    <section className="hist" aria-label={t('history.title')}>
      <div className="hh">
        <Icon name="clock" small />
        <b>{t('history.title')}</b>
        <span className="dim">
          {list.length}
        </span>
        <span className="sp" />
        <label className="chk">
          <input type="checkbox" checked={writes} onChange={(e) => setWrites(e.target.checked)} />
          {t('history.writesOnly')}
        </label>
        <button className="ib" aria-label={t('history.close')} title={t('history.closeTip')} onClick={() => toggle(false)}>
          <Icon name="x" small />
        </button>
      </div>
      <div className="hl" role="table" aria-label={t('history.list')}>
        {list.map((r) => {
          const ok = r.code === 0
          const state = r.blocked ? t('common.notRun') : r.running ? t('common.running') : r.code === null ? t('common.stopped') : String(r.code)
          return (
            <div key={r.id} className={['hr', r.write && 'w', open === r.id && 'open'].filter(Boolean).join(' ')} role="row">
              <button className="hrow" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                <span className="ht mono">{clock(r.startedAt)}</span>
                <span className={r.blocked || (!ok && !r.running) ? 'hc x' : r.running ? 'hc' : 'hc ok'}>
                  {r.running ? <i className="busy" /> : ok ? '✓' : '✕'} {state}
                </span>
                <span className="hm mono">{r.running ? '' : dur(r.ms)}</span>
                <span className="hk">{r.write ? t('history.write') : t('history.read')}</span>
                <span className="hx mono" title={formatCommand(r.args.map(shownArg), r.tool)}>
                  {formatCommand(r.args.map(shownArg), r.tool)}
                </span>
              </button>
              {open === r.id && (
                <pre className="errout">
                  {r.blocked ? t('history.rule', { why: r.blocked }) : r.stderr?.trim() || (r.running ? t('history.running') : t('history.noOutput'))}
                </pre>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
