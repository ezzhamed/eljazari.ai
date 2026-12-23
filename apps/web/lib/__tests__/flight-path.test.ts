import * as THREE from 'three'
import { act, renderHook, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useFlightPath } from '../hooks/useFlightPath'
import { useDroneStore } from '../stores/drone-store'

function recording(count: number, altitude = 15) {
  for (let i = 0; i < count; i++) {
    useDroneStore.getState().addTelemetry({ north_m: i * .1, east_m: 0, alt_m: altitude, timestamp_s: i * .1 } as any, false)
  }
}
beforeEach(() => { vi.useFakeTimers(); useDroneStore.getState().reset() })
afterEach(() => { cleanup(); vi.useRealTimers() })

it('applies playback speed relative to the same recording base rate', () => {
  recording(500)
  const { result, rerender } = renderHook(({ speed }) => useFlightPath(speed), { initialProps: { speed: 1 } })
  act(() => vi.advanceTimersByTime(50))
  expect(result.current.currentIndex).toBe(2)
  rerender({ speed: 2 })
  act(() => vi.advanceTimersByTime(50))
  expect(result.current.currentIndex).toBe(6)
  rerender({ speed: 4 })
  act(() => vi.advanceTimersByTime(50))
  expect(result.current.currentIndex).toBe(14)
})

it('frames a vertical-only flight within the viewing volume', () => {
  recording(2, 100)
  const { result } = renderHook(() => useFlightPath())
  expect(result.current.scaledPoints[0].y).toBeLessThanOrEqual(5)
  expect(result.current.waypointInfos[0].realAltitude_m).toBe(100)
})

it('resets safely if a recording is removed after seeking', () => {
  recording(30)
  const { result } = renderHook(() => useFlightPath())
  act(() => { result.current.pauseAnimation(); result.current.seekTo(25) })
  act(() => useDroneStore.getState().reset())
  expect(result.current.currentIndex).toBe(0)
  expect(result.current.scaledPoints).toHaveLength(0)
  expect(result.current.isAnimating).toBe(false)
})

const fly = (samples: object[]) => samples.forEach((sample) => useDroneStore.getState().addTelemetry(sample as any, false))
/** Where the nose points in the scene for a given rotation; the model's nose is +z. */
const nose = (rotation: THREE.Euler) => new THREE.Vector3(0, 0, 1).applyEuler(rotation)

it('puts east to the right of north, not mirrored', () => {
  fly([{ north_m: 0, east_m: 0, alt_m: 2 }, { north_m: 0, east_m: 4, alt_m: 2 }])
  const { result } = renderHook(() => useFlightPath())
  act(() => { result.current.pauseAnimation(); result.current.seekTo(1) })
  const north = new THREE.Vector3(1, 0, 0)
  const up = new THREE.Vector3(0, 1, 0)
  const right = north.clone().cross(up)
  expect(result.current.scaledPoints[1].dot(right)).toBeGreaterThan(0)
  expect(result.current.waypointInfos[1].realEast_m).toBe(4)
  expect(nose(result.current.droneRotation).dot(right)).toBeCloseTo(1)
})

it('keeps the last heading through a hover', () => {
  fly([{ north_m: 0, east_m: 0, alt_m: 2 }, { north_m: 0, east_m: 4, alt_m: 2 }, { north_m: 0, east_m: 4, alt_m: 2 }])
  const { result } = renderHook(() => useFlightPath())
  act(() => { result.current.pauseAnimation(); result.current.seekTo(2) })
  expect(nose(result.current.droneRotation).z).toBeCloseTo(1)
})

it('uses the recorded attitude when there is one', () => {
  // Flying north while facing west, nose down.
  fly([0, 1].map((i) => ({ north_m: i * 4, east_m: 0, alt_m: 2, yaw_deg: -90, pitch_deg: -10 })))
  const { result } = renderHook(() => useFlightPath())
  act(() => { result.current.pauseAnimation(); result.current.seekTo(1) })
  const direction = nose(result.current.droneRotation)
  expect(direction.z).toBeLessThan(-0.9)
  expect(direction.y).toBeLessThan(0)
})
