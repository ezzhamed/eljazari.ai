'use client'

import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, PanelLeft, PanelRight, SquarePen, SquareTerminal } from 'lucide-react'
import { missionTitle } from '@/lib/missions'
import { useDroneStore } from '@/lib/stores/drone-store'
import { useUIStore } from '@/lib/stores/ui-store'
import { PhaseBadge } from './PhaseBadge'

export function WindowBar({ toggleSidebar, togglePanel, newMission }: { toggleSidebar: () => void; togglePanel: () => void; newMission: () => void }) {
  const router = useRouter()
  const projectId = useDroneStore((s) => s.projectId)
  const prompt = useDroneStore((s) => s.userPrompt)
  const phase = useDroneStore((s) => s.currentPhase)
  const { logOpen, sidebarOpen, panelOpen, narrowView } = useUIStore()

  return (
    <header className="flex h-11 shrink-0 items-center gap-0.5 border-b border-white/[.05] bg-window px-2.5">
      <button type="button" className="tool" onClick={toggleSidebar} title="Missions (Ctrl+B)" aria-label="Missions" aria-pressed={sidebarOpen}><PanelLeft /></button>
      <button type="button" className="tool hidden sm:inline-flex" onClick={() => router.back()} title="Back" aria-label="Back"><ArrowLeft /></button>
      <button type="button" className="tool hidden sm:inline-flex" onClick={() => router.forward()} title="Forward" aria-label="Forward"><ArrowRight /></button>
      <button type="button" className="tool" onClick={newMission} title="New mission (Ctrl+I)" aria-label="New mission"><SquarePen /></button>
      <p className="ml-2 flex min-w-0 items-baseline gap-2 text-[13px]">
        <span className="truncate font-semibold text-white/90" dir="auto">{projectId ? missionTitle(prompt) || 'Mission' : 'New mission'}</span>
        <span className="hidden shrink-0 text-white/35 md:inline">eljazari.ai</span>
      </p>
      <div className="ml-auto flex shrink-0 items-center gap-1 pl-3">
        {projectId && <span className="mr-1 hidden sm:inline-flex"><PhaseBadge phase={phase} /></span>}
        <button type="button" className="tool" title="Mission log (Ctrl+`)" aria-label="Mission log" aria-pressed={logOpen} onClick={() => useUIStore.setState({ logOpen: !logOpen })}><SquareTerminal /></button>
        <button type="button" className="tool" title="Show or hide the panel" aria-label="Panel" onClick={togglePanel}>
          <PanelRight className={panelOpen || narrowView === 'panel' ? 'text-white' : ''} />
        </button>
      </div>
    </header>
  )
}
