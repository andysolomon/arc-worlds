import { describe, expect, it } from 'vitest'
import { DEFAULT_PARAMS } from '../../lib/params'
import type { PlanetParams, PresetKey } from '../types'
import { henyey, lightFor, rowElevation, SKY_H, SKY_W } from './atmosphere'
import { sideways } from './scene'
import { siteFor, type RGB } from './site'
import { buildGround, EYE, RINGS, SECTOR_STEPS, SECTORS, sunAt } from './terrain'

const site = (preset: PresetKey, extra: Partial<PlanetParams> = {}) =>
  siteFor({ ...DEFAULT_PARAMS, seed: 7, preset, texture: null, strokes: [], ...extra })
const NOON = Math.asin(sunAt(0.5)[1])

/** Sky radiance at an elevation, looking toward the sun or away from it. */
function skyAt(preset: PresetKey, sun: number, elevation: number, side: 'sunward' | 'away'): RGB {
  const s = site(preset)
  const { table } = lightFor(s, sun)
  let row = 0
  while (rowElevation(row + 1) < elevation) row++
  const x = side === 'sunward' ? 0 : SKY_W - 1
  const at = (row * SKY_W + x) * 4
  const nu = (side === 'sunward' ? 1 : -1) * Math.cos(elevation) * Math.cos(sun) + Math.sin(elevation) * Math.sin(sun)
  return [0, 1, 2].map(
    (c) => table[at + c] + table[at + c + SKY_W * SKY_H * 4] * henyey(nu, s.air!.g[c]),
  ) as RGB
}

describe('landing sites', () => {
  it('has nowhere to stand on a gas giant', () => {
    expect(() => site('jupiter')).toThrow(/no surface/)
  })

  it('gives air only to worlds that hold some', () => {
    for (const preset of ['luna', 'mercury', 'io', 'europa', 'ganymede', 'enceladus'] as const) {
      expect(site(preset).air, preset).toBeNull()
    }
    expect(site('mars').air).not.toBeNull()
    expect(site('titan').air?.veil).toBeDefined()
  })

  it('grows grass where it is mild and leaves it off a frozen world', () => {
    expect(site('temperate').grass).toBeGreaterThan(0.5)
    expect(site('temperate', { climate: { meanSurfaceTemperatureK: 220, vegetationPotential: 1 } as PlanetParams['climate'] }).grass).toBe(0)
  })

  it('changes key with anything that changes the ground, and nothing else', () => {
    expect(site('mars', { lightAz: 0.9, spinSpeed: 2 }).key).toBe(site('mars').key)
    expect(site('mars', { mountains: 0.99 }).key).not.toBe(site('mars').key)
  })
})

describe('skies', () => {
  it('is black at noon without air, with the sun still at full strength', () => {
    const light = lightFor(site('luna'), NOON)
    expect(Math.max(...light.table)).toBe(0)
    expect(light.haze).toEqual([0, 0, 0])
    expect(light.sun[0]).toBeGreaterThan(5)
  })

  it('is blue overhead on Earth and reddens the sun as it sets', () => {
    const [r, , b] = skyAt('temperate', NOON, 1.2, 'away')
    expect(b).toBeGreaterThan(r * 1.5)
    const low = lightFor(site('temperate'), 0.04).sun
    expect(low[0]).toBeGreaterThan(low[2] * 3)
  })

  it('runs Mars the other way round: tan by day, blue beside the setting sun', () => {
    const [r, , b] = skyAt('mars', NOON, 0.5, 'away')
    expect(r).toBeGreaterThan(b * 1.3)
    const day = skyAt('mars', 0.05, 0.12, 'away')
    const dusk = skyAt('mars', 0.05, 0.12, 'sunward')
    expect(dusk[2] / dusk[0]).toBeGreaterThan((day[2] / day[0]) * 1.5)
  })

  it('hides everything above a veil and keeps its own faint light at night', () => {
    const light = lightFor(site('titan'), NOON)
    for (let i = 3; i < SKY_W * SKY_H * 4; i += 4) expect(light.table[i]).toBe(1)
    expect(Math.min(...lightFor(site('temperate'), -1).sky)).toBeGreaterThan(0)
  })
})

describe('ground', () => {
  it('rises behind the visitor and sets in front', () => {
    expect(sunAt(0)[2]).toBeGreaterThan(0.5)
    expect(sunAt(1)[2]).toBeLessThan(-0.5)
    expect(sunAt(0)[1]).toBeCloseTo(0)
    expect(sunAt(0.5)[1]).toBeGreaterThan(0.8)
    expect(sunAt(1.4)[1]).toBeLessThan(-0.5)
  })

  it.each(['temperate', 'lava', 'mars', 'europa', 'io', 'titan', 'triton'] as const)(
    'builds %s the same way twice, with nothing broken in it',
    (preset) => {
      const a = buildGround(site(preset))
      const b = buildGround(site(preset))
      // Compared in one go: an element-wise matcher takes seconds on these.
      expect(a.positions.every((v, i) => v === b.positions[i])).toBe(true)
      expect(a.rocks.every((v, i) => v === b.rocks[i])).toBe(true)
      expect(a.positions.every(Number.isFinite)).toBe(true)
      expect(a.rocks.every(Number.isFinite)).toBe(true)
      expect(a.positions.length).toBe(SECTORS * (SECTOR_STEPS + 1) * RINGS.length * 3)
      expect(a.rocks.length).toBeGreaterThan(800)
      expect(a.eye - EYE).toBeCloseTo(a.positions[1], 3)
    },
    30_000,
  )

  it('keeps the visitor above the water, with the lake in view', () => {
    const ground = buildGround(site('temperate', { water: 0.66 }))
    expect(ground.eye - EYE).toBeGreaterThan(ground.water)
    expect(ground.trees.length + ground.grass.length).toBeGreaterThan(0)
  })

  it('drops the far ground away faster on a smaller world', () => {
    const edge = (preset: PresetKey) => {
      const s = { ...site(preset), land: { ...site(preset).land } }
      for (const k of Object.keys(s.land) as Array<keyof typeof s.land>) s.land[k] = 0
      const { positions } = buildGround({ ...s, water: null })
      return positions[(RINGS.length - 1) * (SECTOR_STEPS + 1) * 3 + 1]
    }
    expect(edge('enceladus')).toBeLessThan(edge('mars') * 5)
  })
})

describe('what is in view', () => {
  const camera = (pitch: number, fov = 54, aspect = 16 / 9) => ({ fov, aspect, rotation: { x: pitch } })
  /** Whether a point on the ground, this far round from the heading, is on screen. */
  const onScreen = (turn: number, below: number, pitch: number, fov: number, aspect: number) => {
    const tall = Math.tan((fov * Math.PI) / 360)
    const ahead = Math.cos(turn) * Math.cos(pitch) - below * Math.sin(pitch)
    const up = -below * Math.cos(pitch) - Math.cos(turn) * Math.sin(pitch)
    return ahead > 0 && Math.abs(Math.sin(turn) / ahead) <= tall * aspect && Math.abs(up / ahead) <= tall
  }

  it('never skips ground the camera can see', () => {
    for (const [fov, aspect] of [[54, 16 / 9], [66, 0.67], [40, 2.9], [18, 1.8]]) {
      for (let pitch = -1.3; pitch <= 1.3; pitch += 0.1) {
        const reach = sideways(camera(pitch, fov, aspect))
        for (let turn = 0; turn <= Math.PI; turn += 0.02) {
          for (const below of [0.001, 0.05, 0.3, 1, 3, 12]) {
            if (onScreen(turn, below, pitch, fov, aspect)) expect(turn).toBeLessThanOrEqual(reach + 1e-9)
          }
        }
      }
    }
  })
  it('skips most of it when looking level, and none of it when looking at the ground', () => {
    expect(sideways(camera(0.06))).toBeLessThan(Math.PI / 3)
    expect(sideways(camera(0, 66, 0.67))).toBeLessThan(Math.PI / 6)
    expect(sideways(camera(-1.3))).toBe(Math.PI)
  })
})
