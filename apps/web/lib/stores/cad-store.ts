/**
 * CAD Explorer state: the pose being previewed, the assembly animation and how
 * the model is drawn. None of it changes the design; geometry overrides live in
 * design-params-store.
 */

import { create } from 'zustand'

export interface Attitude {
  roll: number
  pitch: number
  yaw: number
  gimbal: number
}

export const LEVEL: Attitude = { roll: 0, pitch: 0, yaw: 0, gimbal: 0 }

/** Degrees. Tilt stops at PX4's default limit in position mode (MPC_TILTMAX_AIR = 45). */
export const ATTITUDE_LIMITS: Record<keyof Attitude, { min: number; max: number; label: string }> = {
  roll: { min: -45, max: 45, label: 'roll' },
  pitch: { min: -45, max: 45, label: 'pitch' },
  yaw: { min: -180, max: 180, label: 'yaw' },
  gimbal: { min: -90, max: 30, label: 'gimbal_tilt' },
}

export const POSES: { id: string; attitude: Attitude }[] = [
  { id: 'level', attitude: LEVEL },
  { id: 'cruise', attitude: { roll: 0, pitch: -14, yaw: 0, gimbal: -10 } },
  { id: 'bank', attitude: { roll: 24, pitch: -8, yaw: 20, gimbal: 0 } },
  { id: 'brake', attitude: { roll: 0, pitch: 18, yaw: 0, gimbal: -20 } },
  { id: 'survey', attitude: { roll: 0, pitch: 0, yaw: 0, gimbal: -90 } },
]

export type RenderMode = 'solid' | 'wireframe' | 'xray'
export type PartId = 'frame' | 'arms' | 'motors' | 'propellers' | 'battery' | 'avionics' | 'payload' | 'gear'

interface CadStore {
  attitude: Attitude
  setAttitude: (change: Partial<Attitude>) => void
  exploded: number
  entryAnimation: boolean
  /** Bumped to play the assembly again. */
  introRun: number
  replayIntro: () => void
  spinning: boolean
  /** 1 is normal speed. */
  motionSpeed: number
  mode: RenderMode
  selected: PartId | null
  inspectorOpen: boolean
  partsOpen: boolean
}

export const useCadStore = create<CadStore>((set) => ({
  attitude: LEVEL,
  setAttitude: (change) => set((s) => ({ attitude: { ...s.attitude, ...change } })),
  exploded: 0,
  entryAnimation: true,
  introRun: 0,
  replayIntro: () => set((s) => ({ introRun: s.introRun + 1, exploded: 0 })),
  spinning: false,
  motionSpeed: 1,
  mode: 'solid',
  selected: null,
  inspectorOpen: true,
  partsOpen: false,
}))
