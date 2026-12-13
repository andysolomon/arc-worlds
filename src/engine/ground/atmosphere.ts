/**
 * The colour of the sky, worked out rather than chosen.
 *
 * Sunlight is followed down through the air and scattered once toward the eye,
 * with a closed-form allowance for the light that bounces around afterwards.
 * Everything a sky does falls out of that: the pale horizon, the reddened low
 * sun, the blue of distant mountains, and Mars doing all of it backwards.
 *
 * It runs on the CPU into a small table, once per sun position, because the
 * table is also needed here — the light on the ground is the integral of it —
 * and because a table this size takes a few milliseconds. The shaders only ever
 * look the answer up.
 */
import type { Air, RGB, Site } from './site'

/** Table size: azimuth from the sun across, elevation up, two layers stacked. */
export const SKY_W = 48
export const SKY_H = 48

/** Sunlight above the air, in the arbitrary unit every radiance here shares. */
const E0 = 20

export interface Light {
  /**
   * RGBA rows, horizon first. The lower half is light scattered by molecules
   * and by everything after the first bounce, with the sky's opacity in alpha.
   * The upper half is dust without its phase function, which is too sharp
   * around the sun to survive a table and is applied per pixel instead.
   */
  table: Float32Array
  /** Direct sunlight on a surface facing it. */
  sun: RGB
  /** Light from the whole sky on level ground. */
  sky: RGB
  /** Extinction per metre along the ground. */
  haze: RGB
  /** Multiplier that brings this scene to a comfortable brightness. */
  exposure: number
}

const TH = 24
const TM = 48
const cache = new WeakMap<Air, Float32Array>()

const ceiling = (air: Air) => Math.max(air.hR, air.hM) * 9

/** Transmittance from altitude to space, by altitude and sun angle above the local horizon. */
function transmittance(air: Air, R: number): Float32Array {
  const hit = cache.get(air)
  if (hit) return hit
  const top = ceiling(air)
  const out = new Float32Array(TH * TM * 3)
  for (let i = 0; i < TH; i++) {
    const r = R + top * (i / (TH - 1)) ** 2
    const low = -Math.sqrt(Math.max(0, 1 - (R / r) ** 2))
    for (let j = 0; j < TM; j++) {
      const mu = low + (1 - low) * (j / (TM - 1)) ** 2
      const far = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + (R + top) ** 2))
      let a = 0, b = 0, o = 0
      const n = 28
      for (let k = 0; k < n; k++) {
        const t = far * ((k + 0.5) / n) ** 2
        const dt = (far * (2 * k + 1)) / (n * n)
        const h = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * t * mu) - R)
        a += Math.exp(-h / air.hR) * dt
        b += Math.exp(-h / air.hM) * dt
        o += Math.max(0, 1 - Math.abs(h - 25) / 15) * dt
      }
      const at = (i * TM + j) * 3
      const oz = [0.00065, 0.00188, 0.000085]
      for (let c = 0; c < 3; c++) {
        out[at + c] = Math.exp(-(air.ray[c] * a + (air.mie[c] + air.abs[c]) * b + oz[c] * air.ozone * o))
      }
    }
  }
  cache.set(air, out)
  return out
}

function lookup(table: Float32Array, air: Air, R: number, h: number, mu: number, out: RGB) {
  const top = ceiling(air)
  const r = R + h
  const low = -Math.sqrt(Math.max(0, 1 - (R / r) ** 2))
  if (mu <= low) {
    out[0] = out[1] = out[2] = 0
    return
  }
  const y = Math.sqrt(Math.min(1, Math.max(0, h) / top)) * (TH - 1)
  const x = Math.sqrt((mu - low) / (1 - low)) * (TM - 1)
  const i = Math.min(TH - 2, y | 0)
  const j = Math.min(TM - 2, x | 0)
  const fy = y - i
  const fx = x - j
  const p = (i * TM + j) * 3
  const q = p + TM * 3
  for (let c = 0; c < 3; c++) {
    out[c] =
      (table[p + c] * (1 - fx) + table[p + 3 + c] * fx) * (1 - fy) +
      (table[q + c] * (1 - fx) + table[q + 3 + c] * fx) * fy
  }
  // The edge of the planet's shadow is sharper than the steps taken through it.
  // Thick air has already dimmed light that low; in thin air it would show up
  // in the twilight as stripes.
  const depth = air.ray[2] * air.hR + air.mie[2] * air.hM
  const edge = smooth(0, 0.005 + 0.15 * Math.exp(-depth * 12), mu - low)
  for (let c = 0; c < 3; c++) out[c] *= edge
}

/** Elevation of a table row. Squared, because the horizon is where it all happens. */
export const rowElevation = (row: number) => (row / (SKY_H - 1)) ** 2 * (Math.PI / 2)

const lum = (c: RGB) => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Light the site with the sun at this elevation, in radians above the horizon. */
export function lightFor(site: Site, elevation: number): Light {
  const table = new Float32Array(SKY_W * SKY_H * 2 * 4)
  // Far-off suns are dim, and eyes open up. Keep a hint of it: noon on Pluto is
  // a bright overcast evening here, not the night that raw numbers would give.
  const power = E0 * Math.max(0.0001, site.flux) ** 0.1
  const sinE = Math.sin(elevation)
  const disc = smooth(-site.sunRadius, site.sunRadius, elevation)
  const sun: RGB = [0, 0, 0]
  const sky: RGB = [0, 0, 0]
  const { air } = site

  if (air?.veil) {
    const day = power * 0.11 * smooth(-0.16, 0.75, elevation)
    for (let y = 0; y < SKY_H; y++) {
      const up = Math.sin(rowElevation(y))
      for (let x = 0; x < SKY_W; x++) {
        const toSun = Math.cos((x / (SKY_W - 1)) * Math.PI) * Math.cos(rowElevation(y)) * Math.cos(elevation) + up * sinE
        const at = (y * SKY_W + x) * 4
        const k = day * (0.62 + 0.38 * up) * (0.86 + 0.28 * smooth(-0.2, 1, toSun))
        for (let c = 0; c < 3; c++) table[at + c] = air.veil[c] * k
        table[at + 3] = 1
      }
    }
    // A bright patch where the sun should be is all the direct light there is.
    for (let c = 0; c < 3; c++) sun[c] = air.veil[c] * day * 0.5
  } else if (air) {
    const R = site.radiusKm
    const T = transmittance(air, R)
    const top = ceiling(air)
    const here: RGB = [0, 0, 0]
    lookup(T, air, R, 0.002, Math.max(sinE, -0.02), here)
    for (let c = 0; c < 3; c++) sun[c] = here[c] * power * disc

    // Light that has already bounced once fills in wherever the air is thick.
    const bounce: RGB = [0, 0, 0]
    for (let c = 0; c < 3; c++) {
      const s = air.ray[c] * air.hR + air.mie[c] * air.hM
      const e = s + air.abs[c] * air.hM
      const f = (s / Math.max(1e-9, e)) * (1 - Math.exp(-1.9 * e)) * 0.82
      bounce[c] = (f / (1 - f)) / (4 * Math.PI)
    }
    const cosE = Math.cos(elevation)
    const lit: RGB = [0, 0, 0]
    const wide: RGB = [0, 0, 0]
    const steps = 18
    for (let y = 0; y < SKY_H; y++) {
      const el = Math.max(0.0015, rowElevation(y))
      const up = Math.sin(el)
      const flat = Math.cos(el)
      const far = -R * up + Math.sqrt(R * R * (up * up - 1) + (R + top) ** 2)
      for (let x = 0; x < SKY_W; x++) {
        const along = Math.cos((x / (SKY_W - 1)) * Math.PI)
        const nu = along * flat * cosE + up * sinE
        const phase = 0.0596831 * (1 + nu * nu)
        let a = 0, b = 0, o = 0
        const A: RGB = [0, 0, 0]
        const B: RGB = [0, 0, 0]
        let alpha = 1
        for (let k = 0; k < steps; k++) {
          const t = far * ((k + 0.5) / steps) ** 2
          const dt = (far * (2 * k + 1)) / (steps * steps)
          const r = Math.sqrt(R * R + t * t + 2 * R * t * up)
          const h = Math.max(0, r - R)
          const dR = Math.exp(-h / air.hR) * dt
          const dM = Math.exp(-h / air.hM) * dt
          a += dR * 0.5
          b += dM * 0.5
          o += Math.max(0, 1 - Math.abs(h - 25) / 15) * dt * air.ozone
          const mu = (R * sinE + t * nu) / r
          lookup(T, air, R, h, mu, lit)
          lookup(T, air, R, h + air.hR * 1.5, mu + 0.03, wide)
          alpha = 1
          for (let c = 0; c < 3; c++) {
            const through = Math.exp(
              -(air.ray[c] * a + (air.mie[c] + air.abs[c]) * b + [0.00065, 0.00188, 0.000085][c] * o),
            )
            A[c] += through * (air.ray[c] * dR * (lit[c] * phase + wide[c] * bounce[c]) + air.mie[c] * dM * wide[c] * bounce[c])
            B[c] += through * air.mie[c] * dM * lit[c]
            alpha = Math.min(alpha, through)
          }
          a += dR * 0.5
          b += dM * 0.5
        }
        const at = (y * SKY_W + x) * 4
        const up2 = at + SKY_W * SKY_H * 4
        for (let c = 0; c < 3; c++) {
          table[at + c] = A[c] * power
          table[up2 + c] = B[c] * power
        }
        table[at + 3] = 1 - alpha
      }
    }
  } else {
    for (let c = 0; c < 3; c++) sun[c] = power * disc
  }

  // Upper air glows faintly all night, which is what hills stand out against.
  if (air) {
    for (let i = 0; i < SKY_W * SKY_H * 4; i += 4) {
      table[i] += 0.00016
      table[i + 1] += 0.00022
      table[i + 2] += 0.00036
    }
  }

  // Integrate the table over the dome for the light it casts on level ground.
  for (let y = 0; y < SKY_H - 1; y++) {
    const el = (rowElevation(y) + rowElevation(y + 1)) / 2
    const band = rowElevation(y + 1) - rowElevation(y)
    const weight = Math.sin(el) * Math.cos(el) * band * ((2 * Math.PI) / SKY_W)
    for (let x = 0; x < SKY_W; x++) {
      const at = (y * SKY_W + x) * 4
      const nu = Math.cos(((x + 0.5) / SKY_W) * Math.PI) * Math.cos(el) * Math.cos(elevation) + Math.sin(el) * sinE
      for (let c = 0; c < 3; c++) {
        const dust = air ? henyey(nu, air.g[c]) : 0
        sky[c] += (table[at + c] + table[at + c + SKY_W * SKY_H * 4] * dust) * weight
      }
    }
  }
  // Starlight, airglow, or a planet over the horizon: never quite nothing.
  const night = [0.011, 0.014, 0.021]
  for (let c = 0; c < 3; c++) sky[c] += night[c] * (air ? 1 : 2.5)

  const { soil, grass } = site.color
  const ground = Math.max(0.1, lum(soil) * (1 - site.grass) + lum(grass) * site.grass)
  // Ice should look bright and lava dark, so only half allow for the ground.
  const seen = 0.2 * (ground / 0.2) ** 0.55
  let key = (seen * (lum(sun) * Math.max(0.2, sinE) + lum(sky))) / Math.PI
  // Facing a low sun the sky is the bright thing in view, and eyes follow it.
  let glare = 0
  let n = 0
  for (let y = 4; y < SKY_H * 0.62; y += 3) {
    for (let x = 0; x < SKY_W * 0.3; x += 2, n++) {
      const at = (y * SKY_W + x) * 4
      const el = rowElevation(y)
      const nu = Math.cos((x / (SKY_W - 1)) * Math.PI) * Math.cos(el) * Math.cos(elevation) + Math.sin(el) * sinE
      const c = [0, 1, 2].map((k) => table[at + k] + table[at + k + SKY_W * SKY_H * 4] * (air ? henyey(nu, air.g[k]) : 0)) as RGB
      glare += lum(c)
    }
  }
  if (!air?.veil) key = Math.max(key, (glare / n) * 0.55 * smooth(0.42, 0.14, elevation))
  // Eyes adapt, but not all the way: dusk must still look like dusk.
  const reference = (0.3 * E0) / Math.PI
  const exposure = (air?.gloom ?? 1) * (0.36 / reference) * (reference / Math.max(0.0009, key)) ** 0.84
  return {
    table, sun, sky, exposure,
    haze: air ? ([0, 1, 2].map((c) => (air.ray[c] + air.mie[c] + air.abs[c]) / 1000) as RGB) : [0, 0, 0],
  }
}

export function henyey(nu: number, g: number): number {
  return (0.0795775 * (1 - g * g)) / Math.pow(1 + g * g - 2 * g * nu, 1.5)
}
