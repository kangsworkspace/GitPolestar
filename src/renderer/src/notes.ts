import { create } from 'zustand'
import type { Lang } from '@shared/i18n'
import { notesAtStart, parseNotes, visibleNotes, type Note } from '@shared/notes'
import en from '../../../CHANGELOG.en.md?raw'
import ko from '../../../CHANGELOG.md?raw'
import { useStore } from './store'

/** 패치노트: opened from the version in the status bar and the app menu, and once by itself after an update. */
export const useNotes = create<{ open: boolean; toggle(open: boolean): void }>((set) => ({
  open: false,
  toggle: (open) => set({ open })
}))

const ALL: Record<Lang, Note[]> = { ko: parseNotes(ko), en: parseNotes(en) }

export const notesFor = (lang: Lang, version: string): Note[] => visibleNotes(ALL[lang], version)

/** Once the settings are read. Remembered before it is shown: whatever happens next, it does not come twice. */
export async function startNotes(): Promise<void> {
  const version = await window.tail.appVersion()
  const { show, save } = notesAtStart(useStore.getState().settings, version, ALL.ko)
  if (!save) return
  useStore.setState((s) => ({ settings: { ...s.settings, notesSeen: save } }))
  void window.tail.setSettings({ notesSeen: save })
  if (show) useNotes.getState().toggle(true)
}
