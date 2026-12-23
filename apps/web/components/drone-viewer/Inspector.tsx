'use client'

/**
 * Right-hand inspector of the CAD Explorer.
 *
 * Laid out like a robot viewer's joint panel, with what a multirotor has in
 * place of joints: attitude and camera tilt. The geometry section previews
 * other dimensions; neither changes the approved design.
 */

import { useState, type ReactNode } from 'react'
import { Check, ChevronUp, Copy, RotateCcw } from 'lucide-react'
import { ATTITUDE_LIMITS, LEVEL, POSES, useCadStore, type Attitude } from '@/lib/stores/cad-store'
import { PARAM_RANGES, PRESETS, ROTOR_COUNTS, hasOverrides, useDesignParamsStore, type DesignParams } from '@/lib/stores/design-params-store'
import { useDroneStore } from '@/lib/stores/drone-store'
import { SliderField } from '@/components/ui/slider-field'
import { Toggle } from '@/components/ui/toggle'
import { cn } from '@/lib/utils'
import { useResolvedDesign } from './DroneViewer'

function Section({ title, children, open: initial = true }: { title: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial)
  return (
    <section className="border-b border-white/[.06] px-3.5">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="focus-ring flex h-10 w-full items-center justify-between rounded text-xs font-medium text-white/90">
        {title}<ChevronUp size={13} className={cn('text-white/40 transition-transform', !open && 'rotate-180')} />
      </button>
      {open && <div className="space-y-3 pb-4">{children}</div>}
    </section>
  )
}

const button = 'focus-ring inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md border border-white/[.08] bg-white/[.045] px-2 text-xs text-white/85 transition-colors hover:bg-white/[.09] disabled:opacity-40'

const same = (a: Attitude, b: Attitude) => (Object.keys(a) as (keyof Attitude)[]).every((key) => a[key] === b[key])

export function Inspector({ className }: { className?: string }) {
  const { attitude, setAttitude, exploded, entryAnimation, replayIntro, spinning, motionSpeed } = useCadStore()
  const { params, setParam, clearParam, applyPreset, resetAll } = useDesignParamsStore()
  const capacity = useDroneStore((s) => (s.design?.design_tree as { battery?: { capacity_mah?: number } } | undefined)?.battery?.capacity_mah)
  const { design, hasDesign } = useResolvedDesign()
  const [copied, setCopied] = useState(false)
  const joints = (Object.keys(ATTITUDE_LIMITS) as (keyof Attitude)[]).filter((key) => key !== 'gimbal' || (design.gimbal && design.payloadG > 0))
  const changed = (key: keyof DesignParams) => design.overridden.has(key)
  const clearance = design.propClearanceM == null ? null : Math.round(design.propClearanceM * 1000)

  const copy = async () => {
    const angles = Object.fromEntries(joints.map((key) => [`${ATTITUDE_LIMITS[key].label}_deg`, attitude[key]]))
    try {
      await navigator.clipboard.writeText(JSON.stringify(angles, null, 2))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked: the values are on screen */ }
  }

  return (
    <aside aria-label="Model inspector" className={cn('w-[272px] shrink-0 overflow-y-auto border-l border-white/[.06] bg-[#0b101c]', className)}>
      <Section title="Attitude">
        {joints.map((key) => {
          const { min, max, label } = ATTITUDE_LIMITS[key]
          return <SliderField key={key} label={label} value={attitude[key]} min={min} max={max} step={1} unit="deg"
            ends={[`${min}°`, `${max}°`]} onChange={(value) => setAttitude({ [key]: value })} />
        })}
        <div className="flex gap-2">
          <button type="button" className={button} onClick={() => void copy()}>{copied ? <Check size={13} /> : <Copy size={13} />}{copied ? 'Copied' : 'Copy angles'}</button>
          <button type="button" className={button} disabled={same(attitude, LEVEL)} onClick={() => setAttitude(LEVEL)}><RotateCcw size={13} />Reset pose</button>
        </div>
      </Section>

      <Section title="Poses">
        <div className="space-y-1.5">
          {POSES.filter((pose) => pose.id !== 'survey' || joints.includes('gimbal')).map((pose) => (
            <button key={pose.id} type="button" aria-pressed={same(attitude, pose.attitude)} onClick={() => setAttitude(pose.attitude)}
              className="focus-ring flex h-8 w-full items-center justify-between rounded-md border border-white/[.06] bg-white/[.035] px-3 text-xs text-white/85 transition-colors hover:bg-white/[.08] aria-pressed:border-link/40 aria-pressed:bg-link/10">
              {pose.id}<span className="text-2xs text-[#6f7a90]">{joints.length} axes</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Geometry">
        <p className="text-2xs leading-4 text-[#7c879d]">
          {hasDesign ? 'Preview only. To change the design itself, ask for it in the conversation.' : 'Example airframe. Your own appears here once it is designed.'}
        </p>
        <div role="radiogroup" aria-label="Rotors" className="flex gap-1 rounded-md bg-white/[.04] p-1">
          {ROTOR_COUNTS.filter((n) => n >= 3).map((n) => (
            <button key={n} type="button" role="radio" aria-checked={design.rotorCount === n} aria-label={`${n} rotors`}
              onClick={() => setParam('rotorCount', n)} disabled={design.kind !== 'multirotor'}
              className="focus-ring h-6 flex-1 rounded text-xs tabular-nums text-white/55 hover:text-white aria-checked:bg-white/[.12] aria-checked:text-white disabled:opacity-40">{n}</button>
          ))}
        </div>
        <SliderField label="arm_length" value={design.armLengthM * 1000} {...PARAM_RANGES.armLengthMm} changed={changed('armLengthMm')}
          onChange={(value) => setParam('armLengthMm', value)} onClear={() => clearParam('armLengthMm')} />
        <SliderField label="propeller_diameter" value={design.propDiameterM / 0.0254} {...PARAM_RANGES.propDiameterIn} changed={changed('propDiameterIn')}
          onChange={(value) => setParam('propDiameterIn', value)} onClear={() => clearParam('propDiameterIn')} />
        <SliderField label="battery_capacity" value={params.batteryCapacityMah ?? capacity ?? 5000} {...PARAM_RANGES.batteryCapacityMah} changed={changed('batteryCapacityMah')}
          onChange={(value) => setParam('batteryCapacityMah', value)} onClear={() => clearParam('batteryCapacityMah')} />
        {clearance != null && (
          <p role="status" className={cn('flex justify-between rounded-md px-2.5 py-1.5 text-2xs', clearance <= 0 ? 'bg-destructive/15 text-red-300' : 'bg-white/[.035] text-[#8d97ab]')}>
            {clearance <= 0 ? 'Propellers overlap by' : 'Propeller clearance'}<span className="tabular-nums">{Math.abs(clearance)} mm</span>
          </p>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {PRESETS.map((preset) => (
            <button key={preset.id} type="button" className={button} onClick={() => applyPreset(preset)}>{preset.label}</button>
          ))}
        </div>
        <button type="button" className={cn(button, 'w-full')} disabled={!hasOverrides(params)} onClick={resetAll}>
          <RotateCcw size={13} />{hasDesign ? 'Back to the design' : 'Reset geometry'}
        </button>
      </Section>

      <Section title="Animation">
        <Toggle label="Entry animation" checked={entryAnimation} onChange={(value) => useCadStore.setState({ entryAnimation: value })} />
        <button type="button" className={cn(button, 'w-full')} onClick={replayIntro}><RotateCcw size={13} />Replay intro</button>
        <Toggle label="Spin propellers" checked={spinning} onChange={(value) => useCadStore.setState({ spinning: value })} />
        <SliderField label="exploded_view" value={exploded * 100} min={0} max={100} step={1} unit="%" ends={['Assembled', 'Apart']}
          onChange={(value) => useCadStore.setState({ exploded: value / 100 })} />
        <SliderField label="motion_speed" value={motionSpeed} min={0.2} max={3} step={0.1} unit="×" ends={['Slower', 'Faster']}
          onChange={(value) => useCadStore.setState({ motionSpeed: value })} />
      </Section>
    </aside>
  )
}
