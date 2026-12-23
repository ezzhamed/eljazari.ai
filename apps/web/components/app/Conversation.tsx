'use client'

/**
 * The run as a conversation: the request, what each agent reported, the files
 * it produced and any approval it is waiting for. Every sentence is read from
 * the run; nothing is shown for a stage that has not happened.
 */

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, Copy, Download, Loader2, RotateCcw } from 'lucide-react'
import { api, triggerDownload } from '@/lib/api'
import { METHOD_LABEL, fmt, readDesign } from '@/lib/design-view'
import { missions } from '@/lib/missions'
import { STAGES, isReviewPhase, isWorking, stageOf } from '@/lib/pipeline'
import { EMPTY_PARAMS } from '@/lib/stores/design-params-store'
import { useDroneStore } from '@/lib/stores/drone-store'
import { useUIStore } from '@/lib/stores/ui-store'
import { useWSStore } from '@/lib/stores/ws-store'
import { resolveDesign } from '@/components/drone-viewer/resolve-design'
import { cn } from '@/lib/utils'
import { Composer } from './Composer'
import { ReviewCard } from './ReviewCard'

const showPanel = () => useUIStore.setState({ panelOpen: true, narrowView: 'panel' })

function Code({ children }: { children: ReactNode }) {
  return <code className="rounded bg-white/[.075] px-1 py-px font-mono text-[12px] text-white/95">{children}</code>
}
function TabLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} onClick={showPanel} className="focus-ring rounded text-link hover:underline">{children}</Link>
}

function Steps() {
  const feed = useDroneStore((s) => s.activityFeed)
  const [open, setOpen] = useState(false)
  if (!feed.length) return null
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="focus-ring flex items-center gap-1 rounded text-[12.5px] text-white/45 hover:text-white/75">
        {feed.length} agent {feed.length === 1 ? 'step' : 'steps'}<ChevronRight size={13} className={cn('transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ol className="mt-2.5 space-y-2 border-l border-white/10 pl-3">
          {[...feed].reverse().map((step, i) => (
            <li key={`${step.timestamp}-${i}`} className="text-xs leading-5 text-white/55">
              <span className={cn('font-medium', step.status === 'error' ? 'text-red-300' : 'text-white/75')}>{step.agent}</span>
              <span className="ml-2 tabular-nums text-white/30">{new Date(step.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="block break-words" dir="auto">{step.message}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function DesignMessage() {
  const design = useDroneStore((s) => s.design)
  const view = useMemo(() => readDesign(design), [design])
  const clearance = useMemo(() => resolveDesign(design?.design_tree, EMPTY_PARAMS).propClearanceM, [design])
  if (!view) return null
  const { estimate } = view
  const facts = [
    estimate?.totalWeightG != null && <><Code>{fmt(estimate.totalWeightG, 'g')}</Code> all-up weight, carrying <Code>{fmt(view.payload.installedG ?? 0, 'g')}</Code></>,
    estimate?.hoverMin != null && <><Code>{estimate.hoverMin.toFixed(1)} min</Code> estimated hover time</>,
    estimate?.thrustToWeight != null && <>Thrust to weight of <Code>{estimate.thrustToWeight.toFixed(2)}</Code></>,
    clearance != null && (clearance > 0
      ? <><Code>{Math.round(clearance * 1000)} mm</Code> between neighbouring propellers</>
      : <span className="text-red-300">Neighbouring propellers overlap by <Code>{Math.round(-clearance * 1000)} mm</Code></span>),
  ].filter(Boolean)
  return (
    <div className="space-y-2.5">
      <p>
        I designed {/^[aeiou]/i.test(view.topology ?? '') ? 'an' : 'a'} {view.topology?.replace(/_/g, ' ') ?? 'drone'}
        {view.frame.armLengthMm != null && <> with <Code>{fmt(view.frame.armLengthMm, 'mm')}</Code> arms</>}
        {view.motor && <>, <Code>{view.motor}</Code> motors</>}
        {view.propeller && <>, <Code>{view.propeller}</Code> propellers</>}
        {view.battery.cells != null && <> and a <Code>{view.battery.cells}S {fmt(view.battery.capacityMah, 'mAh')}</Code> battery</>}.
        {' '}It is in the <TabLink href="/dashboard/viewer">CAD Explorer</TabLink>.
      </p>
      {facts.length > 0 && <ul className="list-disc space-y-1.5 pl-5 marker:text-white/35">{facts.map((fact, i) => <li key={i}>{fact}</li>)}</ul>}
      {view.method && (
        <p className="text-xs leading-5 text-white/45">
          {METHOD_LABEL[view.method] ?? view.method}{view.model && view.method !== 'rule_based' && <> · <span className="font-mono">{view.model}</span></>}
          {view.rejected && <span className="block">{view.rejected}</span>}
        </p>
      )}
    </div>
  )
}

function CodeMessage() {
  const code = useDroneStore((s) => s.generatedCode)
  const iteration = useDroneStore((s) => s.codeIteration)
  const safety = useDroneStore((s) => s.safetyReport)
  if (!code) return null
  return (
    <div className="space-y-2.5">
      <p>
        I wrote the flight in <TabLink href="/dashboard/code">mission.py</TabLink>{iteration > 1 && <>, version <Code>{iteration}</Code></>}.
        {safety && (safety.passed
          ? <> It passed the safety check{safety.injected_protocols.length > 0 && <>, which added <Code>{safety.injected_protocols.length}</Code> protections</>}.</>
          : <> It did not pass the safety check.</>)}
      </p>
      {safety && safety.issues.length > 0 && (
        <ul className="list-disc space-y-1.5 pl-5 marker:text-white/35">
          {safety.issues.slice(0, 4).map((issue, i) => (
            <li key={i}><Code>{issue.severity}</Code> {issue.description}{issue.line_number ? <span className="text-white/45"> (line {issue.line_number})</span> : null}</li>
          ))}
          {safety.issues.length > 4 && <li className="text-white/55">{safety.issues.length - 4} more in <TabLink href="/dashboard/code">mission.py</TabLink></li>}
        </ul>
      )}
    </div>
  )
}

function FlightMessage() {
  const run = useDroneStore((s) => s.simulations[s.simulations.length - 1])
  const report = useDroneStore((s) => s.performanceReport)
  const flying = useDroneStore((s) => s.currentPhase === 'simulation')
  if (!run && !report) return null
  // Between the landing and the gate's evaluation there is nothing to report.
  if (flying && !report && !run?.evaluation) return null
  const status = report?.validation?.status
  // `simulation_complete` alone is not a verdict; the gate's evaluation is.
  const passed = status ? status === 'passed' : run?.evaluation?.passed
  const reasons = report?.validation?.reason ? [report.validation.reason] : report?.validation?.acceptance_reasons ?? []
  const verdict = status === 'blocked' ? 'The simulation was blocked, so nothing flew.'
    : status === 'unknown' || passed === undefined ? 'The simulation finished without a verdict.'
      : passed ? 'The simulated flight was accepted: it matched the mission you asked for.' : 'The simulated flight was rejected.'
  // The design's weight is an estimate; what flew was built from catalogue parts.
  const flownKg = report?.validation?.aircraft?.simulated_total_mass_kg
  const flownHoverMin = report?.validation?.aircraft?.hover_endurance_min
  return (
    <div className="space-y-2.5">
      <p>
        {verdict}{' '}
        {flownKg != null && <>With the catalogue parts chosen for it, the aircraft weighed <Code>{Math.round(flownKg * 1000).toLocaleString('en')} g</Code>{flownHoverMin != null && <> and would hover for about <Code>{flownHoverMin.toFixed(1)} min</Code></>}. </>}
        {report?.overall_score != null && <>It scored <Code>{report.overall_score.toFixed(1)} / 100</Code>. </>}
        See the <TabLink href="/dashboard/simulate">flight</TabLink>{report && <> and the <TabLink href="/dashboard/monitor">report</TabLink></>}.
      </p>
      {!passed && reasons.length > 0 && (
        <ul className="list-disc space-y-1.5 pl-5 marker:text-white/35">{reasons.slice(0, 5).map((reason, i) => <li key={i} dir="auto">{reason}</li>)}</ul>
      )}
      {passed && report?.recommendations?.length ? (
        <>
          <p>For the next version:</p>
          <ul className="list-disc space-y-1.5 pl-5 marker:text-white/35">{report.recommendations.slice(0, 3).map((item, i) => <li key={i} dir="auto">{item}</li>)}</ul>
        </>
      ) : null}
    </div>
  )
}

function Files() {
  const projectId = useDroneStore((s) => s.projectId)
  const design = useDroneStore((s) => s.design)
  const code = useDroneStore((s) => s.generatedCode)
  const report = useDroneStore((s) => s.performanceReport)
  const statusReady = useDroneStore((s) => s.designStatus === 'approved' || s.generatedCode.length > 0)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const topology = readDesign(design)?.topology ?? 'drone'
  const lines = code ? code.trimEnd().split('\n') : []
  const files = [
    ...(design && statusReady ? [{ name: `models/${topology}.urdf`, get: api.downloadUrdf }] : []),
    ...(code ? [{ name: 'missions/mission.py', get: api.downloadCode, lines: lines.length }] : []),
    ...(report ? [{ name: 'reports/report.pdf', get: api.downloadReport }] : []),
  ]
  if (!projectId || !files.length) return null
  const download = async (file: (typeof files)[number]) => {
    setBusy(file.name)
    try {
      triggerDownload(await file.get(projectId), file.name.split('/').pop()!)
    } catch (error) {
      useDroneStore.setState({ error: `${file.name}: ${error instanceof Error ? error.message : 'download failed'}` })
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="overflow-hidden rounded-xl bg-white/[.045] text-[12.5px]">
      <p className="px-3.5 py-2.5 font-medium text-white/90">{files.length} {files.length === 1 ? 'file' : 'files'} created{lines.length > 0 && <span className="ml-1.5 tabular-nums text-success">+{lines.length}</span>}</p>
      {files.map((file) => (
        <div key={file.name}>
          <div className="flex items-center gap-1 px-3.5 py-1">
            <span className="min-w-0 truncate text-white/85">{file.name}</span>
            {file.lines && <span className="ml-1 tabular-nums text-success">+{file.lines}</span>}
            <button type="button" className="tool ml-auto" aria-label={`Download ${file.name}`} title="Download" onClick={() => void download(file)}>
              {busy === file.name ? <Loader2 className="animate-spin" /> : <Download />}
            </button>
            {file.lines && <button type="button" className="tool" aria-expanded={open} aria-label="Show the code" onClick={() => setOpen(!open)}><ChevronDown className={cn('transition-transform', open && 'rotate-180')} /></button>}
          </div>
          {file.lines && open && <pre dir="ltr" className="max-h-60 overflow-auto border-t border-white/[.06] bg-black/25 px-3.5 py-2.5 font-mono text-[11px] leading-[1.6] text-white/70">{code}</pre>}
        </div>
      ))}
      <div className="h-1.5" />
    </div>
  )
}

function Actions() {
  const prompt = useDroneStore((s) => s.userPrompt)
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    const text = document.getElementById('agent-answer')?.innerText
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch { /* clipboard blocked */ }
  }
  return (
    <div className="flex gap-0.5 text-white/45">
      <button type="button" className="tool" aria-label="Copy answer" title="Copy answer" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}</button>
      <button type="button" className="tool" aria-label="Edit and run this mission again" title="Edit and run again" onClick={() => useUIStore.setState({ draft: prompt })}><RotateCcw /></button>
    </div>
  )
}

function Welcome() {
  const arabic = useUIStore((s) => s.arabicExamples)
  return (
    <div className="flex min-h-full flex-col justify-end gap-5 pb-3">
      <div>
        <h2 className="text-[17px] font-semibold tracking-tight text-white">Build and test a drone from a prompt</h2>
        <p className="mt-2 text-[13px] leading-6 text-white/55">Say what it carries and where it flies, in Arabic or English. You approve the design and the mission before it is simulated in PX4.</p>
      </div>
      <ul className="space-y-1">
        {missions.slice(0, 4).map((m) => (
          <li key={m.name}>
            <button type="button" onClick={() => useUIStore.setState({ draft: arabic ? m.arabic : m.text })}
              className="focus-ring block w-full rounded-xl bg-white/[.04] px-3.5 py-2.5 text-start text-[13px] hover:bg-white/[.075]" dir="auto">
              <span className="text-white/90">{arabic ? m.ar : m.name}</span>
              <span className="mt-0.5 line-clamp-1 block text-xs leading-5 text-white/40">{arabic ? m.arabic : m.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Conversation({ className }: { className?: string }) {
  const { projectId, userPrompt, currentPhase: phase, isRestoring, isLoading, hitlPending } = useDroneStore()
  const design = useDroneStore((s) => s.design)
  const code = useDroneStore((s) => s.generatedCode)
  const run = useDroneStore((s) => s.simulations.length)
  const report = useDroneStore((s) => s.performanceReport)
  const failure = useDroneStore((s) => s.failure)
  const connected = useWSStore((s) => s.connected)
  const scroller = useRef<HTMLDivElement>(null)
  const working = isWorking(phase) && !isReviewPhase(phase)
  const stage = STAGES.find((s) => s.id === stageOf(phase))
  const answered = Boolean(design || code || run || report)
  const empty = !projectId && !isLoading

  // New output scrolls into view; reading back is left alone in between.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = empty ? 0 : el.scrollHeight
  }, [design, code, run, report, hitlPending, phase, empty])

  return (
    <section aria-label="Conversation" className={cn('flex min-h-0 flex-col bg-chat', className)}>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 text-[13.5px] leading-[1.65] text-white/85">
        {empty ? (isRestoring ? null : <Welcome />) : (
          <div className="mx-auto max-w-2xl space-y-5">
            {userPrompt && <p dir="auto" className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-white/[.075] px-3.5 py-2.5 text-white/95">{userPrompt}</p>}
            <Steps />
            {isRestoring && !answered && <p className="flex items-center gap-2 text-white/45"><Loader2 size={13} className="animate-spin" />Loading this mission</p>}
            <div id="agent-answer" className="space-y-4"><DesignMessage /><CodeMessage /><FlightMessage /></div>
            <Files />
            {isReviewPhase(phase) && hitlPending && <ReviewCard />}
            {working && stage && (
              <p role="status" className="flex items-center gap-2 text-white/55">
                <Loader2 size={13} className="animate-spin" />{stage.description}
                {projectId && !connected && <span className="text-warning">· reconnecting</span>}
              </p>
            )}
            {phase === 'error' && (
              <div className="space-y-1.5">
                <p className="text-red-300">The run stopped before it finished.</p>
                {failure && <p className="break-words text-[13px] text-white/60">{failure}</p>}
                <p className="text-white/70">Run it again, or change the mission first, for example with another payload, battery or frame size.</p>
              </div>
            )}
            {answered && !working && <Actions />}
          </div>
        )}
      </div>
      <Composer />
    </section>
  )
}
