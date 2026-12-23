'use client'

import { create } from 'zustand'
import { readSessionValue, writeSessionValue } from '@/lib/session-storage'

export type WorkspaceDialog = 'search' | 'templates' | 'settings' | 'models' | 'shortcuts'

/** Tabs that are open before a run adds its own. */
export const DEFAULT_TABS = ['/dashboard', '/dashboard/design', '/dashboard/viewer']

const FLAGS = {
  arabicExamples: false,
  enterToSend: true,
  sidebarOpen: false,
}
type Flag = keyof typeof FLAGS

interface UIStore extends Record<Flag, boolean> {
  /** Wide screens show the conversation and the panel side by side; narrow ones show one. */
  panelOpen: boolean
  chatOpen: boolean
  /** Which of the two a narrow screen shows. */
  narrowView: 'chat' | 'panel'
  logOpen: boolean
  dialog: WorkspaceDialog | null
  draft: string
  tabs: string[]
  openTab: (href: string) => void
  closeTab: (href: string) => void
  loadPreferences: () => void
  setPreference: (name: Flag, enabled: boolean) => void
}

function savedTabs(): string[] {
  try {
    const tabs: unknown = JSON.parse(readSessionValue('dp_tabs') ?? 'null')
    if (Array.isArray(tabs) && tabs.length && tabs.every((t) => typeof t === 'string')) return tabs
  } catch { /* unreadable: start from the defaults */ }
  return DEFAULT_TABS
}

export const useUIStore = create<UIStore>((set, get) => {
  const setTabs = (tabs: string[]) => {
    writeSessionValue('dp_tabs', JSON.stringify(tabs))
    set({ tabs })
  }
  return {
    ...FLAGS,
    panelOpen: true,
    chatOpen: true,
    narrowView: 'chat',
    logOpen: false,
    dialog: null,
    draft: '',
    tabs: DEFAULT_TABS,
    openTab: (href) => { if (!get().tabs.includes(href)) setTabs([...get().tabs, href]) },
    closeTab: (href) => setTabs(get().tabs.filter((tab) => tab !== href)),
    loadPreferences: () => set({
      tabs: savedTabs(),
      ...Object.fromEntries((Object.keys(FLAGS) as Flag[]).map((name) => {
        const saved = readSessionValue('dp_' + name)
        return [name, saved === null ? FLAGS[name] : saved === '1']
      })),
    }),
    setPreference: (name, enabled) => {
      writeSessionValue('dp_' + name, enabled ? '1' : '0')
      set({ [name]: enabled })
    },
  }
})

export function openDialog(dialog: WorkspaceDialog | null) {
  useUIStore.setState({ dialog })
}
