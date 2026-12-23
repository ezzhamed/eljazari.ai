'use client'

import { useState } from 'react'
import { cn } from '@/lib/utils'

interface SliderFieldProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  onChange: (value: number) => void
  /** Text under each end of the track; the numbers by default. */
  ends?: [string, string]
  /** Marks a value that differs from the design. */
  changed?: boolean
  onClear?: () => void
}

/** A slider with a typed value beside it: drag to explore, type to be exact. */
export function SliderField({ label, value, min, max, step, unit, onChange, ends, changed, onClear }: SliderFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = (raw: string) => {
    setDraft(null)
    const parsed = Number(raw)
    if (raw.trim() && Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed)))
  }
  const fill = `${((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100}%`
  const decimals = step < 1 ? 1 : 0
  return (
    <div className="space-y-1">
      <div className="flex h-4 items-center justify-between text-2xs text-[#8d97ab]">
        <span className="truncate font-mono">{label}</span>
        {changed && onClear && (
          <button type="button" onClick={onClear} className="focus-ring rounded px-1 text-link hover:underline">Restore</button>
        )}
      </div>
      <div className="flex items-center gap-2.5">
        <input type="range" aria-label={label} min={min} max={max} step={step} value={value} style={{ '--fill': fill } as React.CSSProperties}
          onChange={(e) => onChange(Number(e.target.value))} className="cad-range min-w-0 flex-1" />
        <span className={cn('flex h-7 w-[84px] shrink-0 items-center rounded-md border bg-white/[.045] pr-2 text-xs', changed ? 'border-link/40' : 'border-white/[.07]')}>
          <input type="text" inputMode="decimal" aria-label={`${label} value`} value={draft ?? value.toFixed(decimals)}
            onChange={(e) => setDraft(e.target.value)} onBlur={(e) => { if (draft !== null) commit(e.target.value) }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setDraft(null) }}
            className="min-w-0 flex-1 bg-transparent px-2 text-right tabular-nums text-white outline-none" />
          <span className="text-2xs text-[#6f7a90]">{unit}</span>
        </span>
      </div>
      <div className="flex justify-between pr-[94px] text-[10px] tabular-nums text-[#566078]">
        <span>{ends?.[0] ?? min}</span><span>{ends?.[1] ?? max}</span>
      </div>
    </div>
  )
}
