'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useInfiniteQuery } from '@tanstack/react-query'
import { AlertCircle, SquareTerminal, X } from 'lucide-react'
import { api } from '@/lib/api'
import { keys } from '@/lib/hooks/useProject'
import { useDroneStore } from '@/lib/stores/drone-store'
import { useDesignParamsStore } from '@/lib/stores/design-params-store'
import { openDialog, useUIStore } from '@/lib/stores/ui-store'
import { cn } from '@/lib/utils'
import { AppSidebar } from './AppSidebar'
import { Conversation } from './Conversation'
import { TabStrip } from './TabStrip'
import { WindowBar } from './WindowBar'
import { WorkspaceDialogs } from './WorkspaceDialogs'

function MissionLog() {
  const lines = useDroneStore((s) => s.pipelineLogs)
  const log = useRef<HTMLPreElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    if (log.current && follow.current) log.current.scrollTop = log.current.scrollHeight
  }, [lines])
  return (
    <section aria-label="Mission output" className="flex h-[28dvh] shrink-0 flex-col border-t border-white/[.06] bg-surface">
      <div className="flex items-center gap-2 px-4 py-1 text-xs text-muted-foreground">
        <SquareTerminal size={15} />Mission logs
        <button className="tool ml-auto" aria-label="Close logs" onClick={() => useUIStore.setState({ logOpen: false })}><X /></button>
      </div>
      <pre ref={log} className="overflow-auto whitespace-pre-wrap break-words px-5 pb-4 text-xs leading-6"
        onScroll={({ currentTarget: el }) => { follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 32 }}>
        {lines.join('\n') || 'Live output will appear here as the agents work.'}
      </pre>
    </section>
  )
}

const RUN_TABS = ['/dashboard/code', '/dashboard/simulate', '/dashboard/monitor']

/** Tabs a run opens by itself, when it has something to put in them. */
function useRunTabs() {
  const openTab = useUIStore((s) => s.openTab)
  const hasCode = useDroneStore((s) => s.generatedCode.length > 0)
  const hasFlight = useDroneStore((s) => s.simulationStatus !== 'idle')
  const hasReport = useDroneStore((s) => s.performanceReport !== null)
  useEffect(() => { if (hasCode) openTab('/dashboard/code') }, [hasCode, openTab])
  useEffect(() => { if (hasFlight) openTab('/dashboard/simulate') }, [hasFlight, openTab])
  useEffect(() => { if (hasReport) openTab('/dashboard/monitor') }, [hasReport, openTab])
}

export function Workspace({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const path = usePathname()
  // On a narrow screen the sidebar is a drawer, closed on every load.
  const [drawer, setDrawer] = useState(false)
  const { panelOpen, chatOpen, narrowView, logOpen, dialog, sidebarOpen, loadPreferences, setPreference } = useUIStore()
  const projectId = useDroneStore((s) => s.projectId)
  const error = useDroneStore((s) => s.error)
  const history = useInfiniteQuery({
    queryKey: [...keys.projects(), 'history'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => api.listProjects(pageParam),
    getNextPageParam: (page, _, offset) => page.items.length && offset + page.items.length < page.total
      ? offset + page.items.length : undefined,
    retry: false,
  })
  const projects = history.data?.pages.flatMap((p) => p.items) ?? []

  useRunTabs()
  useEffect(() => loadPreferences(), [loadPreferences])
  useEffect(() => useDesignParamsStore.getState().resetAll(), [projectId])
  useEffect(() => { if (dialog) setDrawer(false) }, [dialog])

  const wide = () => window.matchMedia('(min-width: 768px)').matches
  const toggleSidebar = useCallback(() => {
    if (wide()) setPreference('sidebarOpen', !useUIStore.getState().sidebarOpen)
    else setDrawer((open) => !open)
  }, [setPreference])
  const togglePanel = useCallback(() => {
    const { panelOpen: open, narrowView: view } = useUIStore.getState()
    if (wide()) useUIStore.setState({ panelOpen: !open, chatOpen: true })
    else useUIStore.setState({ narrowView: view === 'chat' ? 'panel' : 'chat' })
  }, [])
  const navigate = useCallback((id: string | null, draft = '') => {
    const store = useDroneStore.getState()
    if (store.isLoading) return
    if (id) store.setProjectId(id)
    else {
      store.reset()
      // The last mission's output tabs would open on nothing.
      for (const tab of RUN_TABS) useUIStore.getState().closeTab(tab)
    }
    useUIStore.setState({ draft, dialog: null, chatOpen: true, narrowView: 'chat' })
    setDrawer(false)
    if (id) router.push('/dashboard')
    else {
      router.push('/dashboard/viewer')
      requestAnimationFrame(() => document.getElementById('prompt')?.focus())
    }
  }, [router])

  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || dialog) return
      if (e.key === 'Escape') {
        if (drawer) setDrawer(false)
        else useUIStore.setState({ logOpen: false })
        return
      }
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      switch (e.key.toLowerCase()) {
        case 'i': navigate(null); break
        case 'k': openDialog('search'); break
        case 'b': toggleSidebar(); break
        case '`': useUIStore.setState({ logOpen: !logOpen }); break
        default: return
      }
      e.preventDefault()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [navigate, toggleSidebar, dialog, drawer, logOpen])

  const split = panelOpen && chatOpen
  return (
    <div className="flex h-dvh overflow-hidden bg-window">
      {drawer && <button type="button" aria-label="Close sidebar" className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={() => setDrawer(false)} />}
      <div className={cn('fixed inset-y-0 left-0 z-50 md:static md:z-auto', !drawer && 'hidden', sidebarOpen ? 'md:block' : 'md:hidden')}>
        <AppSidebar projects={projects} offline={history.isError} retry={() => void history.refetch()}
          select={navigate} close={() => setDrawer(false)} newMission={() => navigate(null)} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <WindowBar toggleSidebar={toggleSidebar} togglePanel={togglePanel} newMission={() => navigate(null)} />
        {error && (
          <div role="alert" className="flex items-center gap-3 border-b border-destructive/25 bg-destructive/10 px-4 py-2 text-[13px] text-red-300">
            <AlertCircle size={16} className="shrink-0" />
            <span className="min-w-0 break-words">{error}</span>
            <button type="button" className="tool ml-auto" aria-label="Dismiss error" onClick={() => useDroneStore.setState({ error: null })}><X /></button>
          </div>
        )}
        <div className="flex min-h-0 flex-1">
          <Conversation key={projectId ?? 'new'} className={cn(
            'w-full',
            narrowView === 'panel' && 'max-md:hidden',
            !chatOpen && 'md:hidden',
            split && 'md:w-[clamp(300px,27vw,430px)] md:shrink-0 md:border-r md:border-white/[.05]',
          )} />
          <div className={cn('flex min-w-0 flex-1 flex-col', narrowView === 'chat' && 'max-md:hidden', !panelOpen && 'md:hidden')}>
            <TabStrip />
            <main key={path} className="relative min-h-0 flex-1 overflow-y-auto bg-background">{children}</main>
            {logOpen && <MissionLog key={projectId} />}
          </div>
        </div>
      </div>
      {dialog && <WorkspaceDialogs dialog={dialog} projects={projects} select={navigate}
        more={history.hasNextPage} loading={history.isFetching} offline={history.isError}
        fetchMore={() => void (history.isError ? history.refetch() : history.fetchNextPage())} />}
    </div>
  )
}
