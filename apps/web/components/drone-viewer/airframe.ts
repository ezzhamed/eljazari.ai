/**
 * Airframe geometry: rotor layout and propeller blades. Pure, so it can be tested.
 *
 * Scene axes: +y up, +z towards the nose, and therefore −x to the right.
 */

import * as THREE from 'three'

export interface Rotor {
  /** Clockwise from the nose, radians. */
  bearing: number
  x: number
  z: number
  /** +1 turns counter-clockwise seen from above, −1 clockwise. */
  spin: 1 | -1
}

/**
 * Motor positions for a flat multirotor, matching the exported model
 * (apps/api/pipelines/json_to_urdf.py): no arm points straight ahead, and
 * neighbours turn in opposite directions.
 */
export function rotorLayout(count: number, armM: number): Rotor[] {
  const bearings =
    count === 3
      ? [Math.PI / 4, Math.PI, -Math.PI / 4]
      : Array.from({ length: count }, (_, i) => ((i + 0.5) * 2 * Math.PI) / count)
  return bearings.map((bearing, i) => ({
    bearing,
    x: -Math.sin(bearing) * armM,
    z: Math.cos(bearing) * armM,
    spin: i % 2 === 0 ? 1 : -1,
  }))
}

const STATIONS = 16
/** Chord as a fraction of the radius, from hub to tip. */
function chordAt(t: number): number {
  return 0.075 + 0.125 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.86)) ** 0.8 - 0.035 * t
}

/** One twisted blade along +x, from its real diameter and pitch. */
export function bladeGeometry(diameterM: number, pitchM: number, spin: 1 | -1): THREE.BufferGeometry {
  const radius = diameterM / 2
  const root = radius * 0.09
  // Closed section around the chord line: (along the chord, thickness).
  const section: [number, number][] = [
    [-0.5, 0], [-0.32, 0.42], [-0.05, 0.5], [0.25, 0.28], [0.5, 0], [0.2, -0.16], [-0.1, -0.24], [-0.35, -0.2],
  ]
  const positions: number[] = []
  const index: number[] = []
  for (let s = 0; s <= STATIONS; s++) {
    const t = s / STATIONS
    const r = root + (radius - root) * t
    // The tip is rounded rather than cut square.
    const chord = radius * chordAt(t) * (t > 0.92 ? Math.sqrt(Math.max(0.05, 1 - ((t - 0.92) / 0.08) ** 2)) : 1)
    const thickness = chord * (0.2 - 0.1 * t)
    const twist = Math.min(0.6, Math.atan(pitchM / (2 * Math.PI * r)))
    for (const [u, v] of section) {
      const along = u * chord * spin
      const up = v * thickness
      // The leading edge, on the side the blade moves towards, sits higher.
      positions.push(r, -along * spin * Math.sin(twist) + up, along * Math.cos(twist))
    }
  }
  const n = section.length
  for (let s = 0; s < STATIONS; s++) {
    for (let k = 0; k < n; k++) {
      const a = s * n + k
      const b = s * n + ((k + 1) % n)
      index.push(a, b, a + n, b, b + n, a + n)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

export interface PlateHole { x: number; y: number; r: number }

/** A flat plate with cut corners and lightening holes, lying in x–z with its thickness along +y. */
export function plateGeometry(width: number, length: number, thickness: number, holes: PlateHole[] = []): THREE.BufferGeometry {
  const w = width / 2
  const l = length / 2
  const c = Math.min(w, l) * 0.42
  const shape = new THREE.Shape()
  shape.moveTo(-w + c, -l)
  shape.lineTo(w - c, -l)
  shape.lineTo(w, -l + c)
  shape.lineTo(w, l - c)
  shape.lineTo(w - c, l)
  shape.lineTo(-w + c, l)
  shape.lineTo(-w, l - c)
  shape.lineTo(-w, -l + c)
  shape.closePath()
  for (const hole of holes) {
    const path = new THREE.Path()
    path.absarc(hole.x, hole.y, hole.r, 0, Math.PI * 2, true)
    shape.holes.push(path)
  }
  const bevel = thickness * 0.22
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - bevel * 2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 1,
    curveSegments: 20,
  })
  geometry.translate(0, 0, bevel)
  geometry.rotateX(-Math.PI / 2)
  return geometry
}
