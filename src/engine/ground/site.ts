/**
 * Where you are standing: one landing site, described in real units.
 *
 * The globe is a ball of radius one with relief exaggerated a hundredfold, which
 * is right for something you hold in your hand and wrong for something you stand
 * on. A site is the same world in metres and kilometres: how far off the horizon
 * is, what the ground is made of, what the air does to light, what grew there.
 *
 * Pure data, derived from the world's params alone, so the same world always has
 * the same ground. Measured bodies are described from what landers and flybys
 * returned; everything else follows its palette, its sliders and its climate.
 */
import { isGas, PALETTES } from '../palettes'
import type { PlanetParams, PresetKey, RockyPalette } from '../types'
import { ecosystemStyleFor } from '../v2/ecosystems'

export type RGB = [number, number, number]

/** Air as scattering coefficients at the ground, per kilometre. */
export interface Air {
  /** Molecular scattering and its scale height in km. */
  ray: RGB
  hR: number
  /** Dust or droplets: scattering, absorption, scale height, forward bias. */
  mie: RGB
  abs: RGB
  hM: number
  g: RGB
  /** Earth's ozone column, which is what keeps twilight blue overhead. */
  ozone: number
  /**
   * Air so thick that nothing above it is visible as itself. The whole sky is
   * one glowing ceiling of this colour and the ground has no shadows.
   */
  veil?: RGB
  /** How far short of daylight the brightest noon down here falls. */
  gloom?: number
}

/** Landform heights in metres; zero or absent means the process never ran here. */
export interface Landforms {
  hills: number
  mountains: number
  /** 1 is freshly eroded alpine rock, 0 is a slumped lunar massif. */
  sharp: number
  dunes: number
  craters: number
  mesas: number
  /** Europa's paired pressure ridges. */
  ridges: number
  grooves: number
  cells: number
  /** Cracked crust with molten rock in the seams. */
  lava: number
  /** Breadth of open water: 0 none, 1 a sea to the horizon. */
  basin: number
}

export interface Site {
  key: string
  preset: PresetKey
  seed: number
  radiusKm: number
  air: Air | null
  land: Landforms
  color: {
    soil: RGB
    soil2: RGB
    rock: RGB
    rock2: RGB
    snow: RGB
    grass: RGB
    wood: RGB
    stain: RGB
  }
  /** Light given off by stained ground, for lava. */
  glow: RGB
  /** Horizontal banding in exposed rock. */
  strata: number
  /** Wind ripples on loose ground. */
  ripples: number
  /** Flat broken slabs, as the Venera landers photographed. */
  plates: number
  /** 1 for airless regolith, which scatters light back the way it came. */
  lunar: number
  /** Sheen of ice or wet rock. */
  gloss: number
  /** Height above which snow lies, in metres. Negative covers everything. */
  snowline: number
  grass: number
  trees: number
  rocks: { count: number; size: number; round: number }
  water: { color: RGB; frozen: boolean } | null
  clouds: number
  /** Sunlight arriving above the air, in Earth's. */
  flux: number
  /** Angular radius of the star, radians. */
  sunRadius: number
}

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export function rgb(hex: number): RGB {
  return [linear(((hex >> 16) & 255) / 255), linear(((hex >> 8) & 255) / 255), linear((hex & 255) / 255)]
}
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k]
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))

/** Mean radii in km. An invented world is taken to be about Earth's size. */
const RADIUS: Partial<Record<PresetKey, number>> = {
  mercury: 2440, venus: 6052, mars: 3390, noachian: 3390, pluto: 1188, luna: 1737, io: 1822,
  europa: 1561, ganymede: 2634, titan: 2575, enceladus: 252, triton: 1353, pandora: 5724,
}

/** Sea-level Earth air, the yardstick the sculpted skies are scaled from. */
const EARTH: Air = {
  ray: [0.0058, 0.0135, 0.0331], hR: 8, mie: [0.004, 0.004, 0.004], abs: [0.0004, 0.0004, 0.0004],
  hM: 1.2, g: [0.76, 0.76, 0.76], ozone: 1,
}

/** A clear sky that comes out the given colour, as thick as `density` Earths. */
function skyLike(hex: number, density: number, dust = 0.004): Air {
  const c = rgb(hex)
  const top = Math.max(...c)
  return {
    ...EARTH,
    ray: c.map((v) => 0.0331 * density * Math.max(0.05, v / top) ** 0.95) as RGB,
    mie: [dust, dust, dust],
    abs: [dust * 0.1, dust * 0.1, dust * 0.1],
    ozone: 0,
  }
}

/**
 * Air we have measured. Anything not listed here and not sculpted has none.
 *
 * Mars is the interesting one: its dust absorbs blue and throws what blue is
 * left sharply forward, so the sky is butterscotch by day while the sunset is
 * blue around the sun. Both follow from the numbers; neither is painted in.
 */
const AIR: Partial<Record<PresetKey, Air>> = {
  mars: {
    ray: [0.0001, 0.00026, 0.0006], hR: 11, mie: [0.041, 0.034, 0.027], abs: [0.001, 0.0068, 0.0165],
    hM: 11, g: [0.62, 0.67, 0.79], ozone: 0,
  },
  // The ceiling is at 48 km and the air below it is clear but very dense.
  venus: {
    ray: [0.012, 0.03, 0.075], hR: 16, mie: [0, 0, 0], abs: [0, 0, 0], hM: 16, g: [0, 0, 0], ozone: 0,
    veil: rgb(0xd99a52),
  },
  titan: {
    ray: [0.03, 0.04, 0.05], hR: 21, mie: [0.05, 0.05, 0.05], abs: [0, 0, 0], hM: 40, g: [0, 0, 0], ozone: 0,
    veil: rgb(0xcf9c5c), gloom: 0.62,
  },
  // New Horizons' blue layers: micrometre haze hugging a very small world.
  pluto: { ...skyLike(0x9fc9ec, 0.028, 0.0005), hR: 30, hM: 50 },
  triton: { ...skyLike(0xc4d0e8, 0.05, 0.0004), hR: 14, hM: 20 },
  erid: {
    ray: [0.05, 0.06, 0.08], hR: 20, mie: [0.12, 0.12, 0.12], abs: [0, 0, 0], hM: 20, g: [0, 0, 0], ozone: 0,
    veil: scale(rgb(0x9c8a6a), 0.2),
  },
  adrian: {
    ray: [0.02, 0.026, 0.034], hR: 14, mie: [0.05, 0.05, 0.05], abs: [0, 0, 0], hM: 14, g: [0, 0, 0], ozone: 0,
    veil: rgb(0xe0a05e),
  },
  // Methane haze: an orange veil thin enough to see the sun through.
  archean: {
    ray: [0.005, 0.009, 0.016], hR: 8, mie: [0.1, 0.074, 0.044], abs: [0.002, 0.02, 0.055], hM: 7,
    g: [0.6, 0.6, 0.66], ozone: 0,
  },
  noachian: {
    ray: [0.0045, 0.0095, 0.021], hR: 11, mie: [0.017, 0.016, 0.0135], abs: [0.0005, 0.0017, 0.0044], hM: 6,
    g: [0.7, 0.7, 0.74], ozone: 0,
  },
}
const AIRLESS = new Set<PresetKey>(['mercury', 'luna', 'io', 'europa', 'ganymede', 'enceladus'])

const FLAT: Landforms = {
  hills: 0, mountains: 0, sharp: 1, dunes: 0, craters: 0, mesas: 0, ridges: 0, grooves: 0, cells: 0,
  lava: 0, basin: 0,
}

interface Kit {
  land?: Partial<Landforms>
  soil?: number
  soil2?: number
  rock?: number
  rock2?: number
  snow?: number
  stain?: number
  glow?: RGB
  strata?: number
  ripples?: number
  plates?: number
  lunar?: number
  gloss?: number
  snowline?: number
  rocks?: Partial<Site['rocks']>
}

/** What each kind of ground is made of, and which processes shaped it. */
const KITS: Partial<Record<PresetKey, Kit>> = {
  temperate: { land: { hills: 46, mountains: 2100 }, rock: 0x7d766c, rock2: 0x55514c, snowline: 1050, rocks: { count: 500, size: 0.5, round: 0.45 } },
  pandora: { land: { hills: 60, mountains: 900, mesas: 420 }, rock: 0x6a6f66, rock2: 0x474c48, snowline: 5000, rocks: { count: 420, size: 0.6, round: 0.5 } },
  desert: { land: { hills: 14, dunes: 17, mesas: 260, mountains: 500 }, soil: 0xd8a868, soil2: 0xc48d55, rock: 0xa9663f, rock2: 0x7c432a, strata: 1, ripples: 1, snowline: 9000, rocks: { count: 500, size: 0.4, round: 0.2 } },
  ice: { land: { hills: 26, mountains: 2300 }, soil: 0xe9f0f6, soil2: 0xc6d9e8, rock: 0x6d747d, rock2: 0x474d56, ripples: 0.55, snowline: -50, gloss: 0.25, rocks: { count: 420, size: 0.7, round: 0.15 } },
  lava: { land: { hills: 18, mountains: 1700, lava: 1 }, soil: 0x2c2725, soil2: 0x453a35, rock: 0x3b3230, rock2: 0x211d1c, stain: 0x1c1412, glow: [9, 1.55, 0.12], gloss: 0.12, snowline: 9000, rocks: { count: 1900, size: 0.5, round: 0 } },
  candy: { land: { hills: 70, mountains: 1100, sharp: 0.35 }, rock: 0xa58ac9, rock2: 0x7d62a8, snowline: 700, rocks: { count: 300, size: 0.5, round: 0.9 } },

  luna: { land: { hills: 34, mountains: 1500, sharp: 0, craters: 1 }, soil: 0x8f8b85, soil2: 0x77736e, rock: 0xa5a099, rock2: 0x7f7a74, lunar: 1, rocks: { count: 1500, size: 0.42, round: 0.1 } },
  mercury: { land: { hills: 40, mountains: 1300, sharp: 0, craters: 1 }, soil: 0x837a73, soil2: 0x6a615b, rock: 0x988d84, rock2: 0x6f655e, lunar: 1, rocks: { count: 1300, size: 0.42, round: 0.1 } },
  venus: { land: { hills: 22, mountains: 900, sharp: 0.3 }, soil: 0x6d6259, soil2: 0x57504a, rock: 0x756a60, rock2: 0x4b443e, plates: 1, rocks: { count: 2100, size: 0.34, round: 0 } },
  mars: { land: { hills: 18, mountains: 900, sharp: 0.4, craters: 0.4, dunes: 1.5, mesas: 330 }, soil: 0xb28360, soil2: 0x92664a, rock: 0x80604e, rock2: 0x54423a, strata: 0.8, ripples: 0.7, rocks: { count: 2700, size: 0.46, round: 0.1 } },
  noachian: { land: { hills: 26, mountains: 1000, sharp: 0.7, craters: 0.35, mesas: 260 }, soil: 0xa9714e, soil2: 0x87543a, rock: 0x74503e, rock2: 0x4c382f, strata: 0.8, ripples: 0.2, rocks: { count: 1900, size: 0.45, round: 0.35 } },
  archean: { land: { hills: 36, mountains: 700, sharp: 0.8 }, soil: 0x4b443e, soil2: 0x37322e, rock: 0x45403b, rock2: 0x2a2725, gloss: 0.15, rocks: { count: 2200, size: 0.6, round: 0.3 } },
  proterozoic: { land: { hills: 40, mountains: 1300 }, soil: 0xa67a5b, soil2: 0x8a5f45, rock: 0x85654f, rock2: 0x5b4437, strata: 0.6, rocks: { count: 1900, size: 0.5, round: 0.4 } },

  // Sulphur frosts over black silicate flows, and the steepest mountains known.
  io: { land: { hills: 12, mountains: 5200, sharp: 0.75 }, soil: 0xd9c98a, soil2: 0xb9954d, rock: 0xa4945f, rock2: 0x6c5f41, stain: 0x3a2a20, snow: 0xf2ecd6, snowline: 2600, rocks: { count: 900, size: 0.4, round: 0.1 } },
  europa: { land: { hills: 5, ridges: 120 }, soil: 0xdfe3e5, soil2: 0xc3cad0, rock: 0xe4ebf1, rock2: 0xa9b9c8, stain: 0x8a5a41, gloss: 0.6, plates: 0.4, lunar: 0.4, rocks: { count: 1300, size: 0.6, round: 0 } },
  ganymede: { land: { hills: 22, grooves: 150, craters: 0.6 }, soil: 0x9c9488, soil2: 0x766d62, rock: 0xc4beb4, rock2: 0x8f877c, gloss: 0.2, lunar: 0.7, rocks: { count: 1200, size: 0.5, round: 0.1 } },
  enceladus: { land: { hills: 16, grooves: 90, mountains: 420, sharp: 0.2, craters: 0.15 }, soil: 0xf3f6f8, soil2: 0xdfe9f0, rock: 0xe6f0f7, rock2: 0xbcd3e2, gloss: 0.5, lunar: 0.3, rocks: { count: 1000, size: 0.8, round: 0.05 } },
  triton: { land: { hills: 12, cells: 130 }, soil: 0xe0cfc4, soil2: 0xc6a998, rock: 0xd8d3d2, rock2: 0xa99c99, stain: 0x5c4a44, gloss: 0.35, rocks: { count: 800, size: 0.5, round: 0.1 } },
  // Water-ice mountains, as hard as rock at these temperatures, above nitrogen plains.
  pluto: { land: { hills: 14, mountains: 2700, sharp: 0.85, cells: 22 }, soil: 0xeadfce, soil2: 0xc29a78, rock: 0x927c6c, rock2: 0x6a584d, snow: 0xf4ede2, gloss: 0.3, snowline: 1500, rocks: { count: 900, size: 0.7, round: 0.1 } },
  // Huygens came down on a floodplain of ice cobbles rounded by liquid methane.
  titan: { land: { hills: 34, mountains: 420, sharp: 0.9 }, soil: 0x62533f, soil2: 0x4a3f31, rock: 0x94836a, rock2: 0x6d6150, gloss: 0.1, rocks: { count: 2600, size: 0.15, round: 1 } },

  erid: { land: { hills: 40, mountains: 900 }, soil: 0x7b7060, soil2: 0x5e564a, rock: 0x6f6658, rock2: 0x4a443b, plates: 0.5, rocks: { count: 1500, size: 0.5, round: 0.2 } },
  adrian: { land: { hills: 40, mountains: 1100, mesas: 200 }, soil: 0xa98a6b, soil2: 0x856a50, rock: 0x7c624c, rock2: 0x554334, strata: 0.5, rocks: { count: 1600, size: 0.5, round: 0.2 } },
}

/** How strongly each brush reached the landing site. Mirrors `sculpt`. */
function brushed(p: PlanetParams, at: readonly [number, number, number]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const { tool, radius, points } of p.strokes ?? []) {
    const edge = Math.cos(radius)
    let dot = edge
    for (const q of points) dot = Math.max(dot, q[0] * at[0] + q[1] * at[1] + q[2] * at[2])
    const t = Math.min(1, (dot - edge) / (1 - edge))
    out[tool] = Math.max(out[tool] ?? 0, t * t * (3 - 2 * t))
  }
  return out
}

/** The fixed landing site, as a direction in the planet's own frame. */
export const LANDING: readonly [number, number, number] = (() => {
  const l = Math.hypot(0.23, 0.973)
  return [0.23 / l, 0, 0.973 / l]
})()

/**
 * Describe the ground under the landing site of a rocky world.
 *
 * Gas giants have none, and asking for one is a caller's mistake.
 */
export function siteFor(p: PlanetParams): Site {
  const palette = PALETTES[p.preset] ?? PALETTES.temperate
  if (isGas(palette)) throw new Error(`${p.preset} has no surface to stand on`)
  const pal = palette as RockyPalette
  const kit = KITS[p.preset] ?? KITS.temperate!
  const measured = p.preset in RADIUS && p.preset !== 'pandora' && p.preset !== 'noachian'
  const edits = brushed(p, LANDING)
  const raise = edits.Raise ?? 0
  const freeze = edits.Freeze ?? 0
  const life = edits['Seed life'] ?? 0

  const climate = p.climate
  const meanK = climate?.meanSurfaceTemperatureK ?? 288
  const liquid = climate?.liquidWater ?? 1
  const living = p.preset === 'temperate' || p.preset === 'pandora' || p.preset === 'candy'
  const vegetation = living
    ? clamp((climate?.vegetationPotential ?? 1) * 1.5) * (meanK > 330 || meanK < 262 ? 0 : 1) * (1 - freeze)
    : 0
  const grass = clamp(Math.max(vegetation, p.preset === 'temperate' || p.preset === 'proterozoic' ? life : 0))

  // Only worlds whose sea really is water (or was) get a shore. Titan's lakes
  // are at the poles and Europa's ocean is under the floor.
  const wet = ['temperate', 'pandora', 'candy', 'desert', 'ice', 'archean', 'proterozoic', 'noachian'].includes(p.preset)
  const sea = wet ? clamp((p.water || 0) + (edits.Flood ?? 0) * 0.5 - raise * 0.3) : 0
  const basin = sea > 0.2 && meanK < 372 ? clamp((sea - 0.2) / 0.55) : 0
  const frozen = liquid < 0.35 || freeze > 0.3

  const rise = 0.45 + (p.mountains || 0) * 1.1 + raise * 0.9
  const relief = 0.6 + (p.roughness || 0) * 0.8
  const base = { ...FLAT, ...kit.land }
  const land: Landforms = {
    ...base,
    hills: base.hills * relief,
    mountains: base.mountains * rise,
    mesas: base.mesas * (0.7 + (p.mountains || 0) * 0.6),
    craters: Math.max(base.craters, (edits.Impact ?? 0) * 0.8),
    basin,
  }

  const style = ecosystemStyleFor(p.seed, p.preset)
  const real = p.preset === 'temperate' && !!p.texture
  const grassColor = real ? rgb(0x6b7347) : rgb(style?.grass ?? pal.low)
  const woodColor = real ? rgb(0x2c4024) : rgb(style?.woodland ?? pal.mid)
  const soil = rgb(kit.soil ?? (living ? (style?.beach ?? pal.sand) : pal.sand))
  const soil2 = rgb(kit.soil2 ?? (living ? (style?.rock ?? pal.high) : pal.low))

  // A chilled world is snowed under from the mountains down.
  const cold = measured || p.preset === 'ice' ? 0 : clamp((283 - meanK) / 26)
  const snowline = (kit.snowline ?? 99999) * (1 - cold) - 60 * cold - freeze * 2000

  let air: Air | null
  const tint = p.atmoColor ?? pal.atmo
  if (AIRLESS.has(p.preset)) air = null
  else if (AIR[p.preset]) air = AIR[p.preset]!
  else if (real && p.atmoColor == null) air = EARTH
  else if ((p.glow ?? 0.5) <= 0.02) air = null
  else if (p.preset === 'lava') {
    air = { ...skyLike(tint, 0.35), mie: [0.05, 0.034, 0.024], abs: [0.01, 0.026, 0.038], hM: 3 }
  } else air = skyLike(tint, 0.55 + (p.glow ?? 0.5) * 0.8, (0.003 + (p.glow ?? 0.5) * 0.004) * (p.preset === 'desert' ? 4 : 1))

  const flux = climate?.stellarFlux ?? 1
  return {
    key: [
      p.preset, p.seed, p.texture ? 'map' : 'made', p.mountains, p.roughness, p.water, p.ice, p.glow, p.clouds,
      p.atmoColor ?? '', Math.round(meanK), Math.round(liquid * 20), flux.toPrecision(3),
      JSON.stringify(edits),
    ].join(':'),
    preset: p.preset,
    seed: p.seed | 0,
    radiusKm: RADIUS[p.preset] ?? 6371,
    air,
    land,
    color: {
      soil, soil2,
      rock: rgb(kit.rock ?? pal.high),
      rock2: rgb(kit.rock2 ?? pal.mid),
      snow: rgb(kit.snow ?? 0xf1f5fa),
      grass: grassColor,
      wood: woodColor,
      stain: rgb(kit.stain ?? 0x4a3a30),
    },
    glow: kit.glow ?? [0, 0, 0],
    strata: kit.strata ?? 0.15,
    ripples: kit.ripples ?? 0,
    plates: kit.plates ?? 0,
    lunar: kit.lunar ?? 0,
    gloss: kit.gloss ?? 0.04,
    snowline,
    grass: grass * (1 - cold),
    trees: grass * (1 - cold) * (p.preset === 'candy' ? 0.35 : 1),
    rocks: { count: 800, size: 0.5, round: 0.2, ...kit.rocks },
    water: basin > 0
      ? { color: mix(rgb(style?.water ?? pal.water), rgb(style?.deepWater ?? pal.deep), 0.45), frozen }
      : null,
    clouds: air && !air.veil && p.preset !== 'mars' && p.preset !== 'pluto' && p.preset !== 'triton' ? clamp(p.clouds || 0) : 0,
    flux,
    // Half a degree from Earth; nearer stars are wider exactly as they are brighter.
    sunRadius: clamp(0.00465 * Math.sqrt(flux), 0.0004, 0.05),
  }
}
