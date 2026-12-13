import type { SystemDef } from '../engine/types'
import { periodFor } from '../engine/scale'
import { A_MIN, A_MAX, editableCopy } from './systems'

export const beats = [
  [2, 1],
  [3, 2],
  [4, 3],
  [5, 3],
  [8, 5],
]
export function resonance(ratio: number) {
  return beats.find(([a, b]) => Math.abs((ratio * b) / a - 1) < 0.015)
}

export function moveOrbit(system: SystemDef, index: number, distance: number): SystemDef {
  const body = system.bodies[index]
  if (!body || body.orbits || !Number.isFinite(distance)) return system
  const a = Math.min(A_MAX, Math.max(A_MIN, distance))
  const copy = editableCopy(system)
  return {
    ...copy,
    bodies: copy.bodies.map((b, i) => (i === index ? { ...b, a, period: periodFor(a, copy.star.mass) } : b)),
  }
}
