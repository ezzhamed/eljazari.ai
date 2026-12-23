'use client'

/**
 * The 3D stage: the aircraft on a studio floor, with orbit controls.
 *
 * Draws on demand — an idle model costs no GPU time — and loads nothing from
 * the network, so it works offline (the old environment map came from a CDN).
 */

import { Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, GizmoHelper, GizmoViewport, Lightformer, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { useDroneStore } from '@/lib/stores/drone-store'
import { EMPTY_PARAMS, useDesignParamsStore } from '@/lib/stores/design-params-store'
import { useCadStore } from '@/lib/stores/cad-store'
import { cn } from '@/lib/utils'
import { ASSEMBLED, DroneModel, introLength, standingHeight, type ModelMotion } from './DroneModel'
import { resolveDesign, type ResolvedDesign } from './resolve-design'

/** Scene to canvas PNG; null until the canvas exists. */
let capture: (() => string) | null = null
export function captureModel(): string | null {
  return capture?.() ?? null
}

/** Propeller speed on screen, rad/s at 1×. Slow enough to see the blades. */
const PROP_RATE = 16

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function Stage({ design, still }: { design: ResolvedDesign; still: boolean }) {
  const { gl, scene, camera, invalidate } = useThree()
  const introRun = useCadStore((s) => s.introRun)
  const mode = useCadStore((s) => s.mode)
  const selected = useCadStore((s) => s.selected)
  const spinning = useCadStore((s) => s.spinning)
  const attitude = useCadStore((s) => s.attitude)
  const exploded = useCadStore((s) => s.exploded)
  const body = useRef<THREE.Group>(null)
  const motion = useRef<ModelMotion>({
    intro: still || !useCadStore.getState().entryAnimation || reducedMotion() ? ASSEMBLED : 0,
    exploded: 0,
    propeller: 0,
    gimbal: 0,
  })
  const played = useRef(introRun)

  useEffect(() => {
    if (played.current === introRun) return
    played.current = introRun
    motion.current.intro = 0
    invalidate()
  }, [introRun, invalidate])
  useEffect(() => invalidate(), [attitude, exploded, spinning, invalidate])

  useEffect(() => {
    if (still) return
    const shoot = () => {
      gl.render(scene, camera)
      return gl.domElement.toDataURL('image/png')
    }
    capture = shoot
    return () => { if (capture === shoot) capture = null }
  }, [gl, scene, camera, still])

  const ground = standingHeight(design)
  const total = introLength(design.rotorCount)

  useFrame((_, frame) => {
    const group = body.current
    if (!group) return
    // The first frame after an idle spell carries the whole idle time.
    const dt = Math.min(frame, 0.05)
    const { motionSpeed } = useCadStore.getState()
    const m = motion.current
    let moving = false
    if (m.intro < total) {
      m.intro += dt * motionSpeed
      moving = true
    }
    if (spinning) {
      m.propeller += dt * PROP_RATE * motionSpeed
      moving = true
    }
    // Ease towards the asked pose, like a joint moving to its target.
    const ease = 1 - Math.exp(-dt * 7 * motionSpeed)
    const step = (from: number, to: number) => {
      if (Math.abs(to - from) < 1e-4) return to
      moving = true
      return from + (to - from) * ease
    }
    m.exploded = step(m.exploded, still ? 0 : exploded)
    m.gimbal = step(m.gimbal, still ? 0 : attitude.gimbal)
    const rad = THREE.MathUtils.degToRad
    const r = group.rotation
    // Nose is +z and right is −x: pitch up is −x, roll right is +z, yaw right is −y.
    r.set(
      step(r.x, still ? 0 : -rad(attitude.pitch)),
      step(r.y, still ? 0 : -rad(attitude.yaw)),
      step(r.z, still ? 0 : rad(attitude.roll)),
      'YXZ',
    )
    // Lift off the floor by as much as the tilt would push an arm into it.
    const tilt = Math.max(Math.abs(Math.sin(r.x)), Math.abs(Math.sin(r.z)))
    group.position.y = ground + tilt * design.armLengthM * 1.15 + m.exploded * design.spanM * 0.22
    if (moving) invalidate()
  })

  return (
    <group ref={body} position={[0, ground, 0]}>
      <DroneModel
        design={design}
        motion={motion}
        mode={still ? 'solid' : mode}
        selected={still ? null : selected}
        onSelect={still ? undefined : (part) => useCadStore.setState({ selected: part })}
      />
    </group>
  )
}

function Lights({ span }: { span: number }) {
  const reach = span * 1.6
  const key = useRef<THREE.DirectionalLight>(null)
  useEffect(() => {
    key.current?.shadow.camera.updateProjectionMatrix()
  }, [reach])
  return (
    <>
      <ambientLight intensity={0.25} />
      <directionalLight
        ref={key}
        position={[-span * 1.6, span * 2.6, span * 1.1]}
        intensity={2.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.002}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-near={0.01}
        shadow-camera-far={span * 8}
      />
      <directionalLight position={[span * 2, span, -span * 2]} intensity={0.7} color="#7fa2ff" />
      <Environment resolution={128} frames={1}>
        <Lightformer intensity={2.2} position={[0, 4, 2]} rotation={[-Math.PI / 2, 0, 0]} scale={[6, 4, 1]} />
        <Lightformer intensity={1.3} position={[-4, 1.5, 1]} rotation={[0, Math.PI / 2, 0]} scale={[4, 2, 1]} />
        <Lightformer intensity={0.9} color="#8fb0ff" position={[4, 1, -2]} rotation={[0, -Math.PI / 2, 0]} scale={[4, 3, 1]} />
      </Environment>
    </>
  )
}

/** Puts the camera where the whole aircraft fits, whenever a different design arrives. */
function Framing({ span, height }: { span: number; height: number }) {
  const { camera, controls, size, invalidate } = useThree()
  const narrow = size.width / Math.max(1, size.height) < 1
  useEffect(() => {
    const distance = span * (narrow ? 2.5 : 1.55)
    camera.position.set(distance * 0.62, height + distance * 0.42, distance * 0.78)
    camera.near = span / 100
    camera.far = span * 40
    camera.updateProjectionMatrix()
    camera.lookAt(0, height, 0)
    const orbit = controls as unknown as { target: THREE.Vector3; update: () => void } | null
    orbit?.target.set(0, height, 0)
    orbit?.update()
    invalidate()
  }, [camera, controls, span, height, narrow, invalidate])
  return null
}

export function useResolvedDesign(): { design: ResolvedDesign; baseline: ResolvedDesign; hasDesign: boolean } {
  const tree = useDroneStore((s) => s.design?.design_tree)
  const params = useDesignParamsStore((s) => s.params)
  const design = useMemo(() => resolveDesign(tree, params), [tree, params])
  const baseline = useMemo(() => resolveDesign(tree, EMPTY_PARAMS), [tree])
  return { design, baseline, hasDesign: Boolean(tree) }
}

export default function DroneViewer({ className, still = false }: {
  className?: string
  /** A plain preview: no pose, animation or part selection. */
  still?: boolean
}) {
  const { design, baseline } = useResolvedDesign()
  const shown = still ? baseline : design
  // Framed for the agent's design, so changing a dimension visibly changes the
  // model instead of only moving the camera.
  const span = baseline.spanM
  const height = standingHeight(baseline)
  const clear = useCallback(() => { if (!still) useCadStore.setState({ selected: null }) }, [still])

  return (
    <div className={cn('cad-stage relative h-full w-full overflow-hidden', className)} role="img" aria-label={`3D model of the ${shown.label.toLowerCase()}`}>
      <Canvas
        shadows
        frameloop="demand"
        dpr={[1, 1.75]}
        camera={{ fov: 34, position: [1, 1, 1] }}
        gl={{ antialias: true, alpha: true }}
        onPointerMissed={clear}
      >
        <Suspense fallback={null}>
          <Lights span={span} />
          <Stage design={shown} still={still} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[span * 14, span * 14]} />
            <shadowMaterial transparent opacity={0.5} color="#02040a" />
          </mesh>
        </Suspense>
        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.12}
          minDistance={span * 0.35}
          maxDistance={span * 5}
          maxPolarAngle={Math.PI * 0.52}
        />
        <Framing span={span} height={height} />
        {!still && (
          <GizmoHelper alignment="bottom-right" margin={[62, 62]}>
            {/* Labelled with the exported model's axes: x forward, y left, z up. */}
            <GizmoViewport axisColors={['#4ccf7a', '#5b7cff', '#ff5c6c']} labels={['Y', 'Z', 'X']} labelColor="#0a0d14" />
          </GizmoHelper>
        )}
      </Canvas>
    </div>
  )
}
