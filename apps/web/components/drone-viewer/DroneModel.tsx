'use client'

/**
 * The aircraft, built to scale from the resolved design.
 *
 * Every dimension that the design states (arms, propeller diameter and pitch,
 * centre body, battery energy, payload mass) sets real geometry. The rest —
 * motor cans, plates, landing gear — is generic hardware sized to fit, because
 * the design names those parts but does not dimension them.
 */

import { createContext, useContext, useEffect, useMemo, useRef, type MutableRefObject, type ReactNode } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import type { PartId, RenderMode } from '@/lib/stores/cad-store'
import { bladeGeometry, plateGeometry, rotorLayout, type Rotor } from './airframe'
import type { ResolvedDesign } from './resolve-design'

type Vec3 = [number, number, number]

export interface ModelMotion {
  /** Seconds into the assembly animation. */
  intro: number
  /** 0 assembled, 1 pulled apart. */
  exploded: number
  /** Propeller angle, radians. */
  propeller: number
  /** Camera tilt, degrees. */
  gimbal: number
}

export const ASSEMBLED = 99

interface ModelContext {
  motion: MutableRefObject<ModelMotion>
  mode: RenderMode
  selected: PartId | null
  onSelect?: (part: PartId) => void
}

const Model = createContext<ModelContext | null>(null)
const useModel = () => {
  const model = useContext(Model)
  if (!model) throw new Error('DroneModel parts must be inside DroneModel')
  return model
}

const FINISH = {
  shell: { color: '#c3c7cd', metalness: 0.35, roughness: 0.42 },
  shade: { color: '#8f959d', metalness: 0.55, roughness: 0.38 },
  steel: { color: '#a9aeb6', metalness: 0.95, roughness: 0.24 },
  dark: { color: '#15171b', metalness: 0.4, roughness: 0.5 },
  rubber: { color: '#0b0c0e', metalness: 0, roughness: 0.9 },
  glass: { color: '#05070d', metalness: 0.9, roughness: 0.08 },
  mark: { color: '#5aa6ff', metalness: 0.1, roughness: 0.5 },
} as const

function Finish({ of, part }: { of: keyof typeof FINISH; part: PartId }) {
  const { mode, selected } = useModel()
  const active = selected === part
  return (
    <meshStandardMaterial
      {...FINISH[of]}
      wireframe={mode === 'wireframe'}
      transparent={mode === 'xray'}
      opacity={mode === 'xray' ? (active ? 0.75 : 0.22) : 1}
      depthWrite={mode !== 'xray'}
      emissive={active ? '#2f7dff' : '#000000'}
      emissiveIntensity={active ? 0.45 : 0}
    />
  )
}

/** Seconds between parts, and for one part to settle. */
const STAGGER = 0.16
const SETTLE = 0.7

/** One piece of the assembly: flies in from `from`, moves by `apart` when exploded. */
function Part({ id, order, from, apart, position = [0, 0, 0], rotation, children }: {
  id: PartId
  order: number
  from: Vec3
  apart: Vec3
  position?: Vec3
  rotation?: Vec3
  children: ReactNode
}) {
  const { motion, onSelect } = useModel()
  const group = useRef<THREE.Group>(null)
  useFrame(() => {
    const g = group.current
    if (!g) return
    const { intro, exploded } = motion.current
    const t = THREE.MathUtils.clamp((intro - order * STAGGER) / SETTLE, 0, 1)
    const away = (1 - t) ** 3
    g.visible = t > 0
    g.position.set(
      position[0] + from[0] * away + apart[0] * exploded,
      position[1] + from[1] * away + apart[1] * exploded,
      position[2] + from[2] * away + apart[2] * exploded,
    )
  })
  const select = onSelect
    ? (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onSelect(id) }
    : undefined
  return <group ref={group} position={position} rotation={rotation} onClick={select}>{children}</group>
}

/** How long the assembly takes for a given rotor count. */
export function introLength(rotors: number): number {
  return (6 + rotors * 0.5 + 3) * STAGGER + SETTLE
}

function Propeller({ rotor, diameter, pitch, hub }: { rotor: Rotor; diameter: number; pitch: number; hub: number }) {
  const { motion } = useModel()
  const ref = useRef<THREE.Group>(null)
  const blade = useMemo(() => bladeGeometry(diameter, pitch, rotor.spin), [diameter, pitch, rotor.spin])
  useEffect(() => () => blade.dispose(), [blade])
  useFrame(() => {
    if (ref.current) ref.current.rotation.y = rotor.bearing + motion.current.propeller * rotor.spin
  })
  return (
    <group ref={ref}>
      {[0, Math.PI].map((turn) => (
        <mesh key={turn} geometry={blade} rotation={[0, turn, 0]} castShadow>
          <Finish of="dark" part="propellers" />
        </mesh>
      ))}
      <mesh castShadow>
        <cylinderGeometry args={[hub, hub, hub * 0.9, 24]} />
        <Finish of="dark" part="propellers" />
      </mesh>
      <mesh position={[0, hub * 0.8, 0]} castShadow>
        <cylinderGeometry args={[hub * 0.34, hub * 0.55, hub * 0.9, 20]} />
        <Finish of="steel" part="propellers" />
      </mesh>
    </group>
  )
}

function Multirotor({ design }: { design: ResolvedDesign }) {
  const { armLengthM: arm, propDiameterM: prop, body, battery, payloadG, gimbal } = design
  const rotors = useMemo(() => rotorLayout(design.rotorCount, arm), [design.rotorCount, arm])
  const { motion } = useModel()

  const plate = 0.003
  const beam = THREE.MathUtils.clamp(arm * 0.072, 0.012, 0.034)
  const can = THREE.MathUtils.clamp(prop * 0.055, 0.009, 0.03)
  const canHeight = can * 1.15
  const inner = Math.min(body.width, body.length) * 0.3
  const beamLength = arm - inner + can * 0.4
  // Sensor or camera block of about 1.4 g/cm³.
  const load = payloadG > 0 ? THREE.MathUtils.clamp(Math.cbrt(payloadG / 1.4) / 100, 0.026, 0.14) : 0
  const slung = load ? load * (gimbal ? 1.55 : 1.05) : 0
  const gearDrop = Math.max(body.height * 0.6, slung + 0.03, 0.05)
  const deck = body.height / 2
  const gearX = body.width * 0.5 + gearDrop * 0.28
  const gearLength = Math.max(body.length * 0.95, 0.12)
  const reach = arm + prop

  const holes = useMemo(() => {
    const r = Math.min(body.width, body.length) * 0.075
    return [
      { x: 0, y: body.length * 0.3, r },
      { x: 0, y: -body.length * 0.3, r },
      { x: body.width * 0.28, y: 0, r: r * 1.35 },
      { x: -body.width * 0.28, y: 0, r: r * 1.35 },
    ]
  }, [body.width, body.length])
  const lower = useMemo(() => plateGeometry(body.width, body.length, plate, holes), [body.width, body.length, holes])
  const upper = useMemo(() => plateGeometry(body.width * 0.94, body.length * 0.94, plate, holes), [body.width, body.length, holes])
  useEffect(() => () => { lower.dispose(); upper.dispose() }, [lower, upper])

  const tilt = useRef<THREE.Group>(null)
  useFrame(() => {
    if (tilt.current) tilt.current.rotation.x = THREE.MathUtils.degToRad(-motion.current.gimbal)
  })

  const last = 6 + rotors.length * 0.5
  const posts: [number, number][] = [[1, 1], [-1, 1], [1, -1], [-1, -1]]

  return (
    <group>
      {/* Lower plate, standoffs and the electronics stack */}
      <Part id="frame" order={0} from={[0, -reach * 0.6, 0]} apart={[0, -reach * 0.1, 0]}>
        <mesh geometry={lower} position={[0, -deck, 0]} castShadow receiveShadow><Finish of="shell" part="frame" /></mesh>
        {posts.map(([sx, sz]) => (
          <mesh key={`${sx}${sz}`} position={[sx * body.width * 0.3, 0, sz * body.length * 0.36]} castShadow>
            <cylinderGeometry args={[0.0032, 0.0032, body.height - plate, 12]} />
            <Finish of="steel" part="frame" />
          </mesh>
        ))}
      </Part>
      <Part id="avionics" order={1.5} from={[0, reach * 0.5, 0]} apart={[0, reach * 0.12, 0]}>
        {[-0.28, 0.02, 0.3].map((level, i) => (
          <RoundedBox key={level} args={[0.038 + i * 0.004, body.height * 0.16, 0.038 + i * 0.004]} radius={0.0015}
            position={[0, level * body.height, 0]} castShadow>
            <Finish of={i === 1 ? 'shade' : 'dark'} part="avionics" />
          </RoundedBox>
        ))}
      </Part>

      {/* Arms */}
      {rotors.map((rotor, i) => (
        <group key={i} rotation={[0, -rotor.bearing, 0]}>
          <Part id="arms" order={2 + i * 0.5} from={[0, 0, reach * 0.9]} apart={[0, 0, arm * 0.22]}>
            <RoundedBox args={[beam, beam * 0.72, beamLength]} radius={beam * 0.12} position={[0, 0, inner + beamLength / 2]} castShadow receiveShadow>
              <Finish of="shell" part="arms" />
            </RoundedBox>
            {/* Slots along the beam, and the clamps at both ends */}
            {[0.24, 0.42, 0.6].map((at) => (
              <RoundedBox key={at} args={[beam * 0.4, beam * 0.76, beamLength * 0.11]} radius={beam * 0.12} position={[0, 0, inner + beamLength * at]}>
                <Finish of="dark" part="arms" />
              </RoundedBox>
            ))}
            <RoundedBox args={[beam * 1.35, body.height * 0.62, beam * 1.7]} radius={beam * 0.14} position={[0, 0, inner + beam * 0.6]} castShadow>
              <Finish of="dark" part="arms" />
            </RoundedBox>
            <RoundedBox args={[beam * 1.18, beam * 0.86, beam * 1.1]} radius={beam * 0.12} position={[0, 0, arm - can * 1.9]} castShadow>
              <Finish of="shade" part="arms" />
            </RoundedBox>
            <mesh position={[0, 0, arm]} castShadow>
              <cylinderGeometry args={[can * 1.28, can * 1.28, beam * 0.72, 32]} />
              <Finish of="shell" part="arms" />
            </mesh>
          </Part>
        </group>
      ))}

      {/* Motors and propellers */}
      {rotors.map((rotor, i) => (
        <group key={i} position={[rotor.x, beam * 0.36, rotor.z]}>
          <Part id="motors" order={3.5 + i * 0.5} from={[0, reach * 0.45, 0]} apart={[rotor.x * 0.22, reach * 0.09, rotor.z * 0.22]}>
            <mesh position={[0, canHeight * 0.14, 0]} castShadow>
              <cylinderGeometry args={[can * 0.92, can, canHeight * 0.28, 32]} />
              <Finish of="dark" part="motors" />
            </mesh>
            <mesh position={[0, canHeight * 0.58, 0]} castShadow>
              <cylinderGeometry args={[can, can, canHeight * 0.52, 40]} />
              <Finish of="steel" part="motors" />
            </mesh>
            <mesh position={[0, canHeight * 0.92, 0]} castShadow>
              <cylinderGeometry args={[can * 0.62, can * 0.98, canHeight * 0.16, 40]} />
              <Finish of="shade" part="motors" />
            </mesh>
            <mesh position={[0, canHeight * 1.12, 0]}>
              <cylinderGeometry args={[can * 0.16, can * 0.16, canHeight * 0.3, 14]} />
              <Finish of="steel" part="motors" />
            </mesh>
          </Part>
          <Part id="propellers" order={4.5 + i * 0.5} position={[0, canHeight * 1.2, 0]} from={[0, reach * 0.6, 0]}
            apart={[rotor.x * 0.22, reach * 0.24, rotor.z * 0.22]}>
            <Propeller rotor={rotor} diameter={prop} pitch={design.propPitchM} hub={can * 0.55} />
          </Part>
        </group>
      ))}

      {/* Upper plate, battery and GPS */}
      <Part id="frame" order={last - 2} from={[0, reach * 0.55, 0]} apart={[0, reach * 0.24, 0]}>
        <mesh geometry={upper} position={[0, deck - plate, 0]} castShadow receiveShadow><Finish of="shell" part="frame" /></mesh>
      </Part>
      <Part id="battery" order={last - 1} position={[0, deck + battery.height / 2 + 0.001, 0]} from={[0, reach * 0.7, 0]} apart={[0, reach * 0.42, 0]}>
        <RoundedBox args={[battery.width, battery.height, battery.length]} radius={battery.height * 0.1} castShadow>
          <Finish of="dark" part="battery" />
        </RoundedBox>
        {[-0.28, 0.28].map((at) => (
          <RoundedBox key={at} args={[battery.width * 1.05, battery.height * 1.04, battery.length * 0.085]} radius={0.001} position={[0, 0, at * battery.length]}>
            <Finish of="shade" part="battery" />
          </RoundedBox>
        ))}
        <mesh position={[0, battery.height * 0.505, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[battery.width * 0.55, battery.length * 0.3]} />
          <Finish of="mark" part="battery" />
        </mesh>
      </Part>
      <Part id="avionics" order={last} position={[0, deck, -body.length * 0.5 - 0.014]} from={[0, reach * 0.7, 0]} apart={[0, reach * 0.3, -reach * 0.12]}>
        <mesh position={[0, 0.02, 0]}><cylinderGeometry args={[0.0022, 0.0022, 0.046, 10]} /><Finish of="steel" part="avionics" /></mesh>
        <mesh position={[0, -0.002, 0.012]}><boxGeometry args={[0.014, 0.003, 0.034]} /><Finish of="shade" part="avionics" /></mesh>
        <mesh position={[0, 0.046, 0]} castShadow><cylinderGeometry args={[0.019, 0.021, 0.011, 36]} /><Finish of="shell" part="avionics" /></mesh>
      </Part>

      {/* Payload */}
      {load > 0 && (
        <Part id="payload" order={last + 1} position={[0, -deck, gimbal ? body.length * 0.3 : 0]} from={[0, -reach * 0.5, reach * 0.3]} apart={[0, -reach * 0.16, 0]}>
          {gimbal ? (
            <>
              <mesh position={[0, -load * 0.09, 0]} castShadow><cylinderGeometry args={[load * 0.36, load * 0.36, load * 0.18, 32]} /><Finish of="shade" part="payload" /></mesh>
              <RoundedBox args={[load * 1.5, load * 0.12, load * 0.3]} radius={load * 0.04} position={[0, -load * 0.24, 0]} castShadow><Finish of="shell" part="payload" /></RoundedBox>
              {[1, -1].map((side) => (
                <RoundedBox key={side} args={[load * 0.12, load * 0.82, load * 0.3]} radius={load * 0.04} position={[side * load * 0.69, -load * 0.58, 0]} castShadow>
                  <Finish of="shell" part="payload" />
                </RoundedBox>
              ))}
              <group ref={tilt} position={[0, -load * 0.82, 0]}>
                <RoundedBox args={[load * 1.14, load * 0.92, load]} radius={load * 0.09} castShadow><Finish of="dark" part="payload" /></RoundedBox>
                <mesh position={[0, 0, load * 0.6]} rotation={[Math.PI / 2, 0, 0]} castShadow><cylinderGeometry args={[load * 0.3, load * 0.33, load * 0.34, 36]} /><Finish of="shade" part="payload" /></mesh>
                <mesh position={[0, 0, load * 0.775]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[load * 0.23, load * 0.23, load * 0.01, 36]} /><Finish of="glass" part="payload" /></mesh>
              </group>
            </>
          ) : (
            <>
              <RoundedBox args={[load, load * 0.9, load * 1.2]} radius={load * 0.06} position={[0, -load * 0.5, 0]} castShadow><Finish of="dark" part="payload" /></RoundedBox>
              <RoundedBox args={[load * 1.06, load * 0.1, load * 1.26]} radius={load * 0.03} position={[0, -load * 0.08, 0]} castShadow><Finish of="shade" part="payload" /></RoundedBox>
            </>
          )}
        </Part>
      )}

      {/* Landing gear */}
      {[1, -1].map((side) => (
        <Part key={side} id="gear" order={1 + (side < 0 ? 0.4 : 0)} from={[side * reach * 0.5, -reach * 0.4, 0]} apart={[side * reach * 0.12, -reach * 0.2, 0]}>
          {[0.3, -0.3].map((at) => (
            <Strut key={at} from={[side * body.width * 0.36, -deck, at * body.length]} to={[side * gearX, -deck - gearDrop, at * gearLength]} />
          ))}
          <mesh position={[side * gearX, -deck - gearDrop, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <capsuleGeometry args={[0.0052, gearLength, 6, 14]} />
            <Finish of="dark" part="gear" />
          </mesh>
          {[0.42, -0.42].map((at) => (
            <mesh key={at} position={[side * gearX, -deck - gearDrop, at * gearLength]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.0075, 0.0075, 0.02, 16]} />
              <Finish of="rubber" part="gear" />
            </mesh>
          ))}
        </Part>
      ))}
    </group>
  )
}

/** Height of the aircraft's centre above the ground when it stands on its gear. */
export function standingHeight(design: ResolvedDesign): number {
  if (design.kind !== 'multirotor') return design.armLengthM * 0.35
  const load = design.payloadG > 0 ? THREE.MathUtils.clamp(Math.cbrt(design.payloadG / 1.4) / 100, 0.026, 0.14) : 0
  const slung = load * (design.gimbal ? 1.55 : 1.05)
  return design.body.height / 2 + Math.max(design.body.height * 0.6, slung + 0.03, 0.05) + 0.0075
}

function Strut({ from, to }: { from: Vec3; to: Vec3 }) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const along = b.clone().sub(a)
    return {
      position: a.clone().add(b).multiplyScalar(0.5),
      quaternion: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize()),
      length: along.length(),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...from, ...to])
  return (
    <mesh position={position} quaternion={quaternion} castShadow>
      <cylinderGeometry args={[0.0042, 0.0042, length, 14]} />
      <Finish of="shell" part="gear" />
    </mesh>
  )
}

/**
 * A winged airframe. The pipeline refuses to build these, so this only has to
 * show what was asked for, not to detail it.
 */
function Winged({ design }: { design: ResolvedDesign }) {
  const s = design.armLengthM / 0.35
  const nose: Rotor = { bearing: 0, x: 0, z: 0, spin: 1 }
  return (
    <group>
      <Part id="frame" order={0} from={[0, 0, -s]} apart={[0, 0, 0]}>
        <RoundedBox args={[0.08 * s, 0.08 * s, 0.95 * s]} radius={0.02 * s} castShadow><Finish of="shell" part="frame" /></RoundedBox>
        <mesh position={[0, 0.1 * s, -0.42 * s]} castShadow><boxGeometry args={[0.012 * s, 0.18 * s, 0.14 * s]} /><Finish of="shade" part="frame" /></mesh>
      </Part>
      <Part id="arms" order={1} from={[s, 0, 0]} apart={[0, 0.12 * s, 0]}>
        <RoundedBox args={[1.7 * s, 0.022 * s, 0.26 * s]} radius={0.008 * s} position={[0, 0.02 * s, 0.06 * s]} castShadow><Finish of="shell" part="arms" /></RoundedBox>
        <RoundedBox args={[0.62 * s, 0.014 * s, 0.14 * s]} radius={0.006 * s} position={[0, 0.02 * s, -0.42 * s]} castShadow><Finish of="shell" part="arms" /></RoundedBox>
      </Part>
      <Part id="battery" order={2} from={[0, -s, 0]} apart={[0, -0.2 * s, 0]} position={[0, -0.05 * s, 0.1 * s]}>
        <RoundedBox args={[0.06 * s, 0.03 * s, 0.3 * s]} radius={0.004 * s} castShadow><Finish of="dark" part="battery" /></RoundedBox>
      </Part>
      <group position={[0, 0, 0.5 * s]} rotation={[Math.PI / 2, 0, 0]}>
        <Part id="propellers" order={3} from={[0, s, 0]} apart={[0, 0.2 * s, 0]}>
          <Propeller rotor={nose} diameter={design.propDiameterM} pitch={design.propPitchM} hub={0.02 * s} />
        </Part>
      </group>
      {design.kind === 'hybrid' && rotorLayout(4, 0.6 * s).map((rotor, i) => (
        <Part key={i} id="motors" order={3 + i * 0.5} position={[rotor.x, 0.04 * s, rotor.z * 0.7]} from={[0, s, 0]} apart={[0, 0.25 * s, 0]}>
          <mesh castShadow><cylinderGeometry args={[0.022 * s, 0.022 * s, 0.04 * s, 28]} /><Finish of="steel" part="motors" /></mesh>
          <group position={[0, 0.035 * s, 0]}><Propeller rotor={rotor} diameter={0.34 * s} pitch={0.15 * s} hub={0.012 * s} /></group>
        </Part>
      ))}
    </group>
  )
}

export function DroneModel({ design, motion, mode = 'solid', selected = null, onSelect }: {
  design: ResolvedDesign
} & Partial<Omit<ModelContext, 'motion'>> & { motion?: MutableRefObject<ModelMotion> }) {
  const still = useRef<ModelMotion>({ intro: ASSEMBLED, exploded: 0, propeller: 0, gimbal: 0 })
  const value = useMemo(
    () => ({ motion: motion ?? still, mode, selected, onSelect }),
    [motion, mode, selected, onSelect],
  )
  return (
    <Model.Provider value={value}>
      {design.kind === 'multirotor' ? <Multirotor design={design} /> : <Winged design={design} />}
    </Model.Provider>
  )
}
