'use client'

import * as Dialog from '@radix-ui/react-dialog'
import { useState } from 'react'
import { ArrowUpRight, MessageSquare, X } from 'lucide-react'
import { openDialog, useUIStore, type WorkspaceDialog } from '@/lib/stores/ui-store'
import { useDroneStore } from '@/lib/stores/drone-store'
import { missions, missionTitle } from '@/lib/missions'
import type { ProjectResponse } from '@/lib/api'
import { API_BASE_URL } from '@/lib/config'
import { cn } from '@/lib/utils'
import { Toggle } from '@/components/ui/toggle'
import { ModelSettings } from './ModelSettings'

const titles = { search: 'Search missions', templates: 'Mission templates', settings: 'Settings', models: 'Models and API keys', shortcuts: 'Help and shortcuts' }

interface Props {
  dialog: WorkspaceDialog
  projects: ProjectResponse[]
  select: (id: string | null, draft?: string) => void
  more: boolean
  loading: boolean
  offline: boolean
  fetchMore: () => void
}

export function WorkspaceDialogs({ dialog, projects, select, more, loading, offline, fetchMore }: Props) {
  const [query, setQuery] = useState('')
  const { arabicExamples, enterToSend, setPreference } = useUIStore()
  const busy = useDroneStore((s) => s.isLoading)
  const matches = projects.filter((p) => [p.name, p.prompt, missionTitle(p.prompt)].some((field) =>
    field.toLowerCase().includes(query.trim().toLowerCase())))
  return (
    <Dialog.Root open onOpenChange={(value) => { if (!value) openDialog(null) }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content aria-describedby={undefined} className={cn('fixed left-1/2 top-1/2 z-50 max-h-[88dvh] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-2xl border border-white/[.1] bg-popover p-5 text-sm shadow-2xl',
          dialog === 'models' ? 'w-[min(94vw,660px)]' : 'w-[min(92vw,540px)]')}>
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title className="text-lg font-semibold">{titles[dialog]}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="tool"><X /></Dialog.Close>
          </div>
          {dialog === 'search' && <>
            <input type="search" dir="auto" aria-label="Find mission" value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && matches[0] && !e.nativeEvent.isComposing) select(matches[0].id) }}
              placeholder="Search by name or prompt…" className="mb-3 w-full rounded-lg border bg-background px-4 py-3" />
            {matches.map((p) => (
              <button key={p.id} disabled={busy} className="nav-row" onClick={() => select(p.id)}>
                <MessageSquare /><span className="truncate" dir="auto">{missionTitle(p.prompt) || p.name}</span>
                <span className="ml-auto text-xs text-muted-foreground">{p.status}</span>
              </button>
            ))}
            {!matches.length && !offline && <p className="py-2 text-muted-foreground">{loading ? 'Loading…' : 'No matching missions'}</p>}
            {(more || offline) && <button className="mt-3 text-link hover:underline" disabled={loading} onClick={fetchMore}>
              {offline ? 'History offline. Try again' : 'Load older missions'}
            </button>}
          </>}
          {dialog === 'templates' && missions.map((m) => (
            <button key={m.name} disabled={busy} onClick={() => select(null, arabicExamples ? m.arabic : m.text)}
              className="flex w-full items-center gap-3 rounded-lg p-3 text-start hover:bg-white/5">
              <span className="flex-1" dir="auto">{arabicExamples ? m.ar : m.name}
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">{arabicExamples ? m.arabic : m.text}</span>
              </span><ArrowUpRight size={16} />
            </button>
          ))}
          {dialog === 'models' && <ModelSettings />}
          {dialog === 'settings' && <div className="space-y-4">
            <Toggle label="Arabic mission templates and dictation" checked={arabicExamples} onChange={(value) => setPreference('arabicExamples', value)} />
            <Toggle label="Send with Enter" checked={enterToSend} onChange={(value) => setPreference('enterToSend', value)} />
            <button type="button" onClick={() => openDialog('models')} className="focus-ring flex w-full items-center justify-between rounded border-t border-white/[.08] pt-4 text-start hover:text-white">
              Models and API keys<ArrowUpRight size={15} className="text-white/45" />
            </button>
            <p className="flex justify-between gap-4 border-t border-white/[.08] pt-4 text-xs text-muted-foreground">API server<code className="truncate">{API_BASE_URL}</code></p>
          </div>}
          {dialog === 'shortcuts' && <>
            <p className="mb-5 leading-6 text-muted-foreground">Describe a multirotor, its payload and flight path in English or Arabic. Review the design and mission code before a PX4 simulation. Results apply to simulation only.</p>
            {[
              ['New mission', 'Ctrl I'], ['Search missions', 'Ctrl K'], ['Toggle sidebar', 'Ctrl B'],
              ['Mission log', 'Ctrl `'], ['Send mission', enterToSend ? 'Enter' : 'Ctrl Enter'], ['New line', 'Shift Enter'],
            ].map(([action, key]) => <div key={key} className="shortcut flex items-center border-t border-white/[.07] py-2">{action}<kbd>{key}</kbd></div>)}
          </>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
