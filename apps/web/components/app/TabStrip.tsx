'use client'

/** Tabs of the right-hand panel, and the address row under them. */

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { ArrowLeft, ArrowRight, Maximize2, Minimize2, Plus, RotateCw, X } from 'lucide-react'
import { useStageStatuses } from '@/lib/hooks/useStageStatuses'
import { STAGES, combinedStatus } from '@/lib/pipeline'
import { useDroneStore } from '@/lib/stores/drone-store'
import { useUIStore } from '@/lib/stores/ui-store'
import { API_BASE_URL } from '@/lib/config'
import { cn } from '@/lib/utils'
import { NAV_ITEMS, navItemFor } from './nav'
import { StageIndicator } from './StageIndicator'

export function TabStrip() {
  const path = usePathname()
  const router = useRouter()
  const statuses = useStageStatuses()
  const { tabs, openTab, closeTab, chatOpen } = useUIStore()
  const topology = useDroneStore((s) => s.design?.design_tree?.topology as string | undefined)
  const projectId = useDroneStore((s) => s.projectId)
  const restoring = useDroneStore((s) => s.isRestoring)
  const hydrate = useDroneStore((s) => s.hydrateFromBackend)
  const active = navItemFor(path)
  const open = NAV_ITEMS.filter((item) => tabs.includes(item.href) || item === active)
  const rest = NAV_ITEMS.filter((item) => !open.includes(item))

  const close = (href: string) => {
    closeTab(href)
    if (active?.href !== href) return
    const index = open.findIndex((item) => item.href === href)
    router.push((open[index + 1] ?? open[index - 1] ?? NAV_ITEMS[0]).href)
  }

  return (
    <div className="shrink-0 bg-window">
      <div className="flex h-10 items-center gap-1 px-2">
        <nav aria-label="Workspace tabs" className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto">
          {open.map(({ href, label, icon: Icon, stages }) => {
            const status = stages && combinedStatus(stages.map((stage) => statuses[stage]))
            const current = active?.href === href
            return (
              <span key={href} className={cn('group flex h-7 shrink-0 items-center rounded-lg text-[12.5px]', current ? 'bg-white/[.09] text-white' : 'text-white/55 hover:bg-white/[.045] hover:text-white/85')}>
                <Link href={href} prefetch={false} aria-current={current ? 'page' : undefined} className="focus-ring flex h-full items-center gap-2 rounded-lg pl-2.5 pr-1.5">
                  <Icon size={14} className="shrink-0" />
                  <span className="max-w-[190px] truncate">{label}{href === '/dashboard/viewer' && topology && <span className="text-white/40"> | {topology.replace(/_/g, ' ')}</span>}</span>
                  {status && ['active', 'review', 'error'].includes(status) && <StageIndicator status={status} />}
                </Link>
                {open.length > 1 && (
                  <button type="button" aria-label={`Close ${label}`} onClick={() => close(href)}
                    className={cn('focus-ring mr-1 rounded p-0.5 text-white/45 hover:bg-white/10 hover:text-white', !current && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100')}><X size={12} /></button>
                )}
              </span>
            )
          })}
        </nav>
        {rest.length > 0 && (
          <Menu.Root>
            <Menu.Trigger className="tool shrink-0" aria-label="Open a tab" title="Open a tab"><Plus /></Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="start" sideOffset={6} className="menu min-w-[180px]">
                {rest.map(({ href, label, icon: Icon }) => (
                  <Menu.Item key={href} onSelect={() => { openTab(href); router.push(href) }}
                    className="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs text-white/85 outline-none data-[highlighted]:bg-white/[.08]"><Icon size={14} className="text-white/45" />{label}</Menu.Item>
                ))}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
        )}
        <button type="button" className="tool ml-auto hidden shrink-0 md:inline-flex" aria-label={chatOpen ? 'Expand the panel' : 'Show the conversation'} title={chatOpen ? 'Expand' : 'Show the conversation'}
          onClick={() => useUIStore.setState({ chatOpen: !chatOpen })}>{chatOpen ? <Maximize2 /> : <Minimize2 />}</button>
      </div>
      <div className="grid h-9 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-white/[.05] px-2 text-white/40">
        <div className="flex items-center gap-0.5">
          <button type="button" className="tool" aria-label="Previous view" title="Previous view" onClick={() => router.back()}><ArrowLeft /></button>
          <button type="button" className="tool" aria-label="Next view" title="Next view" onClick={() => router.forward()}><ArrowRight /></button>
          <button type="button" className="tool" aria-label="Reload this mission" title="Reload this mission" disabled={!projectId || restoring} onClick={() => projectId && void hydrate(projectId)}><RotateCw className={restoring && projectId ? 'animate-spin' : ''} /></button>
        </div>
        <p className="truncate text-xs text-white/65" title="API server">{API_BASE_URL.replace(/^https?:\/\//, '')}{projectId && <span className="hidden text-white/35 sm:inline">/projects/{projectId.slice(0, 8)}</span>}</p>
        <ol aria-label="Progress" className="hidden items-center justify-end gap-1.5 pr-1 sm:flex">
          {STAGES.map((stage) => <li key={stage.id} title={stage.label}><StageIndicator status={statuses[stage.id]} label={stage.label} /></li>)}
        </ol>
      </div>
    </div>
  )
}
