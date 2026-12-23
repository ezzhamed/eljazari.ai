/**
 * Merge the Design agent's tree with the user's live parameter overrides into
 * the concrete numbers the 3D model is built from.
 *
 * The agent's design stays the baseline; an override replaces one value without
 * touching the rest, so clearing it snaps back to what the agent produced.
 * Every length is in metres and comes from the design, so the model is to scale.
 */

import type { DesignParams } from '@/lib/stores/design-params-store'
import { resolveTopology, type TopologyKind } from './topology'

export interface ResolvedDesign {
  kind: TopologyKind
  rotorCount: number
  label: string
  /** Centre to motor axis. */
  armLengthM: number
  /** Tip to tip. */
  propDiameterM: number
  propPitchM: number
  /** Centre body: length (nose to tail), width, height. */
  body: { length: number; width: number; height: number }
  /** Battery pack: length, width, height, from its energy. */
  battery: { length: number; width: number; height: number }
  payloadG: number
  gimbal: boolean
  /** Gap between neighbouring propeller discs; negative means they overlap. */
  propClearanceM: number | null
  /** Motor to motor across the centre plus one propeller. */
  spanM: number
  /** Which values the user is currently overriding. */
  overridden: Set<keyof DesignParams>
}

const REFERENCE_ARM_MM = 350
const REFERENCE_BATTERY_MAH = 5000
const IN_TO_M = 0.0254
/** Packaged LiPo packs store roughly this much per litre. */
const PACK_WH_PER_LITRE = 400
/** Length : width : height of a typical flat pack. */
const PACK_SHAPE = { length: 3, width: 1, height: 0.8 }

type Json = Record<string, unknown>
const obj = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
const positive = (...values: unknown[]): number | null => {
  for (const value of values) if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  return null
}

const MULTIROTOR_LABEL: Record<number, string> = {
  2: 'Bicopter',
  3: 'Tricopter',
  6: 'Hexacopter',
  8: 'Octocopter',
}

function labelFor(kind: TopologyKind, rotorCount: number): string {
  if (kind === 'fixed_wing') return 'Fixed-wing'
  if (kind === 'hybrid') return 'VTOL hybrid'
  return MULTIROTOR_LABEL[rotorCount] ?? 'Quadcopter'
}

/**
 * Diameter and pitch in inches from a propeller name, by the same rules as the
 * API (agents/design_agent.py `_parse_prop_size`): "15x8E" is 15 × 8, "1045" is
 * 10 × 4.5 and "5045" is 5 × 4.5.
 */
export function parsePropeller(name: string): { diameterIn: number; pitchIn: number | null } | null {
  const cross = name.match(/(\d+(?:\.\d+)?)\s*[xX]\s*(\d+(?:\.\d+)?)?/)
  if (cross) return { diameterIn: parseFloat(cross[1]), pitchIn: cross[2] ? parseFloat(cross[2]) : null }
  const compact = name.match(/(\d{2})(\d{2})/)
  if (!compact) return null
  const lead = parseInt(compact[1], 10)
  return { diameterIn: lead >= 20 ? lead / 10 : lead, pitchIn: parseInt(compact[2], 10) / 10 }
}

function agentPropeller(tree: Json): { diameterIn: number; pitchIn: number | null } | null {
  const list = Array.isArray(tree.propulsion) ? tree.propulsion : Array.isArray(tree.motors) ? tree.motors : []
  const first = obj(list[0])
  const named = typeof first.propeller === 'string' ? parsePropeller(first.propeller) : null
  // Records resolved against the AircraftVerse corpus carry millimetres.
  const mm = positive(first.prop_diameter_mm)
  if (mm) return { diameterIn: mm / 1000 / IN_TO_M, pitchIn: named?.pitchIn ?? null }
  return named
}

export function resolveDesign(design: unknown, params: DesignParams): ResolvedDesign {
  const tree = obj(design)
  const frame = obj(tree.frame)
  const battery = obj(tree.battery)
  const payload = obj(tree.payload)
  const body = obj(frame.center_body ?? frame.body_dimensions)
  const base = resolveTopology(tree)

  const kind = params.airframe ?? base.kind
  const rotorCount = params.rotorCount ?? base.rotorCount
  const armLengthM = (params.armLengthMm ?? positive(frame.arm_length_mm) ?? REFERENCE_ARM_MM) / 1000

  // Without a named propeller, assume one in proportion to the arm.
  const agentProp = agentPropeller(tree)
  const propDiameterM = (params.propDiameterIn ?? agentProp?.diameterIn ?? (armLengthM * 0.72) / IN_TO_M) * IN_TO_M
  const propPitchM =
    params.propDiameterIn == null && agentProp?.pitchIn ? agentProp.pitchIn * IN_TO_M : propDiameterM * 0.45

  const batteryMah = params.batteryCapacityMah ?? positive(battery.capacity_mah, battery.capacityMah) ?? REFERENCE_BATTERY_MAH
  const wattHours = ((positive(battery.cells) ?? 4) * 3.7 * batteryMah) / 1000
  const unit = Math.cbrt(
    wattHours / PACK_WH_PER_LITRE / 1000 / (PACK_SHAPE.length * PACK_SHAPE.width * PACK_SHAPE.height),
  )

  // Motors sit evenly around the centre from three rotors up.
  const evenlySpaced = kind === 'multirotor' && rotorCount >= 3
  const motorGapM = 2 * armLengthM * Math.sin(Math.PI / rotorCount)

  return {
    kind,
    rotorCount,
    label: labelFor(kind, rotorCount),
    armLengthM,
    propDiameterM,
    propPitchM,
    body: {
      length: (positive(body.length, body.length_mm) ?? 180) / 1000,
      width: (positive(body.width, body.width_mm) ?? 120) / 1000,
      height: (positive(body.height, body.height_mm) ?? 45) / 1000,
    },
    battery: {
      length: unit * PACK_SHAPE.length,
      width: unit * PACK_SHAPE.width,
      height: unit * PACK_SHAPE.height,
    },
    payloadG: positive(payload.installed_weight_g, payload.mass_g) ?? 0,
    gimbal: payload.mount_type === 'gimbal',
    propClearanceM: evenlySpaced ? motorGapM - propDiameterM : null,
    spanM: 2 * armLengthM + propDiameterM,
    overridden: new Set((Object.keys(params) as (keyof DesignParams)[]).filter((key) => params[key] !== null)),
  }
}
