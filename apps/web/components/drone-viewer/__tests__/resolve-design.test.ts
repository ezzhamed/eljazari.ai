/**
 * Tests for resolve-design.ts — the merge of the Design agent's tree with the
 * user's live parameter overrides.
 *
 * This is the layer the 3D mesh reads, so a mistake here shows up as a model
 * that silently disagrees with the numbers on screen.
 */

import { describe, expect, it } from 'vitest'
import { EMPTY_PARAMS, type DesignParams } from '@/lib/stores/design-params-store'
import { rotorLayout } from '../airframe'
import { parsePropeller, resolveDesign } from '../resolve-design'

const IN_TO_M = 0.0254

const agentTree = {
  topology: 'quadcopter',
  frame: { type: 'X', arm_length_mm: 360 },
  battery: { capacity_mah: 5200, cells: 4 },
  propulsion: [{ motor: 'x', propeller: '1045' }, {}, {}, {}],
}

function params(overrides: Partial<DesignParams> = {}): DesignParams {
  return { ...EMPTY_PARAMS, ...overrides }
}

describe('following the agent', () => {
  it('uses the agent design when nothing is overridden', () => {
    const r = resolveDesign(agentTree, params())

    expect(r.kind).toBe('multirotor')
    expect(r.rotorCount).toBe(4)
    expect(r.label).toBe('Quadcopter')
    expect(r.armLengthM).toBeCloseTo(0.36)
    expect(r.overridden.size).toBe(0)
  })

  it('falls back to reference values with no design at all', () => {
    const r = resolveDesign(null, params())

    expect(r.armLengthM).toBeCloseTo(0.35)
    expect(r.rotorCount).toBe(4)
    expect(r.battery.length).toBeGreaterThan(0)
  })
})

describe('overrides', () => {
  it('replaces only the overridden value', () => {
    const r = resolveDesign(agentTree, params({ armLengthMm: 500 }))

    expect(r.armLengthM).toBeCloseTo(0.5)
    expect(r.rotorCount).toBe(4) // still the agent's
    expect([...r.overridden]).toEqual(['armLengthMm'])
  })

  it('relabels when the rotor count changes', () => {
    expect(resolveDesign(agentTree, params({ rotorCount: 6 })).label).toBe('Hexacopter')
    expect(resolveDesign(agentTree, params({ rotorCount: 8 })).label).toBe('Octocopter')
  })

  it('switches airframe kind', () => {
    const r = resolveDesign(agentTree, params({ airframe: 'hybrid' }))

    expect(r.kind).toBe('hybrid')
    expect(r.label).toBe('VTOL hybrid')
  })

  it('tracks every overridden key', () => {
    const r = resolveDesign(
      agentTree,
      params({ airframe: 'hybrid', rotorCount: 6, armLengthMm: 400 }),
    )

    expect(r.overridden.size).toBe(3)
  })
})

describe('propeller diameter', () => {
  it('reports the diameter it is given, in metres', () => {
    // Regression: the mesh once took this as a radius, so a 10 in prop
    // rendered 5 in wide and the panel's number disagreed with the model.
    const r = resolveDesign(agentTree, params({ propDiameterIn: 10 }))

    expect(r.propDiameterM).toBeCloseTo(10 * IN_TO_M)
  })

  it('derives a sane default from arm length when the design has none', () => {
    const bare = { frame: { arm_length_mm: 360 } }
    const r = resolveDesign(bare, params())

    // Matches the span the mesh used before propeller size was adjustable.
    expect(r.propDiameterM).toBeCloseTo(0.36 * 0.72)
    expect(r.propDiameterM / IN_TO_M).toBeGreaterThan(9)
    expect(r.propDiameterM / IN_TO_M).toBeLessThan(11)
  })

  it('reads a millimetre diameter resolved from the AircraftVerse corpus', () => {
    const tree = {
      ...agentTree,
      propulsion: [{ motor: 'kde', propeller: 'apc_15x8E', prop_diameter_mm: 381 }],
    }

    expect(resolveDesign(tree, params()).propDiameterM).toBeCloseTo(0.381, 3)
  })

  it('reads compact propeller codes the way the API does', () => {
    // "5045" is a 5 in propeller. It used to be drawn 50 in across.
    expect(parsePropeller('5045')).toEqual({ diameterIn: 5, pitchIn: 4.5 })
    expect(parsePropeller('1045')).toEqual({ diameterIn: 10, pitchIn: 4.5 })
    expect(parsePropeller('1555')).toEqual({ diameterIn: 15, pitchIn: 5.5 })
    expect(parsePropeller('apc_15x8E')).toEqual({ diameterIn: 15, pitchIn: 8 })
    const tree = { ...agentTree, propulsion: [{ propeller: '5045' }] }
    expect(resolveDesign(tree, params()).propDiameterM).toBeCloseTo(0.127)
  })

  it('parses a cross-notation propeller name', () => {
    const tree = { ...agentTree, propulsion: [{ propeller: '15x8E' }] }

    expect(resolveDesign(tree, params()).propDiameterM / IN_TO_M).toBeCloseTo(15)
  })
})

describe('battery pack', () => {
  it('has the volume its energy needs', () => {
    // A 4S 5000 mAh pack is close to 138 × 43 × 35 mm.
    const { battery } = resolveDesign({ battery: { cells: 4, capacity_mah: 5000 } }, params())
    expect(battery.length).toBeGreaterThan(0.11)
    expect(battery.length).toBeLessThan(0.15)
    expect(battery.width).toBeGreaterThan(0.035)
    expect(battery.width).toBeLessThan(0.05)
  })

  it('grows with the cube root of capacity, and with cell count', () => {
    const base = resolveDesign(agentTree, params({ batteryCapacityMah: 2000 })).battery.length
    expect(resolveDesign(agentTree, params({ batteryCapacityMah: 16000 })).battery.length / base).toBeCloseTo(2)
    const sixCell = resolveDesign({ ...agentTree, battery: { capacity_mah: 2000, cells: 6 } }, params())
    expect(sixCell.battery.length).toBeGreaterThan(base)
  })
})

describe('propeller clearance', () => {
  it('is the gap between neighbouring discs', () => {
    // 360 mm arms put quad motors 509 mm apart; 10 in propellers are 254 mm.
    expect(resolveDesign(agentTree, params()).propClearanceM).toBeCloseTo(0.255, 3)
  })

  it('goes negative when the discs overlap', () => {
    expect(resolveDesign(agentTree, params({ armLengthMm: 150 })).propClearanceM).toBeLessThan(0)
  })
})

describe('rotor layout', () => {
  it.each([4, 6, 8])('spaces %i motors evenly, none straight ahead, neighbours counter-rotating', (n) => {
    const rotors = rotorLayout(n, 0.5)
    rotors.forEach((rotor, i) => {
      const next = rotors[(i + 1) % n]
      expect(Math.hypot(rotor.x, rotor.z)).toBeCloseTo(0.5)
      expect(Math.hypot(next.x - rotor.x, next.z - rotor.z)).toBeCloseTo(2 * 0.5 * Math.sin(Math.PI / n))
      expect(rotor.spin).toBe(-next.spin)
      expect(Math.abs(rotor.x)).toBeGreaterThan(0.01)
    })
  })
})
