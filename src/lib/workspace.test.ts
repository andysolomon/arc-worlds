import { describe, expect, it } from 'vitest'
import { TRAPPIST } from '../data/systems'
import { brushes, pointBudget, readStrokes, type Stroke } from '../engine/brush'
import { createTerrainV2Model, compileTerrainV2Async, TerrainBiome } from '../engine/v2/model'
import { historyAt } from './history'
import { moveOrbit, resonance } from './orbit-edit'
import { CURRENT_PARAMS, sanitize, serialize } from './params'
import { computeScan } from './scan'

describe('Surface edits', () => {
  const original = createTerrainV2Model(CURRENT_PARAMS)
  const stroke: Stroke = { tool: 'Raise', radius: 0.24, points: [[0, 0, 1]] }
  it.each(brushes)('applies %s to the same cells in the worker and offline', async (tool) => {
    const params = { ...CURRENT_PARAMS, strokes: [{ ...stroke, tool }] }
    const result = await compileTerrainV2Async(params)
    expect(result.canonicalKey).not.toEqual(original.canonicalKey)
    expect(result.elevation).toEqual(createTerrainV2Model(params).elevation)
    const { positions } = original.graph
    for (let i = 0; i < result.elevation.length; i++) {
      if (positions[i * 3 + 2] < 0.9) expect(result.elevation[i]).toBe(original.elevation[i])
    }
    if (tool === 'Freeze') expect(result.biome).toContain(TerrainBiome.FrostPatch)
    if (tool === 'Seed life') expect(result.biome).toContain(TerrainBiome.LifePatch)
    if (tool === 'Raise') expect(result.report?.emerged).toBeGreaterThan(0)
  })
  it('round trips edits, without serializing the camera or accepting invalid strokes', () => {
    const p = { ...CURRENT_PARAMS, strokes: [stroke], landed: true }
    expect(sanitize(JSON.parse(serialize(p))).strokes).toEqual([stroke])
    expect(serialize(p)).not.toContain('landed')
    expect(readStrokes([null, { ...stroke, points: [[1, 2, 3]] }, { ...stroke, tool: 'typo' }])).toEqual([])
    expect(readStrokes([{ ...stroke, points: Array(300).fill([1, 0, 0]) }])[0].points).toHaveLength(
      pointBudget,
    )
  })
})

it('moves one orbit in a copy while preserving its measured reference', () => {
  const next = moveOrbit(TRAPPIST, 3, 0.034)
  expect(TRAPPIST.bodies[3].a).toBe(0.02925)
  expect(next.origin).toBe('custom')
  expect(next.bodies[3].period).toBeCloseTo(Math.sqrt(0.034 ** 3 / TRAPPIST.star.mass), 8)
  expect(resonance(4 / 3)).toEqual([4, 3])
  expect(resonance(1.43)).toBeUndefined()
})

it('separates plate snapshots from the historical scans and bounds the model', async () => {
  const then = historyAt('Earth', 3000)
  expect((await computeScan(then.params)).atmoTitle).toContain('Reconstructed')
  expect(historyAt('Earth', 4600).age).toBe(3000)
  expect(historyAt('Earth', 2000).age).toBe(1800)
  expect(historyAt('Earth', 1000).canScan).toBe(true)
  expect(historyAt('Earth', 250).info?.evidence).toContain('Pangaea')
  expect(historyAt('Earth', 250).canScan).toBe(false)
  expect(historyAt('Earth', 66).age).toBe(66)
  const today = await computeScan(historyAt('Earth', 0).params)
  expect(today.lines.some((l) => l.nm === 2000 && !l.emission)).toBe(true)
  expect(historyAt('Mars', 4000).params.preset).toBe('noachian')
})
