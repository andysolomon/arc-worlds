export const brushes = ['Raise', 'Carve', 'Flood', 'Freeze', 'Seed life', 'Impact'] as const
export type Brush = (typeof brushes)[number]
export type Point = [number, number, number]
export interface Stroke {
  tool: Brush
  radius: number
  points: Point[]
}

// Bound both persisted data and worker cost. Never silently drop old edits.
export const pointBudget = 256
export function pointCount(strokes: Stroke[]) {
  return strokes.reduce((n, s) => n + s.points.length, 0)
}

export function readStrokes(input: unknown): Stroke[] {
  if (!Array.isArray(input)) return []
  const result: Stroke[] = []
  let left = pointBudget
  for (const s of input.slice(0, pointBudget)) {
    if (!s || !brushes.includes(s.tool) || !Array.isArray(s.points) || !Number.isFinite(s.radius)) continue
    const points: Point[] = []
    for (const p of s.points.slice(0, left)) {
      if (
        Array.isArray(p) &&
        p.length === 3 &&
        p.every(Number.isFinite) &&
        Math.abs(Math.hypot(...p) - 1) < 0.001
      ) {
        points.push([p[0], p[1], p[2]])
      }
    }
    left -= points.length
    if (points.length) result.push({ tool: s.tool, radius: Math.max(0.05, Math.min(0.45, s.radius)), points })
    if (!left) break
  }
  return result
}

/** Paint geodesic caps. The closest dab wins within a stroke, so slow drags
 * and overlapping samples don't dig deeper than a single press. */
export function sculpt(positions: Float64Array, heights: Float32Array, sea: number, strokes: Stroke[]) {
  const cover = new Uint8Array(heights.length)
  let changed = 0,
    emerged = 0,
    submerged = 0
  for (const { tool, radius, points } of strokes) {
    changed = emerged = submerged = 0
    const edge = Math.cos(radius)
    for (let i = 0; i < heights.length; i++) {
      const x = positions[i * 3],
        y = positions[i * 3 + 1],
        z = positions[i * 3 + 2]
      let dot = edge
      for (const p of points) dot = Math.max(dot, x * p[0] + y * p[1] + z * p[2])
      if (dot <= edge) continue
      const t = Math.min(1, (dot - edge) / (1 - edge))
      const w = t * t * (3 - 2 * t)
      const h = heights[i]
      switch (tool) {
        case 'Raise':
          heights[i] += Math.max(0.55, sea + 0.32 - h) * w
          break
        case 'Carve':
          heights[i] -= Math.max(0.55, h - sea + 0.22) * w
          break
        case 'Flood':
          heights[i] += Math.min(0, sea - 0.35 - h) * w
          break
        case 'Impact':
          heights[i] += 0.35 * Math.sin(Math.PI * t) - 0.95 * w
          break
        case 'Freeze':
        case 'Seed life':
          heights[i] += Math.max(0, sea + 0.18 - h) * Math.min(1, w * 3)
          break
      }
      heights[i] = Math.max(-1.1, Math.min(1.1, heights[i]))
      if (h !== heights[i] || w > 0.33) changed++
      if (h <= sea && heights[i] > sea) emerged++
      if (h > sea && heights[i] <= sea) submerged++
      if (w > 0.33) cover[i] = tool === 'Freeze' ? 1 : tool === 'Seed life' ? 2 : 0
    }
  }
  return { cover, report: { changed, emerged, submerged } }
}
