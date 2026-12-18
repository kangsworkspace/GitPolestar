// Right-click menus (native): the window sends items, the chosen id goes back.
import type { MenuItemConstructorOptions } from 'electron'
import type { MenuItem } from '../shared/types'

/** Items → an Electron template. Pure: test/menu-template.test.ts. */
export function menuTemplate(items: MenuItem[], pick: (id: string) => void): MenuItemConstructorOptions[] {
  return items.map((it) => {
    if (it.separator) return { type: 'separator' }
    if (it.submenu) return { label: it.label, enabled: it.enabled !== false && it.submenu.length > 0, submenu: menuTemplate(it.submenu, pick) }
    if (it.role) return { role: it.role, label: it.label, enabled: it.enabled !== false }
    return {
      label: it.label,
      enabled: it.enabled !== false,
      ...(it.checked === undefined ? {} : { type: 'checkbox' as const, checked: it.checked }),
      accelerator: it.accel,
      registerAccelerator: false,
      click: () => pick(it.id)
    }
  })
}
