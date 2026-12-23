'use client'

import { useDroneStore } from '@/lib/stores/drone-store'
import { STAGES, stageStatus, type StageId, type StageStatus } from '@/lib/pipeline'

/**
 * Status of every pipeline stage for the current run.
 *
 * On an error the store no longer says which phase was running, so the failed
 * stage is the first one whose output is missing.
 */
export function useStageStatuses(): Record<StageId, StageStatus> {
  const phase = useDroneStore((s) => s.currentPhase)
  const hasDesign = useDroneStore((s) => s.design !== null)
  const hasCode = useDroneStore((s) => s.generatedCode.length > 0)
  const hasSafety = useDroneStore((s) => s.safetyReport !== null)
  const hasFlight = useDroneStore((s) => s.simulations.length > 0 && s.simulationStatus !== 'failed')
  const hasReport = useDroneStore((s) => s.performanceReport !== null)

  const blocked = useDroneStore((s) => s.performanceReport?.validation?.status === 'blocked')

  let failed: StageId | null = null
  if (phase === 'error') {
    const produced: Record<StageId, boolean> = {
      design: hasDesign,
      // The model is built from the design before code generation starts.
      urdf_conversion: hasDesign && hasCode,
      code_generation: hasCode,
      safety_check: hasSafety,
      simulation: hasFlight,
      monitoring: hasReport,
    }
    failed = STAGES.find((stage) => !produced[stage.id])?.id ?? 'monitoring'
  }

  const statuses = Object.fromEntries(
    STAGES.map((stage) => [stage.id, stageStatus(stage.id, phase, failed)]),
  ) as Record<StageId, StageStatus>
  // The run reaches its end without a simulator, but that stage was not done.
  if (phase === 'complete' && blocked) {
    statuses.simulation = 'error'
    statuses.monitoring = 'pending'
  }
  return statuses
}
