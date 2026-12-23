import { AlignLeft, BarChart3, Box, Code2, FileCheck2, Gamepad2, Navigation, type LucideIcon } from 'lucide-react'
import type { StageId } from '@/lib/pipeline'

export interface NavItem {
  href: string
  label: string
  icon: LucideIcon
  /** Pipeline stages this tab shows; it carries their status. */
  stages?: StageId[]
}

/** The panel's tabs, in the order a run fills them. */
export const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Summary', icon: AlignLeft },
  { href: '/dashboard/design', label: 'Review', icon: FileCheck2, stages: ['design'] },
  { href: '/dashboard/viewer', label: 'CAD Explorer', icon: Box, stages: ['urdf_conversion'] },
  { href: '/dashboard/code', label: 'mission.py', icon: Code2, stages: ['code_generation', 'safety_check'] },
  { href: '/dashboard/simulate', label: 'Flight', icon: Navigation, stages: ['simulation'] },
  { href: '/dashboard/monitor', label: 'Report', icon: BarChart3, stages: ['monitoring'] },
  { href: '/dashboard/gcs', label: 'Ground control', icon: Gamepad2 },
]

/** The tab for a path: exact match first, then the longest prefix. */
export function navItemFor(pathname: string): NavItem | undefined {
  return (
    NAV_ITEMS.find((item) => item.href === pathname) ??
    [...NAV_ITEMS]
      .filter((item) => item.href !== '/dashboard' && pathname.startsWith(item.href))
      .sort((a, b) => b.href.length - a.href.length)[0]
  )
}
