import type { ReactNode } from 'react'
import { splitTerm, t, type Key, type Vars } from '@shared/i18n'

/** 「내려받기 (Pull)」 with the git word small and faint: beside it, or under it in the toolbar (결정 12-16). */
export function term(text: string, under = false): ReactNode {
  const parts = splitTerm(text)
  if (parts.length < 2) return text
  return (
    <span className={under ? 'tm under' : 'tm'}>
      {parts.map((p, i) => (p.en ? <small key={i} className="en">{under ? p.text : ` (${p.text})`}</small> : <span key={i}>{p.text}</span>))}
    </span>
  )
}

/** t() for a label that is drawn in the window (attributes and native menus keep t()). */
export const tx = (key: Key, vars?: Vars): ReactNode => term(t(key, vars))
