/// <reference path="../../preload/index.d.ts" />
// Right-click menus: the frame every menu goes through (12-16).
//   Entry   one line: a label and what it does. A submenu is entries again.
//   popup   shows them natively and runs the chosen one.
//   openMenuByKey · installMenus   Menu key · Shift+F10, text fields, and the empty places.
// What asks before it runs is not decided here: `run` of the store does, for every dangerous write.
import { t } from '@shared/i18n'
import type { MenuItem } from '@shared/types'

export type Entry = Omit<MenuItem, 'id' | 'submenu'> & { id?: string; submenu?: Entry[]; run?: () => void }

export const SEP: Entry = { label: '', separator: true }

/** No line at the ends, never two in a row: groups can be empty. */
export function tidy(entries: Entry[]): Entry[] {
  const out: Entry[] = []
  for (const e of entries) if (!e.separator || (out.length && !out[out.length - 1].separator)) out.push(e)
  while (out.length && out[out.length - 1].separator) out.pop()
  return out
}

/** Items for the main process, each id its place in the menu, and what to run for it. */
export function build(entries: Entry[], runs: Map<string, () => void>, at = 'm'): MenuItem[] {
  return tidy(entries).map(({ run, submenu, ...e }, i) => {
    const id = `${at}.${i}`
    if (run) runs.set(id, run)
    return { ...e, id, ...(submenu ? { submenu: build(submenu, runs, id) } : {}) }
  })
}

export async function popup(entries: Entry[]): Promise<void> {
  const runs = new Map<string, () => void>()
  const items = build(entries, runs)
  if (!items.length) return
  const id = await window.tail.popupMenu(items)
  if (id) runs.get(id)?.()
}

export const copy = (label: string, text: string): Entry => ({ label, run: () => void navigator.clipboard.writeText(text) })

/** What the menu key is about: the focused thing; in the commit list its selected row. */
function focused(): Element {
  const a = document.activeElement
  const el = a && a !== document.body ? a : (document.querySelector('.lscroll') ?? document.body)
  return (el.getAttribute('role') === 'listbox' && el.querySelector('[aria-selected="true"]')) || el
}

/** The same event a right click makes, so every menu opens with the key too — at the thing, not at the pointer. */
export function openMenuByKey(): void {
  const el = focused()
  const r = el.getBoundingClientRect()
  const x = Math.max(0, r.left + Math.min(r.width / 2, 24))
  const y = Math.min(r.bottom, window.innerHeight - 4)
  window.tail.menuAt(x, y)
  el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
}

const FIELD = 'textarea, input:not([type=checkbox]):not([type=radio]):not([type=range])'

/** A text field's own menu: macOS runs these. */
function editMenu(el: HTMLInputElement | HTMLTextAreaElement): void {
  const picked = el.selectionStart !== el.selectionEnd
  const still = el.readOnly || el.disabled
  void popup([
    { label: t('edit.cut'), role: 'cut', enabled: picked && !still },
    { label: t('common.copy'), role: 'copy', enabled: picked },
    { label: t('edit.paste'), role: 'paste', enabled: !still },
    SEP,
    { label: t('edit.selectAll'), role: 'selectAll', enabled: !!el.value }
  ])
}

/** Keys, and right clicks nothing else took. `blank` = the menu of an empty place. Returns the way out. */
export function installMenus(blank: (el: Element) => void): () => void {
  let byKey = 0
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return
    e.preventDefault()
    openMenuByKey()
    byKey = Date.now()
  }
  // Where the system makes its own event for the same key, the menu would open twice.
  const twice = (e: MouseEvent) => {
    if (!e.isTrusted || Date.now() - byKey > 300) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const rest = (e: MouseEvent) => {
    if (e.defaultPrevented || !(e.target instanceof Element)) return
    e.preventDefault()
    const field = e.target.closest<HTMLInputElement | HTMLTextAreaElement>(FIELD)
    if (field) return editMenu(field)
    const text = window.getSelection()?.toString() ?? ''
    if (text.trim()) return void popup([copy(t('common.copy'), text)])
    blank(e.target)
  }
  window.addEventListener('keydown', key)
  window.addEventListener('contextmenu', twice, true)
  document.addEventListener('contextmenu', rest)
  return () => {
    window.removeEventListener('keydown', key)
    window.removeEventListener('contextmenu', twice, true)
    document.removeEventListener('contextmenu', rest)
  }
}
