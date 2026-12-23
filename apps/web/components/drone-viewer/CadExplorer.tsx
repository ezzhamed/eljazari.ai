'use client'

/** The CAD Explorer tab: parts on the left, the 3D stage, the inspector on the right. */

import { useEffect, useState } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { Check, ChevronRight, Copy, Download, Loader2, Palette, PanelLeft, PanelRight, Pause, Play } from 'lucide-react'
import { api, triggerDownload } from '@/lib/api'
import { fmt, readDesign } from '@/lib/design-view'
import { useCadStore, type PartId, type RenderMode } from '@/lib/stores/cad-store'
import { useDroneStore } from '@/lib/stores/drone-store'
import { cn } from '@/lib/utils'
import DroneViewer, { captureModel, useResolvedDesign } from './DroneViewer'
import { Inspector } from './Inspector'
import type { ResolvedDesign } from './resolve-design'

const MODES: { id: RenderMode; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'wireframe', label: 'Wireframe' },
  { id: 'xray', label: 'X-ray' },
]
const mm = (metres: number) => `${Math.round(metres * 1000)} mm`

/** What each selectable part is, in the design's own words where it names it. */
function useParts(design: ResolvedDesign): { id: PartId; label: string; detail: string }[] {
  const view = readDesign(useDroneStore((s) => s.design))
  const cells = view?.battery.cells
  return [
    { id: 'frame', label: 'Centre frame', detail: `${mm(design.body.length)} × ${mm(design.body.width)}` },
    { id: 'arms', label: `Arms × ${design.rotorCount}`, detail: mm(design.armLengthM) },
    { id: 'motors', label: `Motors × ${design.rotorCount}`, detail: view?.motor ?? 'Not specified' },
    { id: 'propellers', label: `Propellers × ${design.rotorCount}`, detail: `${(design.propDiameterM / 0.0254).toFixed(1)} × ${(design.propPitchM / 0.0254).toFixed(1)} in` },
    { id: 'battery', label: 'Battery', detail: cells ? `${cells}S · ${fmt(view?.battery.capacityMah, 'mAh') ?? '—'}` : 'Not specified' },
    { id: 'avionics', label: 'Avionics', detail: view?.avionics.join(', ') || 'Not specified' },
    ...(design.payloadG > 0 ? [{ id: 'payload' as const, label: design.gimbal ? 'Camera on gimbal' : 'Payload', detail: `${Math.round(design.payloadG)} g` }] : []),
    { id: 'gear', label: 'Landing gear', detail: 'Generic, sized to fit' },
  ]
}

const item = 'flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-white/85 outline-none data-[highlighted]:bg-white/[.08] data-[disabled]:cursor-default data-[disabled]:opacity-40'

export default function CadExplorer() {
  const { design, hasDesign } = useResolvedDesign()
  const { inspectorOpen, partsOpen, spinning, mode, selected } = useCadStore()
  const projectId = useDroneStore((s) => s.projectId)
  const parts = useParts(design)
  const part = parts.find((p) => p.id === selected)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  // Below this width the inspector lies over the model, so it starts closed.
  useEffect(() => {
    if (window.matchMedia('(max-width: 1023px)').matches) useCadStore.setState({ inspectorOpen: false })
  }, [])
  const name = `${design.label.toLowerCase().replace(/\s+/g, '_')}${hasDesign ? '' : '_example'}`

  const copyParameters = async () => {
    const parameters = {
      airframe: design.kind,
      rotor_count: design.rotorCount,
      arm_length_mm: Math.round(design.armLengthM * 1000),
      propeller_in: Number((design.propDiameterM / 0.0254).toFixed(1)),
      body_mm: [design.body.length, design.body.width, design.body.height].map((v) => Math.round(v * 1000)),
      payload_g: design.payloadG,
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(parameters, null, 2))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked */ }
  }
  const saveImage = async () => {
    const url = captureModel()
    if (url) triggerDownload(await (await fetch(url)).blob(), `${name}.png`)
  }
  const saveUrdf = async () => {
    if (!projectId) return
    setBusy(true)
    try {
      triggerDownload(await api.downloadUrdf(projectId), `${name}.urdf`)
    } catch (error) {
      useDroneStore.setState({ error: error instanceof Error ? error.message : 'The model could not be downloaded' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#080c16]">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-white/[.05] bg-[#0b101c] px-3 text-xs">
        <button type="button" className="tool" aria-label="Parts" title="Parts" aria-pressed={partsOpen} onClick={() => useCadStore.setState({ partsOpen: !partsOpen })}><PanelLeft /></button>
        <span className="text-white/45">models</span>
        <ChevronRight size={12} className="text-white/25" />
        <h1 className="truncate font-medium text-white/90">{name}</h1>
        {!hasDesign && <span className="hidden truncate text-2xs text-white/35 sm:inline">Example, not your design</span>}
        <div className="ml-auto flex items-center gap-1">
          <Menu.Root>
            <Menu.Trigger className="tool" aria-label="Appearance" title="Appearance"><Palette /></Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="end" sideOffset={6} className="menu">
                <Menu.RadioGroup value={mode} onValueChange={(value) => useCadStore.setState({ mode: value as RenderMode })}>
                  {MODES.map((m) => (
                    <Menu.RadioItem key={m.id} value={m.id} className={item}>
                      <span className="w-3.5"><Menu.ItemIndicator><Check size={13} /></Menu.ItemIndicator></span>{m.label}
                    </Menu.RadioItem>
                  ))}
                </Menu.RadioGroup>
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
          <button type="button" className="tool" aria-label="Inspector" title="Inspector" aria-pressed={inspectorOpen} onClick={() => useCadStore.setState({ inspectorOpen: !inspectorOpen })}><PanelRight /></button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1">
        {partsOpen && (
          <nav aria-label="Parts" className="absolute inset-y-0 left-0 z-10 w-[230px] shrink-0 overflow-y-auto border-r border-white/[.06] bg-[#0b101c] p-2 lg:static">
            {parts.map((p) => (
              <button key={p.id} type="button" aria-pressed={selected === p.id} onClick={() => useCadStore.setState({ selected: selected === p.id ? null : p.id })}
                className="focus-ring block w-full rounded-md px-2.5 py-2 text-left text-xs text-white/85 hover:bg-white/[.05] aria-pressed:bg-link/15">
                {p.label}<span className="mt-0.5 block truncate font-mono text-2xs text-[#7c879d]">{p.detail}</span>
              </button>
            ))}
          </nav>
        )}
        <div className="relative min-w-0 flex-1">
          <DroneViewer />
          <div className="absolute right-3 top-3 flex gap-0.5 rounded-lg border border-white/[.06] bg-[#0b101c]/85 p-0.5 backdrop-blur">
            <button type="button" className="tool" aria-pressed={spinning} aria-label={spinning ? 'Stop propellers' : 'Spin propellers'} title={spinning ? 'Stop propellers' : 'Spin propellers'}
              onClick={() => useCadStore.setState({ spinning: !spinning })}>{spinning ? <Pause /> : <Play />}</button>
            <button type="button" className="tool" aria-label="Copy dimensions" title="Copy dimensions" onClick={() => void copyParameters()}>{copied ? <Check /> : <Copy />}</button>
            <Menu.Root>
              <Menu.Trigger className="tool" aria-label="Download" title="Download">{busy ? <Loader2 className="animate-spin" /> : <Download />}</Menu.Trigger>
              <Menu.Portal>
                <Menu.Content align="end" sideOffset={6} className="menu">
                  <Menu.Item className={item} disabled={!hasDesign || !projectId} onSelect={() => void saveUrdf()}>Simulation model (.urdf)</Menu.Item>
                  <Menu.Item className={item} onSelect={() => void saveImage()}>Picture of this view (.png)</Menu.Item>
                </Menu.Content>
              </Menu.Portal>
            </Menu.Root>
          </div>
          {part && (
            <div className="absolute bottom-3 left-3 max-w-[60%] rounded-lg border border-white/[.08] bg-[#0b101c]/90 px-3 py-2 text-xs backdrop-blur">
              <p className="font-medium text-white/90">{part.label}</p>
              <p className="mt-0.5 font-mono text-2xs text-[#8d97ab]">{part.detail}</p>
            </div>
          )}
        </div>
        {inspectorOpen && <Inspector className={cn('absolute inset-y-0 right-0 z-10 lg:static')} />}
      </div>
    </div>
  )
}
