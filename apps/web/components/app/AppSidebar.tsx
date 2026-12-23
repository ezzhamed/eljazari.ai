'use client'

import { CircleHelp, Cpu, LayoutGrid, MessageSquare, Search, Settings2, SquarePen, X } from 'lucide-react'
import type { ProjectResponse } from '@/lib/api'
import { missionTitle } from '@/lib/missions'
import { useDroneStore } from '@/lib/stores/drone-store'
import { openDialog } from '@/lib/stores/ui-store'
import { Logo } from '@/components/brand/Logo'

interface Props {
  projects: ProjectResponse[]
  newMission: () => void
  select: (id: string) => void
  close: () => void
  offline: boolean
  retry: () => void
}

/** Missions and settings; the panel's own pages are tabs. */
export function AppSidebar({ projects, newMission, select, close, offline, retry }: Props) {
  const id = useDroneStore((s) => s.projectId)
  const loading = useDroneStore((s) => s.isLoading)
  return (
    <aside className="flex h-full w-[248px] flex-col border-r border-white/[.055] bg-surface px-2.5 pb-3 text-sm">
      <div className="flex h-14 shrink-0 items-center px-2">
        <Logo size={24} />
        <button type="button" className="tool ml-auto md:hidden" aria-label="Close sidebar" onClick={close}><X /></button>
      </div>
      <nav aria-label="Missions" className="space-y-0.5">
        <button type="button" className="nav-row" disabled={loading} onClick={newMission}><SquarePen />New mission<kbd>Ctrl I</kbd></button>
        <button type="button" className="nav-row" onClick={() => openDialog('search')}><Search />Search<kbd>Ctrl K</kbd></button>
        <button type="button" className="nav-row" onClick={() => openDialog('templates')}><LayoutGrid />Templates</button>
      </nav>
      <section className="mt-5 min-h-0 flex-1 overflow-y-auto" aria-label="Recent missions">
        <h2 className="px-3 pb-1.5 text-2xs font-medium text-white/40">Recent missions</h2>
        {projects.slice(0, 30).map((project) => (
          <button type="button" className="nav-row" key={project.id} onClick={() => select(project.id)} disabled={loading}
            aria-current={project.id === id ? 'page' : undefined} title={project.prompt}>
            <MessageSquare /><span dir="auto" className="truncate">{missionTitle(project.prompt) || project.name}</span>
          </button>
        ))}
        {!projects.length && <div className="px-3 py-1 text-[13px] text-muted-foreground">
          {offline ? <button type="button" onClick={retry} className="focus-ring rounded hover:text-white">History offline. Try again</button> : 'No missions yet'}
        </div>}
        {projects.length > 30 && <button type="button" className="nav-row text-xs" onClick={() => openDialog('search')}>See all missions</button>}
      </section>
      <div className="mt-3 border-t border-white/[.07] pt-2">
        <button type="button" className="nav-row" onClick={() => openDialog('models')}><Cpu />Models and API keys</button>
        <button type="button" className="nav-row" onClick={() => openDialog('settings')}><Settings2 />Settings</button>
        <button type="button" className="nav-row" onClick={() => openDialog('shortcuts')}><CircleHelp />Help and shortcuts</button>
      </div>
    </aside>
  )
}
