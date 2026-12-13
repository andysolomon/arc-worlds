/**
 * The ground itself, in metres, around a visitor standing at the origin.
 *
 * Everything here runs in a worker and returns plain typed arrays. The mesh is
 * a set of rings around the viewer, spaced so that each covers about the same
 * slice of the view: centimetres apart at your feet, tens of metres apart in the
 * mountains. Nobody moves from the spot, so nothing is wasted on ground that
 * could only be seen from somewhere else.
 *
 * Frame: x is right, y is up, and the visitor starts out facing -z.
 */
import type { Landforms, Site } from './site'

export const SECTORS = 16
export const SECTOR_STEPS = 56
export const EYE = 1.7
const ANGLES = SECTORS * SECTOR_STEPS
const TAU = Math.PI * 2

/** Ring radii in metres, with most of them spent where the mountains are. */
export const RINGS: Float64Array = (() => {
  const out: number[] = [0]
  const span = (from: number, to: number, n: number) => {
    for (let i = 0; i < n; i++) out.push(from * (to / from) ** (i / n))
  }
  span(0.5, 40, 56)
  span(40, 1500, 78)
  span(1500, 42000, 220)
  out.push(42000)
  return Float64Array.from(out)
})()

/* --- noise --------------------------------------------------------------- */

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function hash(x: number, y: number, s: number): number {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177)) | 0
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export function random(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const GX = new Float64Array(256)
const GY = new Float64Array(256)
for (let i = 0; i < 256; i++) {
  GX[i] = Math.cos((i / 256) * TAU)
  GY[i] = Math.sin((i / 256) * TAU)
}

/** Slope of the last `noise` sample. Globals, because this runs fifty million times. */
let nx = 0
let ny = 0

/** Gradient noise in about -1..1, leaving its derivative in `nx`, `ny`. */
function noise(x: number, y: number, s: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const a = (hash(ix, iy, s) * 256) | 0
  const b = (hash(ix + 1, iy, s) * 256) | 0
  const c = (hash(ix, iy + 1, s) * 256) | 0
  const d = (hash(ix + 1, iy + 1, s) * 256) | 0
  const va = GX[a] * fx + GY[a] * fy
  const vb = GX[b] * (fx - 1) + GY[b] * fy
  const vc = GX[c] * fx + GY[c] * (fy - 1)
  const vd = GX[d] * (fx - 1) + GY[d] * (fy - 1)
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const dx = 30 * fx * fx * (fx * (fx - 2) + 1)
  const dy = 30 * fy * fy * (fy * (fy - 2) + 1)
  const k = va - vb - vc + vd
  nx = (GX[a] + ux * (GX[b] - GX[a]) + uy * (GX[c] - GX[a]) + ux * uy * (GX[a] - GX[b] - GX[c] + GX[d]) + dx * (vb - va + uy * k)) * 1.5
  ny = (GY[a] + ux * (GY[b] - GY[a]) + uy * (GY[c] - GY[a]) + ux * uy * (GY[a] - GY[b] - GY[c] + GY[d]) + dy * (vc - va + ux * k)) * 1.5
  return (va + ux * (vb - va) + uy * (vc - va) + ux * uy * k) * 1.5
}

/** Plain fractal noise over wavelengths from `wave` down to `least`. */
function fbm(x: number, z: number, wave: number, least: number, s: number, gain = 0.5, most = 9): number {
  let sum = 0
  let amp = 1
  let total = 0
  for (let o = 0; o < most && (o === 0 || wave > least); o++) {
    sum += noise(x / wave + o * 17.3, z / wave - o * 9.1, s + o) * amp
    total += amp
    amp *= gain
    const t = x * 0.8 - z * 0.6
    z = x * 0.6 + z * 0.8
    x = t
    wave *= 0.49
  }
  return sum / total
}

/**
 * Ridged noise damped by its own slope, in 0..1.
 *
 * Small detail is suppressed where the ground is already steep, which is what
 * running water does: sharp arêtes, smooth-sided valleys, gullies between them.
 * Crests are rounded over `blunt` metres. A knife edge thinner than the gap
 * between two rings of the mesh would be hit and missed into a row of spikes.
 */
function eroded(x: number, z: number, wave: number, least: number, blunt: number, s: number): number {
  let sum = 0
  let amp = 1
  let total = 0
  let dx = 0
  let dz = 0
  for (let o = 0; o < 11 && (o === 0 || wave > least); o++) {
    const v = noise(x / wave + o * 31.7, z / wave + o * 11.9, s + o)
    // The slope flips across a crest. Ease through zero there, or everything
    // finer jumps with it and the crest becomes a cliff.
    const sign = -v / Math.sqrt(v * v + 0.008)
    dx += nx * sign * amp * 0.8
    dz += ny * sign * amp * 0.8
    const soft = (1.5 * blunt) / wave
    sum += (amp * (1 - Math.sqrt(v * v + soft * soft))) / (1 + 0.55 * (dx * dx + dz * dz))
    total += amp
    amp *= 0.5
    const t = x * 0.8 - z * 0.6
    z = x * 0.6 + z * 0.8
    x = t
    const u = dx * 0.8 - dz * 0.6
    dz = dx * 0.6 + dz * 0.8
    dx = u
    wave *= 0.48
  }
  return sum / total
}

/** Distance to the nearest and second nearest scattered point, in cells. */
let near1 = 0
let near2 = 0
function cells(x: number, z: number, s: number) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  near1 = near2 = 9
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const px = ix + i + hash(ix + i, iz + j, s) - x
      const pz = iz + j + hash(ix + i, iz + j, s + 57) - z
      const d = Math.sqrt(px * px + pz * pz)
      if (d < near1) {
        near2 = near1
        near1 = d
      } else if (d < near2) near2 = d
    }
  }
}

/* --- landforms ----------------------------------------------------------- */

const CRATERS = [5200, 1400, 420, 120, 34, 10, 3]

/**
 * Impact craters of every size at once, the way an old surface really has them.
 * Bowl, raised rim and thinning ejecta, softened by how long ago each one fell.
 */
function craters(x: number, z: number, least: number, s: number): number {
  let sum = 0
  for (let l = 0; l < CRATERS.length; l++) {
    const size = CRATERS[l]
    if (size * 0.3 < least) break
    const cx = Math.floor(x / size)
    const cz = Math.floor(z / size)
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const a = cx + i
        const b = cz + j
        if (hash(a, b, s + l * 7 + 3) > 0.72) continue
        const R = size * (0.1 + 0.3 * hash(a, b, s + l * 7) ** 2)
        const px = (a + 0.15 + 0.7 * hash(a, b, s + l * 7 + 1)) * size
        const pz = (b + 0.15 + 0.7 * hash(a, b, s + l * 7 + 2)) * size
        // Nobody sets a lander down inside one of the big ones.
        if (px * px + pz * pz < (R * 1.5 + 5) ** 2) continue
        const d = Math.hypot(x - px, z - pz) / R
        if (d > 3.2) continue
        const age = 0.25 + 0.75 * hash(a, b, s + l * 7 + 4)
        const depth = R * 0.36 * age
        const rim = R * 0.075 * age
        sum += d < 1
          ? -depth + (depth + rim) * d ** (2 + age * 1.4)
          : rim * d ** -3 * smooth(3.2, 1.6, d)
      }
    }
  }
  return sum
}

interface Ridge { c: number; s: number; at: number; w: number; h: number; warp: number }

export interface Field {
  /** Height at a point, ignoring features narrower than `least` metres. */
  height(x: number, z: number, least: number): number
  /** 0..1 share of the alternate, stained material here. */
  stain(x: number, z: number, least: number): number
  /** Surface of the water, or NaN where there is none. */
  water: number
}

const WATER = 0

export function makeField(site: Site): Field {
  const L: Landforms = site.land
  const s = (site.seed * 7919 + 101) | 0
  const rand = random(s)
  const ridges: Ridge[] = []
  if (L.ridges > 0) {
    for (let i = 0; i < 26; i++) {
      const a = rand() * Math.PI
      const at = (rand() < 0.5 ? -1 : 1) * (700 + rand() ** 1.5 * 16000)
      const w = 130 + rand() * 520 * Math.min(1, Math.abs(at) / 3000)
      ridges.push({ c: Math.cos(a), s: Math.sin(a), at, w, h: (w / 400) * L.ridges * (0.5 + rand()), warp: rand() * 900 })
    }
  }
  const wind = rand() * 0.9 - 0.45
  const windC = Math.cos(wind)
  const windS = Math.sin(wind)
  // The water lies ahead and a little to the left; its far shore recedes to
  // beyond the horizon as the sea rises.
  const shore = 60
  const across = 900 + L.basin ** 2 * 70000
  const grooveA = rand() * Math.PI

  /** Distance from a pressure ridge's trough. They wander, as cracks do. */
  const aside = (g: Ridge, x: number, z: number): number => {
    const d = x * g.c + z * g.s - g.at
    // Most are nowhere near, and the wandering is the expensive part.
    if (Math.abs(d) > g.w * 2.4 + 700) return Infinity
    return Math.abs(d + noise((x - z) / 5200 + g.warp, (x + z) / 5200, s + 40) * 620)
  }

  const stain = (x: number, z: number, least: number): number => {
    let v = 0
    for (const r of ridges) {
      const d = aside(r, x, z)
      if (d < r.w * 2.1) v = Math.max(v, smooth(r.w * 2.1, 0, d))
    }
    if (v > 0) v *= 0.45 + 0.5 * fbm(x, z, 800, least, s + 43, 0.5, 4)
    if (L.lava > 0) {
      const wx = x + noise(x / 9, z / 9, s + 61) * 2.4
      const wz = z + noise(x / 9, z / 9, s + 62) * 2.4
      const near = Math.hypot(x, z)
      // Seams narrow underfoot and open into rivers further out.
      cells(wx / 26, wz / 26, s + 60)
      v = Math.max(v, smooth(0.075, 0.012, near2 - near1) * smooth(5, 14, near))
      cells(wx / 420, wz / 420, s + 63)
      v = Math.max(v, smooth(0.06, 0.02, near2 - near1) * smooth(120, 260, near))
    }
    if (site.preset === 'io' || site.preset === 'triton' || site.preset === 'titan') {
      v = Math.max(v, smooth(0.12, 0.42, fbm(x, z * 2.2, site.preset === 'titan' ? 900 : 2600, least, s + 44)) * 0.85)
    }
    return v
  }

  const raw = (x: number, z: number, least: number): number => {
    const r = Math.hypot(x, z)
    // Gentle underfoot, opening into real relief: somewhere a lander would pick.
    const open = smooth(15, 700, r)
    let h = fbm(x, z, 1150, least, s, 0.46) * L.hills * (0.16 + 0.84 * open)
    h += fbm(x, z, 46, least, s + 20, 0.5, 6) * (0.5 + 0.9 * open)

    if (L.mountains > 0) {
      const warp = noise(x / 5200, z / 5200, s + 30)
      const ang = Math.atan2(x, -z)
      // Passes and gaps: a wall of equal peaks all round is a stadium.
      const gap = 0.5 + 0.5 * noise(Math.cos(ang) * 1.15 + 3.7, Math.sin(ang) * 1.15, s + 31)
      // Taller ranges stand further back and spread wider, or they are walls.
      const broad = Math.max(1, L.mountains / 1900)
      const range = smooth(1900 * broad, 10500 * broad, r + warp * 2600) * (0.34 + 0.66 * smooth(0.18, 0.72, gap))
      if (range > 0) {
        const e = L.sharp > 0 ? eroded(x, z, 7600 * broad ** 0.8, Math.max(least, 24), r * 0.018, s + 32) : 0
        const m = L.sharp < 1 ? (fbm(x, z, 6800, least, s + 36, 0.42, 7) * 0.5 + 0.5) ** 1.7 * 1.25 : 0
        h += L.mountains * range * (smooth(0.18, 1.02, e) * L.sharp + m * (1 - L.sharp))
      }
    }
    if (L.dunes > 0) {
      const u = x * windC + z * windS
      const v = z * windC - x * windS
      for (let k = 0; k < 2; k++) {
        const wave = (L.dunes > 4 ? 190 : 34) / (1 + k * 1.9)
        if (wave < least * 2) break
        const ph = v / wave + 0.75 * noise(u / (wave * 3.1) + k * 5, v / (wave * 5), s + 50 + k)
        const f = ph - Math.floor(ph)
        const crest = f < 0.7 ? smooth(0, 1, f / 0.7) : 1 - smooth(0, 1, (f - 0.7) / 0.3)
        const patch = smooth(-0.35, 0.45, noise(u / (wave * 4), v / (wave * 3), s + 53 + k))
        h += (L.dunes / (1 + k * 2.6)) * crest * patch * (0.25 + 0.75 * smooth(6, wave * 1.3, r))
      }
    }
    if (L.mesas > 0) {
      const tall = site.preset === 'pandora'
      const n = fbm(x, z, tall ? 1250 : 3400, Math.max(least, 30), s + 70, 0.45, 6)
      const apron = smooth(0.0, 0.3, n) * 0.32
      const cliff = smooth(0.24, tall ? 0.31 : 0.275, n) * 0.5
      const cap = smooth(0.37, tall ? 0.43 : 0.4, n) * 0.34
      h += L.mesas * (apron + cliff + cap) * smooth(600, 2400, r)
    }
    if (L.craters > 0) h += craters(x, z, least, s + 80) * L.craters
    for (const g of ridges) {
      const d = aside(g, x, z)
      if (d > g.w * 2.4) continue
      const rough = 0.85 + 0.25 * noise(x / 420, z / 420, s + 41)
      // Never sharper than the mesh can draw here, or the crest turns to beads.
      const crest = Math.max(g.w * 0.27, least * 1.1)
      h += g.h * rough * (((g.w * 0.27) / crest) * Math.exp(-(((d - g.w * 0.42) / crest) ** 2)) + 0.22 * smooth(g.w * 2.4, g.w * 0.5, d))
    }
    if (L.grooves > 0) {
      const a = grooveA + Math.round(noise(x / 6200, z / 6200, s + 90) * 2.4) * 0.9
      const u = x * Math.cos(a) + z * Math.sin(a) + noise(x / 1500, z / 1500, s + 91) * 130
      const bands = (0.5 + 0.5 * Math.sin(u / 95)) ** 1.6 * 0.6 + (0.5 + 0.5 * Math.sin(u / 34 + 1)) * 0.16
      h += L.grooves * bands * smooth(60, 1500, r)
    }
    if (L.cells > 0) {
      const wx = x + noise(x / 900, z / 900, s + 95) * 320
      const wz = z + noise(x / 900, z / 900, s + 96) * 320
      cells(wx / 2100, wz / 2100, s + 94)
      h += L.cells * smooth(0.42, 0, near2 - near1) * (0.75 + 0.5 * noise(x / 640, z / 640, s + 97)) * smooth(500, 4200, r)
    }
    if (L.lava > 0) h -= stain(x, z, least) * (r > 100 ? 3 : 0.7)
    return h
  }

  if (L.basin <= 0) return { height: raw, stain, water: NaN }

  // Put the visitor a little above the waterline, whatever the noise did.
  const start = raw(0, 0, 1)
  return {
    stain,
    water: WATER,
    height(x, z, least) {
      const r = Math.hypot(x, z)
      const ahead = -z * 0.94 - x * 0.34
      const bend = fbm(x, z, 620, least, s + 24, 0.5, 7) * (60 + Math.min(700, r * 0.3))
      const lake = smooth(shore - 45, shore + 150, ahead + bend) * smooth(across, across * 0.72, ahead + bend * 2)
      let h = raw(x, z, least)
      // Level the near ground to a bank, then let the basin drown the far side.
      h = h - start * smooth(900, 0, r) + 4.2
      const bed = -14 - 10 * noise(x / 500, z / 500, s + 25)
      const island = L.basin > 0.6 ? smooth(0.34, 0.6, noise(x / 1700, z / 1700, s + 26)) * 90 * smooth(500, 2500, r) : 0
      return h + (bed + island + Math.min(0, h * -0.1) - h * 0.9) * lake
    },
  }
}

/* --- mesh ---------------------------------------------------------------- */

export interface GroundMesh {
  /** One block per sector: x, y, z per vertex, ring by ring. */
  positions: Float32Array
  normals: Int16Array
  /** Stain, openness to the sky, then two spare bytes. */
  marks: Uint8Array
  /** When the sun clears the terrain here and when it drops behind it. */
  sun: Uint16Array
  /** Height of the skyline by azimuth, as a tangent, for reflections. */
  skyline: Float32Array
  /** x, y, z, size, yaw, lean, squash, shape per rock, largest on screen first. */
  rocks: Float32Array
  /** x, y, z, height, yaw, tint, ... per tuft and per tree. */
  grass: Float32Array
  trees: Float32Array
  eye: number
  water: number
}

/**
 * The sun's path over the site.
 *
 * Its plane leans by the site's latitude, so light always arrives from one
 * side and relief always shows. `t` runs 0 at sunrise to 1 at sunset; past
 * either end it is night. It rises behind the visitor and sets in front.
 */
export const LATITUDE = 0.56
export function sunAt(t: number): [number, number, number] {
  const a = (t - 0.5) * Math.PI
  const c = Math.cos(LATITUDE)
  return [-Math.sin(LATITUDE), c * Math.cos(a), -c * Math.sin(a)]
}

export const SKYLINE = 512

export function buildGround(site: Site): GroundMesh {
  const field = makeField(site)
  const rings = RINGS.length
  const rows = ANGLES
  const curve = 1 / (2 * site.radiusKm * 1000)
  const H = new Float32Array(rings * rows)
  const sinA = new Float64Array(rows)
  const cosA = new Float64Array(rows)
  for (let a = 0; a < rows; a++) {
    sinA[a] = Math.sin((a / rows) * TAU)
    cosA[a] = Math.cos((a / rows) * TAU)
  }
  for (let i = 0; i < rings; i++) {
    const r = RINGS[i]
    const least = Math.max(0.35, Math.min(r * (TAU / rows) * 2.7, ((RINGS[Math.min(rings - 1, i + 1)] - r) || 1) * 2))
    const drop = r * r * curve
    for (let a = 0; a < rows; a++) {
      H[i * rows + a] = (i === 0 && a > 0 ? H[0] : field.height(sinA[a] * r, -cosA[a] * r, least)) - drop
    }
  }

  // A crest running across the view slips between rings and comes back as teeth.
  // Averaging along the line of sight removes them and leaves the skyline alone.
  const far = RINGS.findIndex((r) => r > 1500)
  for (let a = 0; a < rows; a++) {
    for (let pass = 0; pass < 2; pass++) {
      let before = H[(far - 1) * rows + a]
      for (let i = far; i < rings - 1; i++) {
        const p = i * rows + a
        const here = H[p]
        H[p] = (before + here * 2 + H[p + rows]) / 4
        before = here
      }
    }
  }

  // Interpolate the rings, which is far cheaper than evaluating the field again.
  const spans = [[0, 1, 0.5, 1], [1, 57, 0.5, 40], [57, 135, 40, 1500], [135, rings - 1, 1500, 42000]]
  const ringAt = (r: number): number => {
    if (r < 0.5) return r / 0.5
    const k = r < 40 ? 1 : r < 1500 ? 2 : 3
    const [from, to, lo, hi] = spans[k]
    return Math.min(rings - 1.001, from + ((to - from) * Math.log(r / lo)) / Math.log(hi / lo))
  }
  const at = (x: number, z: number): number => {
    const i = ringAt(Math.sqrt(x * x + z * z))
    let a = (Math.atan2(x, -z) / TAU) * rows
    if (a < 0) a += rows
    const i0 = i | 0
    const a0 = a | 0
    const fi = i - i0
    const fa = a - a0
    const p = i0 * rows + (a0 % rows)
    const q = i0 * rows + ((a0 + 1) % rows)
    return (H[p] * (1 - fa) + H[q] * fa) * (1 - fi) + (H[p + rows] * (1 - fa) + H[q + rows] * fa) * fi
  }

  // Terrain shadows. The sun only ever travels one path, so each point needs
  // just the two moments it crosses that point's own horizon. Solved on every
  // fourth vertex and interpolated, which also gives the edge its softness.
  const SA = 4
  const SI = 2
  const coarseA = rows / SA
  const coarseI = Math.ceil((rings - 1) / SI) + 1
  const rise = new Float32Array(coarseI * coarseA)
  const set = new Float32Array(coarseI * coarseA)
  const open = new Float32Array(coarseI * coarseA)
  const times = [0.004, 0.03, 0.07, 0.12, 0.18, 0.26, 0.38]
  for (let i = 0; i < coarseI; i++) {
    const ring = Math.min(rings - 1, i * SI)
    const r = RINGS[ring]
    const first = Math.max(1.5, r * 0.035)
    for (let a = 0; a < coarseA; a++) {
      const x = sinA[a * SA] * r
      const z = -cosA[a * SA] * r
      const y = H[ring * rows + a * SA] + first * 0.02
      let blocked = 0
      for (let side = 0; side < 2; side++) {
        let before = 1
        let found = 0.5
        for (let k = 0; k < times.length; k++) {
          const [sx, sy, sz] = sunAt(side ? 1 - times[k] : times[k])
          const flat = Math.hypot(sx, sz)
          const dx = sx / flat
          const dz = sz / flat
          let most = -0.2
          for (let d = first; d < 30000; d *= 1.55) {
            const slope = (at(x + dx * d, z + dz * d) - y) / d
            if (slope > most) most = slope
          }
          blocked += Math.max(0, most)
          const gap = most - sy / flat
          if (gap < 0) {
            found = k === 0 ? 0 : times[k - 1] + (times[k] - times[k - 1]) * (before / (before - gap))
            break
          }
          before = gap
        }
        if (side) set[i * coarseA + a] = 1 - found
        else rise[i * coarseA + a] = found
      }
      open[i * coarseA + a] = 1 / (1 + blocked * 0.45)
    }
  }
  const coarse = (map: Float32Array, ring: number, a: number): number => {
    const i = Math.min(coarseI - 1.001, ring / SI)
    const i0 = i | 0
    const fi = i - i0
    const a0 = (a / SA) | 0
    const fa = a / SA - a0
    const p = i0 * coarseA + (a0 % coarseA)
    const q = i0 * coarseA + ((a0 + 1) % coarseA)
    return (map[p] * (1 - fa) + map[q] * fa) * (1 - fi) + (map[p + coarseA] * (1 - fa) + map[q + coarseA] * fa) * fi
  }

  const wide = SECTOR_STEPS + 1
  const count = SECTORS * wide * rings
  const positions = new Float32Array(count * 3)
  const normals = new Int16Array(count * 4)
  const marks = new Uint8Array(count * 4)
  const sun = new Uint16Array(count * 2)
  let v = 0
  for (let sector = 0; sector < SECTORS; sector++) {
    for (let i = 0; i < rings; i++) {
      const r = RINGS[i]
      const inner = Math.max(0, i - 1)
      const outer = Math.min(rings - 1, i + 1)
      const dr = RINGS[outer] - RINGS[inner]
      const least = Math.max(0.35, r * 0.014)
      for (let k = 0; k < wide; k++, v++) {
        const a = (sector * SECTOR_STEPS + k) % rows
        const x = sinA[a] * r
        const z = -cosA[a] * r
        positions[v * 3] = x
        positions[v * 3 + 1] = H[i * rows + a]
        positions[v * 3 + 2] = z
        // Slopes along the ring and across it, turned back into x and z.
        const out = (H[outer * rows + a] - H[inner * rows + a]) / dr
        const round = i === 0 ? 0 : (H[i * rows + ((a + 1) % rows)] - H[i * rows + ((a + rows - 1) % rows)]) / ((r * 2 * TAU) / rows)
        const gx = out * sinA[a] + round * cosA[a]
        const gz = -out * cosA[a] + round * sinA[a]
        const len = 32767 / Math.hypot(gx, 1, gz)
        normals[v * 4] = -gx * len
        normals[v * 4 + 1] = len
        normals[v * 4 + 2] = -gz * len
        marks[v * 4] = field.stain(x, z, least) * 255
        marks[v * 4 + 1] = Math.min(1, coarse(open, i, a)) * 255
        sun[v * 2] = coarse(rise, i, a) * 65535
        sun[v * 2 + 1] = coarse(set, i, a) * 65535
      }
    }
  }

  const eye = H[0] + EYE
  const skyline = new Float32Array(SKYLINE)
  for (let a = 0; a < rows; a++) {
    const slot = ((a / rows) * SKYLINE) | 0
    for (let i = 120; i < rings; i++) {
      skyline[slot] = Math.max(skyline[slot], (H[i * rows + a] - eye) / RINGS[i])
    }
  }

  const steep = (x: number, z: number, d: number) =>
    Math.hypot(at(x + d, z) - at(x - d, z), at(x, z + d) - at(x, z - d)) / (2 * d)
  const dry = (y: number, r: number, margin: number) =>
    Number.isNaN(field.water) || y + r * r * curve > field.water + margin
  const rand = random(site.seed ^ 0x5bd1e995)
  // Stones and plants are scattered evenly in log distance. Because small
  // things outnumber large ones by about the square of their size, that is the
  // same picture as the real spread with everything too small to see removed.
  const scatter = (n: number, from: number, to: number, put: (x: number, z: number, r: number) => void) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * TAU
      const r = from * (to / from) ** rand()
      put(sinOf(a) * r, -Math.cos(a) * r, r)
    }
  }
  const sinOf = Math.sin
  const rocks: number[][] = []
  const round = site.rocks.round
  scatter(site.rocks.count, 1.7, 700, (x, z, r) => {
    let size = r * 0.007 * Math.pow(Math.max(0.002, rand()), -0.55)
    size = Math.min(size, site.rocks.size * (3.2 + r * 0.02), r * 0.32)
    size = Math.max(size, 0.02)
    if (fbm(x, z, 60, 8, site.seed + 5) < -0.28 + (size > 1 ? 0.1 : 0)) return
    const y = at(x, z)
    if (!dry(y, r, size < 1 ? -0.3 : 0.1) || steep(x, z, Math.max(0.5, size)) > 0.75) return
    if (site.land.lava > 0 && field.stain(x, z, 1) > 0.15) return
    rocks.push([x, y, z, size, rand() * TAU, rand() * 0.5 - 0.25, 0.5 + rand() * 0.45 + round * 0.1, Math.floor(rand() * 4)])
  })
  rocks.sort((p, q) => q[3] / Math.hypot(q[0], q[2]) - p[3] / Math.hypot(p[0], p[2]))

  const grass: number[][] = []
  if (site.grass > 0.15) {
    scatter(Math.round(18000 * site.grass), 0.35, 90, (x, z, r) => {
      const y = at(x, z)
      if (!dry(y, r, 0.5) || steep(x, z, 0.6) > 0.8) return
      const lush = fbm(x, z, 14, 2, site.seed + 8)
      if (lush < -0.35 + rand() * 0.25) return
      grass.push([x, y, z, (0.13 + 0.2 * rand() * (0.7 + lush)) * (1 + r * 0.012), rand() * TAU, rand()])
    })
  }
  const trees: number[][] = []
  if (site.trees > 0.15) {
    scatter(Math.round(4600 * site.trees), 75, 5200, (x, z, r) => {
      const y = at(x, z)
      const up = y + r * r * curve
      if (!dry(y, r, 1.2) || up > site.snowline * 0.72 || steep(x, z, 4) > 0.75) return
      // Woods, with clearings and a ragged edge. Leave the view ahead open.
      const wood = fbm(x, z, 520, 30, site.seed + 9) + 0.12 * Math.log10(r / 100)
      const ahead = smooth(0.9, 0.3, Math.abs(Math.atan2(x, -z))) * smooth(420, 120, r)
      if (wood < 0.02 + rand() * 0.22 + ahead * 0.5) return
      trees.push([x, y, z, 9 + rand() * 12, rand() * TAU, rand()])
    })
  }
  return {
    positions, normals, marks, sun, skyline,
    rocks: Float32Array.from(rocks.flat()),
    grass: Float32Array.from(grass.flat()),
    trees: Float32Array.from(trees.flat()),
    eye, water: field.water,
  }
}

/* --- close-up texture ---------------------------------------------------- */

export const TEXTURE = 512

/** Gradient noise that repeats after `period` cells, so a tile meets itself. */
function tiled(x: number, y: number, period: number, s: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const g = (i: number, j: number, dx: number, dy: number) => {
    const k = (hash(((i % period) + period) % period, ((j % period) + period) % period, s) * 256) | 0
    return GX[k] * dx + GY[k] * dy
  }
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
  const a = g(ix, iy, fx, fy)
  const b = g(ix + 1, iy, fx - 1, fy)
  const c = g(ix, iy + 1, fx, fy - 1)
  const d = g(ix + 1, iy + 1, fx - 1, fy - 1)
  return (a + ux * (b - a) + uy * (c - a) + ux * uy * (a - b - c + d)) * 1.5
}

/**
 * Two tiling maps shared by every site: loose soil, and broken rock.
 *
 * Each holds height, its two slopes and one unrelated pattern — a soft mottle
 * for soil, a network of cracks for rock. The shader reads them at several
 * scales at once, so no single repeat is ever visible.
 */
export function buildTextures(): { soil: Uint8Array; rock: Uint8Array } {
  const n = TEXTURE
  const make = (height: (u: number, v: number) => number, other: (u: number, v: number) => number, slope: number) => {
    const h = new Float32Array(n * n)
    let lo = 1e9
    let hi = -1e9
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = height(x / n, y / n)
        h[y * n + x] = v
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
    }
    const out = new Uint8Array(n * n * 4)
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = y * n + x
        const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]
        const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]
        out[i * 4] = ((h[i] - lo) / (hi - lo)) * 255
        out[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 + dx * slope))
        out[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 + dy * slope))
        out[i * 4 + 3] = Math.max(0, Math.min(255, other(x / n, y / n) * 255))
      }
    }
    return out
  }
  const cloudy = (u: number, v: number, p: number, octaves: number, s: number, ridged: boolean) => {
    let sum = 0
    let amp = 0.5
    for (let o = 0; o < octaves; o++) {
      const t = tiled(u * p, v * p, p, s + o)
      sum += (ridged ? 0.5 - Math.abs(t) : t) * amp
      amp *= 0.56
      p *= 2
    }
    return sum
  }
  // Grit: little domes of random size on a jittered grid.
  const grit = (u: number, v: number, p: number, s: number) => {
    const x = u * p
    const y = v * p
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    let best = 0
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const a = (ix + i + p) % p
        const b = (iy + j + p) % p
        const R = 0.12 + 0.36 * hash(a, b, s) ** 3
        const d = Math.hypot(ix + i + 0.2 + 0.6 * hash(a, b, s + 1) - x, iy + j + 0.2 + 0.6 * hash(a, b, s + 2) - y) / R
        if (d < 1) best = Math.max(best, Math.sqrt(1 - d * d) * R)
      }
    }
    return best
  }
  const crack = (u: number, v: number, p: number, s: number) => {
    const x = (u + tiled(u * 8, v * 8, 8, s + 7) * 0.012) * p
    const y = (v + tiled(u * 8, v * 8, 8, s + 8) * 0.012) * p
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    let a1 = 9
    let a2 = 9
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const a = (ix + i + p) % p
        const b = (iy + j + p) % p
        const d = Math.hypot(ix + i + hash(a, b, s) - x, iy + j + hash(a, b, s + 1) - y)
        if (d < a1) {
          a2 = a1
          a1 = d
        } else if (d < a2) a2 = d
      }
    }
    return Math.min(1, (a2 - a1) * 3)
  }
  return {
    soil: make(
      (u, v) => cloudy(u, v, 6, 6, 11, false) * 0.8 + grit(u, v, 22, 31) * 0.9 + grit(u, v, 61, 41) * 0.55,
      (u, v) => 0.5 + cloudy(u, v, 4, 5, 71, false) * 0.95,
      900,
    ),
    rock: make(
      (u, v) => cloudy(u, v, 5, 7, 91, true) * 1.1 + crack(u, v, 7, 95) * 0.14,
      (u, v) => crack(u, v, 5, 99),
      700,
    ),
  }
}
