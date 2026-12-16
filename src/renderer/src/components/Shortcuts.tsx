import { useEffect, useState } from 'react'
import { create } from 'zustand'
import type { ShortcutRow } from '@shared/frame'
import { t } from '@shared/i18n'
import { Icon } from './Icon'

/** 단축키 시트 (창 틀 12-15): opened from the status bar. The menu bar is the source — rows are read from it. */
export const useShortcuts = create<{ open: boolean; toggle(open?: boolean): void }>((set) => ({
  open: false,
  toggle: (open) => set((s) => ({ open: open ?? !s.open }))
}))

export function ShortcutSheet() {
  const close = () => useShortcuts.getState().toggle(false)
  const [rows, setRows] = useState<ShortcutRow[] | null>(null)
  useEffect(() => {
    void window.tail.shortcuts().then(setRows)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [])
  const menus = [...new Set((rows ?? []).map((r) => r.menu))]
  return (
    <div className="setbg" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className="sets kbs" role="dialog" aria-modal="true" aria-label={t('shortcuts.title')}>
        <div className="setmain">
          <header className="seth">
            <Icon name="keyboard" small />
            <b>{t('shortcuts.title')}</b>
            <span className="sp" />
            <button className="ib" aria-label={t('shortcuts.close')} title={t('common.closeEsc')} onClick={close}>
              <Icon name="x" small />
            </button>
          </header>
          <div className="setbody kbsb">
            {menus.map((m) => (
              <div key={m} className="kbg">
                <h3 className="dsec">{m}</h3>
                <dl>
                  {(rows ?? [])
                    .filter((r) => r.menu === m)
                    .map((r) => (
                      <div key={r.label} className="kbr">
                        <dt>{r.label}</dt>
                        <dd>
                          <kbd>{r.keys}</kbd>
                        </dd>
                      </div>
                    ))}
                </dl>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
