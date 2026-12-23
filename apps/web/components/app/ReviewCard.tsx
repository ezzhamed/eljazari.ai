'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Check, Loader2, MessageSquareText } from 'lucide-react'
import { useDroneStore } from '@/lib/stores/drone-store'
import { useUIStore } from '@/lib/stores/ui-store'

export function reviewPage(phase: string): string | null {
  return phase === 'review_design' ? '/dashboard/design' : phase === 'review_code' ? '/dashboard/code' : null
}

/** The run is paused: approve what the agent made, or say what to change. */
export function ReviewCard({ inline = false }: { inline?: boolean }) {
  const phase = useDroneStore((s) => s.currentPhase)
  const approveDesign = useDroneStore((s) => s.approveDesign)
  const approveCode = useDroneStore((s) => s.approveCode)
  const [busy, setBusy] = useState(false)
  const isDesign = phase === 'review_design'
  const subject = isDesign ? 'design' : 'mission code'

  const approve = async () => {
    setBusy(true)
    await (isDesign ? approveDesign() : approveCode())
    setBusy(false)
  }
  const ask = () => {
    useUIStore.setState({ chatOpen: true, narrowView: 'chat' })
    requestAnimationFrame(() => document.getElementById('prompt')?.focus())
  }

  return (
    <div className="rounded-xl border border-warning/25 bg-warning/[.06] p-3.5 text-[13px]">
      <p className="font-medium text-white/90">Approve the {subject}?</p>
      <p className="mt-1 leading-5 text-muted-foreground">
        The run is paused. {isDesign ? 'Approving it builds the simulation model and writes the mission.' : 'Approving it starts the PX4 simulation.'}{' '}
        {!inline && (
          <Link href={reviewPage(phase) ?? '/dashboard'} onClick={() => useUIStore.setState({ panelOpen: true, narrowView: 'panel' })}
            className="focus-ring rounded text-link hover:underline">Open the {subject}</Link>
        )}
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => void approve()} disabled={busy}
          className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-semibold text-black hover:bg-white/85 disabled:opacity-60">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}Approve
        </button>
        <button type="button" onClick={ask} className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs text-white/80 hover:bg-white/[.07]">
          <MessageSquareText size={13} />Request changes
        </button>
      </div>
    </div>
  )
}
