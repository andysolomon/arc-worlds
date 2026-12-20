/// <reference types="node" />
/**
 * A saved or shared world reopens as the world that was saved.
 *
 * Property tests over the worlds the editor's controls can make, saved and
 * reopened each way the app does it: the unsaved draft, a share link, the
 * gallery, and the copy kept on this device when the gallery can't be reached.
 * The link and the gallery go through the real client calls in api.ts and the
 * real handlers in api/worlds, with only the database stood in for; the device
 * copy through local-library.ts. This is the claim `world-reopens-as-saved` in
 * `.agents/skills/formal-arc-worlds`: its `check.mjs` runs this file with
 * FORMAL_REPORT set and reads the results. Without it this is an ordinary part
 * of the suite, where a known finding is expected to fail.
 *
 * FC_SEED and FC_RUNS choose another seed or more runs.
 */
import { appendFileSync, readdirSync } from 'node:fs'
import * as fc from 'fast-check'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import worldsHandler from '../../api/worlds/index'
import worldHandler from '../../api/worlds/[slug]'
import { ANCIENT, FICTION, MOONS, PRESETS, SOLAR } from '../data/presets'
import { brushes, pointBudget, pointCount, type Point, type Stroke } from '../engine/brush'
import { CURRENT_GENERATOR_VERSION, type PlanetParams, type PresetKey, type TerrainNoiseType } from '../engine/types'
import { terrainV2CanonicalKey } from '../engine/v2/model'
import { getWorld, listWorlds, saveWorld } from './api'
import { historyAt, timelines, type HistoryBody } from './history'
import { localItems, saveLocal } from './local-library'
import { CURRENT_PARAMS, DEFAULT_PARAMS, WORLD_NAME_MAX, cloneName, sanitize, seedFromField, serialize, surprise } from './params'

const SEED = Number(process.env.FC_SEED) || 7
const RUNS = Number(process.env.FC_RUNS) || 2000

/* --- the outside: storage, the network and the database ------------------ */

/** The worlds table. jsonb keeps what JSON can hold, so a row is stored as JSON. */
const table = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }))

vi.mock('../../db/index.js', () => {
  // Every query here reads one table holding the one world just saved.
  const query = () => {
    const q: Record<string, unknown> = {}
    for (const step of ['from', 'where', 'orderBy', 'limit']) q[step] = () => q
    q.then = (ok: (rows: unknown[]) => unknown, bad: (e: unknown) => unknown) =>
      Promise.resolve(table.rows.slice()).then(ok, bad)
    return q
  }
  return {
    getDb: () => ({
      insert: () => ({
        values: (values: Record<string, unknown>) => ({
          returning: async () => {
            const row = JSON.parse(JSON.stringify({ ...values, createdAt: new Date(0).toISOString() }))
            table.rows.unshift(row)
            return [row]
          },
        }),
      }),
      select: () => query(),
    }),
  }
})

const storage = new Map<string, string>()
const localStorageStub = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, String(v)),
  removeItem: (k: string) => void storage.delete(k),
  clear: () => storage.clear(),
  key: (i: number) => [...storage.keys()][i] ?? null,
  get length() {
    return storage.size
  },
}

/** fetch, routed to the real API handlers as Vercel calls them: a parsed JSON body and lowercase headers. */
async function route(url: string, init: RequestInit = {}): Promise<Response> {
  const u = new URL(url, 'https://arc-worlds.test')
  const headers = Object.fromEntries(
    Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]),
  )
  const query: Record<string, string> = Object.fromEntries(u.searchParams)
  const req = { method: init.method ?? 'GET', headers, query, body: init.body ? JSON.parse(String(init.body)) : undefined }
  const res = {
    code: 200,
    body: '',
    setHeader: () => res,
    status(code: number) {
      res.code = code
      return res
    },
    json(body: unknown) {
      res.body = JSON.stringify(body)
      return res
    },
  }
  const one = u.pathname.match(/^\/api\/worlds\/([^/]+)$/)
  if (one) {
    query.slug = decodeURIComponent(one[1])
    await worldHandler(req as never, res as never)
  } else if (u.pathname === '/api/worlds') {
    await worldsHandler(req as never, res as never)
  } else {
    throw new Error(`nothing serves ${u.pathname}`)
  }
  return new Response(res.body, { status: res.code, headers: { 'content-type': 'application/json' } })
}

beforeAll(() => {
  vi.stubGlobal('localStorage', localStorageStub)
  vi.stubGlobal('fetch', route)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/* --- what a person can make ---------------------------------------------- */

const REFERENCES = [...SOLAR, ...MOONS, ...ANCIENT, ...FICTION]
const ORBIT_SLIDERS = [
  'mountains', 'water', 'roughness', 'clouds', 'ice', 'glow', 'lightAz', 'lightEl', 'spinSpeed',
  'ringInner', 'ringWidth', 'ringGap', 'ringTilt', 'ringOpacity',
] as const
/** The Sculpt panel's fine sliders, each as it turns the slider's 0..1 into a value. */
const FINE_SLIDERS = {
  terrainAmplitude: (v: number) => v * 2,
  terrainSharpness: (v: number) => 0.1 + v * 5.9,
  terrainOffset: (v: number) => -1 + v * 2,
  terrainPeriod: (v: number) => 0.08 + v * 2.92,
  terrainPersistence: (v: number) => 0.05 + v * 0.95,
  terrainLacunarity: (v: number) => 1 + v * 3,
  terrainOctaves: (v: number) => Math.round(1 + v * 9),
  bumpStrength: (v: number) => v * 2,
  bumpOffset: (v: number) => v * 0.02,
} as const
type FineKey = keyof typeof FINE_SLIDERS
/** App.tsx's FINE_TERRAIN_KEYS: editing one moves the world to the current generator. */
const FINE_TERRAIN_KEYS = new Set<string>([...Object.keys(FINE_SLIDERS), 'terrainType', 'terrainLayers'])

type Start =
  | { kind: 'new' }
  | { kind: 'type'; key: PresetKey; seed: number }
  | { kind: 'body'; seed: number; preset?: PresetKey }
  | { kind: 'reference'; index: number }
  | { kind: 'clone'; index: number; seed: number }
  | { kind: 'branch'; world: HistoryBody; age: number; seed: number }
  | { kind: 'opened'; payload: unknown }

type Edit =
  | { kind: 'slider'; key: (typeof ORBIT_SLIDERS)[number]; v: number }
  | { kind: 'fine'; key: FineKey; v: number }
  | { kind: 'terrainType'; type: TerrainNoiseType }
  | { kind: 'layer'; index: number; part: 'transition' | 'blend' | 'colour' | 'red' | 'green' | 'blue'; v: number; colour: number }
  | { kind: 'atmosphere'; colour: number | null }
  | { kind: 'spin'; dir: 1 | -1 }
  | { kind: 'rings'; on: boolean }
  | { kind: 'ringN'; n: number }
  | { kind: 'moons'; n: number }
  | { kind: 'seed'; typed: string }
  | { kind: 'reroll'; seed: number }
  | { kind: 'preset'; key: PresetKey }
  | { kind: 'stroke'; tool: Stroke['tool']; radius: string; points: Point[] }
  | { kind: 'undo' }
  | { kind: 'name'; name: string }
  | { kind: 'clone'; seed: number }

type Way = 'draft' | 'link' | 'gallery' | 'device'

interface World {
  name: string
  params: PlanetParams
  locked: boolean
}

const unit = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(0, 1) },
  { weight: 6, arbitrary: fc.double({ min: 0, max: 1, noNaN: true }) },
)

/** What people type into the Seed field: short seeds, long ones, and the odd mistake. */
const typedSeed = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: 0, max: 999_999 }).map(String) },
  { weight: 2, arbitrary: fc.stringMatching(/^[1-9][0-9]{6,15}$/) },
  { weight: 1, arbitrary: fc.constantFrom('', '0', '-42', '12.5', '007', '1e6', '999999.9', '99999999999999999999999') },
)

/** What people type into the Name field: anything printable, sometimes long, with spaces at either end. */
const typedName = fc.oneof(
  { weight: 4, arbitrary: fc.string({ unit: 'grapheme', maxLength: 30 }) },
  { weight: 2, arbitrary: fc.string({ unit: 'grapheme-ascii', minLength: 40, maxLength: 90 }) },
  { weight: 1, arbitrary: fc.constantFrom('', '   ', '  Peachmoss  ', 'Ünïcødé wörld 🌍', '🌍'.repeat(40)) },
)

/** A point the brush takes from a ray hit on the unit sphere: Three's Vector3.normalize. */
const brushPoint = fc
  .tuple(fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }), fc.double({ min: -1, max: 1, noNaN: true }))
  .map(([x, y, z]): Point => {
    const length = Math.sqrt(x * x + y * y + z * z)
    if (length < 1e-9) return [0, 0, 1]
    const s = 1 / length
    return [x * s, y * s, z * s]
  })

const presetKey = fc.constantFrom(...PRESETS.map((p) => p.key))

const editArb: fc.Arbitrary<Edit> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('slider' as const), key: fc.constantFrom(...ORBIT_SLIDERS), v: unit }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant('fine' as const), key: fc.constantFrom(...(Object.keys(FINE_SLIDERS) as FineKey[])), v: unit }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('terrainType' as const), type: fc.constantFrom<TerrainNoiseType>('fractal', 'ridged', 'plates') }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('layer' as const),
      index: fc.integer({ min: 0, max: 4 }),
      part: fc.constantFrom('transition' as const, 'blend' as const, 'colour' as const, 'red' as const, 'green' as const, 'blue' as const),
      v: unit,
      colour: fc.integer({ min: 0, max: 0xffffff }),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('atmosphere' as const), colour: fc.option(fc.constantFrom(0x8fc7ff, 0xffb070, 0x9ff0c8, 0xf5a3c7, 0xb49cff)) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('spin' as const), dir: fc.constantFrom<1 | -1>(1, -1) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('rings' as const), on: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('ringN' as const), n: fc.integer({ min: 1, max: 4 }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('moons' as const), n: fc.integer({ min: 0, max: 3 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('seed' as const), typed: typedSeed }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('reroll' as const), seed: fc.integer({ min: 0, max: 99_998 }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('preset' as const), key: presetKey }) },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('stroke' as const),
      tool: fc.constantFrom(...brushes),
      // The Size range input: 0.12 to 0.45 in steps of 0.01, read with +e.target.value.
      radius: fc.integer({ min: 12, max: 45 }).map((k) => (k / 100).toFixed(2)),
      points: fc.array(brushPoint, { minLength: 1, maxLength: 90 }),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'undo' as const }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('name' as const), name: typedName }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('clone' as const), seed: fc.integer({ min: 0, max: 99_998 }) }) },
)

/** A world as it was saved, perhaps by an older app or by hand: near-valid values, wrong types and junk. */
const payloadArb: fc.Arbitrary<unknown> = (() => {
  const junk = fc.oneof(fc.jsonValue({ maxDepth: 2 }), fc.double(), fc.integer(), fc.constant(null))
  const near = fc.oneof(fc.double({ min: -2, max: 1_200_000, noNaN: true }), fc.integer({ min: -5, max: 0x1000000 }), junk)
  const keys = [...Object.keys(DEFAULT_PARAMS), 'terrainSeed']
  const layer = fc.record({ transition: near, blend: near, color: near }, { requiredKeys: [] })
  const stroke = fc.record({
    tool: fc.oneof({ weight: 4, arbitrary: fc.constantFrom(...brushes) }, { weight: 1, arbitrary: junk }),
    radius: fc.oneof({ weight: 4, arbitrary: fc.double({ min: 0, max: 0.6, noNaN: true }) }, { weight: 1, arbitrary: near }),
    points: fc.oneof(
      { weight: 3, arbitrary: fc.array(fc.oneof(brushPoint, fc.array(near, { maxLength: 4 }), junk), { maxLength: 12 }) },
      // Long strokes, so that a world can hold more points than the brush's budget.
      { weight: 3, arbitrary: fc.array(brushPoint, { minLength: 60, maxLength: 300 }) },
      { weight: 1, arbitrary: junk },
    ),
  }, { requiredKeys: [] })
  const fields = Object.fromEntries(keys.map((k) => [k, near])) as Record<string, fc.Arbitrary<unknown>>
  return fc
    .record({
      ...fields,
      generatorVersion: fc.oneof({ weight: 4, arbitrary: fc.constant(2) }, { weight: 2, arbitrary: fc.constantFrom(1, '2') }, { weight: 1, arbitrary: junk }),
      preset: fc.oneof(fc.constantFrom(...REFERENCES.map((r) => r.key), ...PRESETS.map((p) => p.key)), junk),
      terrainType: fc.oneof(fc.constantFrom('fractal', 'ridged', 'plates'), junk),
      texture: fc.oneof(fc.constantFrom('images2k/earth.jpg', 'images2k/mars.jpg', 'images2k/../../secret.png', 'https://x.test/a.jpg'), junk),
      cloudTexture: fc.oneof(fc.constantFrom('images2k/earthclouds.png', 'images2k/nope.png'), junk),
      ringColor: fc.oneof(fc.integer({ min: 0, max: 0xffffff }), near),
      atmoColor: fc.oneof(fc.integer({ min: 0, max: 0xffffff }), near),
      rings: fc.oneof(fc.boolean(), junk),
      spinDir: fc.oneof(fc.constantFrom(1, -1), junk),
      terrainLayers: fc.oneof(fc.array(layer, { maxLength: 7 }), junk),
      strokes: fc.oneof({ weight: 3, arbitrary: fc.array(stroke, { maxLength: 12 }) }, { weight: 1, arbitrary: junk }),
    }, { requiredKeys: [] })
    .map((p) => JSON.parse(JSON.stringify(p)) as unknown)
})()

const startArb: fc.Arbitrary<Start> = fc.oneof(
  { weight: 2, arbitrary: fc.constant({ kind: 'new' as const }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('type' as const), key: presetKey, seed: fc.integer({ min: 0, max: 99_998 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('body' as const), seed: fc.integer({ min: 0, max: 99_998 }), preset: fc.option(presetKey, { nil: undefined }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('reference' as const), index: fc.integer({ min: 0, max: REFERENCES.length - 1 }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('clone' as const), index: fc.integer({ min: 0, max: REFERENCES.length - 1 }), seed: fc.integer({ min: 0, max: 99_998 }) }) },
  {
    weight: 1,
    arbitrary: fc.constantFrom(...(Object.keys(timelines) as HistoryBody[])).chain((world) =>
      fc.record({
        kind: fc.constant('branch' as const),
        world: fc.constant(world),
        age: fc.constantFrom(...timelines[world]),
        seed: fc.integer({ min: 100_000, max: 899_999 }),
      })),
  },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('opened' as const), payload: payloadArb }) },
)
/** For the properties about what a saved world holds: only worlds opened from a saved payload. */
const openedArb: fc.Arbitrary<Start> = fc.record({ kind: fc.constant('opened' as const), payload: payloadArb })
const editsArb = fc.array(editArb, { maxLength: 20 })
const wayArb = fc.constantFrom<Way>('draft', 'link', 'gallery', 'device')

/* --- doing it as the app does -------------------------------------------- */

function referenceParams(index: number): PlanetParams {
  const m = REFERENCES[index]
  return { ...CURRENT_PARAMS, ...m.params, generatorVersion: CURRENT_GENERATOR_VERSION, preset: m.key as PresetKey }
}

/** The world in the editor when it was opened, as App.tsx sets it up for each way in. */
function begin(start: Start): World {
  switch (start.kind) {
    case 'new':
      return { name: 'Peachmoss', params: CURRENT_PARAMS, locked: false }
    case 'type': {
      // openCatalogWorld, for a world type
      const p = PRESETS.find((x) => x.key === start.key)
      return { name: `New ${p?.label ?? start.key}`, params: { ...CURRENT_PARAMS, ...(p?.def ?? {}), preset: start.key, seed: start.seed }, locked: false }
    }
    case 'body': {
      // A rolled body of a system, visited: sanitize(b.params)
      const { params, name } = surprise(start.seed, start.preset)
      return { name, params: sanitize(params), locked: false }
    }
    case 'reference':
      // visitReference: a real world, read-only
      return { name: REFERENCES[start.index].name, params: referenceParams(start.index), locked: true }
    case 'clone':
      // cloneIntoWorlds
      return {
        name: cloneName(REFERENCES[start.index].name),
        params: { ...sanitize(referenceParams(start.index)), seed: start.seed, generatorVersion: CURRENT_GENERATOR_VERSION, texture: null, cloudTexture: null },
        locked: false,
      }
    case 'branch': {
      // takeMoment(true)
      const moment = historyAt(start.world, start.age)
      return {
        name: `${moment.name} branch`,
        params: { ...moment.params, terrainSeed: moment.params.terrainSeed ?? moment.params.seed, seed: start.seed, texture: null, cloudTexture: null },
        locked: false,
      }
    }
    case 'opened':
      return { name: 'Opened world', params: sanitize(start.payload), locked: false }
  }
}

/** App.tsx's setParam. */
function setParam<K extends keyof PlanetParams>(s: PlanetParams, k: K, v: PlanetParams[K]): PlanetParams {
  return {
    ...s,
    [k]: v,
    ...(k === 'seed' ? { strokes: undefined, terrainSeed: undefined } : null),
    ...(k === 'strokes' || k === 'seed' || FINE_TERRAIN_KEYS.has(k)
      ? { generatorVersion: CURRENT_GENERATOR_VERSION, texture: null, cloudTexture: null }
      : null),
  }
}

function edit(world: World, e: Edit): World {
  // The Name field holds at most its maxLength of what is typed or pasted.
  if (e.kind === 'name') return { ...world, name: e.name.slice(0, WORLD_NAME_MAX) }
  if (e.kind === 'clone')
    // cloneCurrentWorld: cloneIntoWorlds(name, params)
    return {
      name: cloneName(world.name),
      params: { ...sanitize(world.params), seed: e.seed, generatorVersion: CURRENT_GENERATOR_VERSION, texture: null, cloudTexture: null },
      locked: false,
    }
  // setParam does nothing on a read-only world.
  if (world.locked) return world
  const P = world.params
  const set = <K extends keyof PlanetParams>(k: K, v: PlanetParams[K]) => ({ ...world, params: setParam(P, k, v) })
  switch (e.kind) {
    case 'slider':
      return set(e.key, e.v)
    case 'fine':
      return set(e.key, FINE_SLIDERS[e.key](e.v))
    case 'terrainType':
      return set('terrainType', e.type)
    case 'layer': {
      // SculptPanel's updateLayer, with each control's own value
      const fallback = DEFAULT_PARAMS.terrainLayers!
      const layers = fallback.map((_, i) => ({ ...(P.terrainLayers?.[i] ?? fallback[i]) }))
      const layer = layers[e.index]
      const byte = Math.round(e.v * 255)
      const patch =
        e.part === 'transition' ? (e.index > 0 ? { transition: e.v } : null)
        : e.part === 'blend' ? (e.index > 0 ? { blend: e.v } : null)
        : e.part === 'colour' ? { color: e.colour }
        : e.part === 'red' ? { color: (byte << 16) | (layer.color & 0x00ffff) }
        : e.part === 'green' ? { color: (layer.color & 0xff00ff) | (byte << 8) }
        : { color: (layer.color & 0xffff00) | byte }
      if (!patch) return world
      layers[e.index] = { ...layer, ...patch }
      return set('terrainLayers', layers)
    }
    case 'atmosphere':
      return set('atmoColor', e.colour)
    case 'spin':
      return set('spinDir', e.dir)
    case 'rings':
      return set('rings', e.on)
    case 'ringN':
      return set('ringN', e.n)
    case 'moons':
      return set('moons', e.n)
    case 'seed':
      // The Seed field's onChange
      return set('seed', seedFromField(e.typed))
    case 'reroll':
      return set('seed', e.seed)
    case 'preset': {
      // applyPreset
      const p = PRESETS.find((x) => x.key === e.key)
      return {
        ...world,
        params: { ...P, ...(p?.def ?? {}), generatorVersion: CURRENT_GENERATOR_VERSION, preset: e.key, strokes: undefined, terrainSeed: undefined, texture: null, cloudTexture: null },
      }
    }
    case 'stroke': {
      // BrushTools: a stroke takes points until the budget is spent.
      const strokes = P.strokes ?? []
      const room = pointBudget - pointCount(strokes)
      if (room <= 0) return world
      return set('strokes', [...strokes, { tool: e.tool, radius: +e.radius, points: e.points.slice(0, room) }])
    }
    case 'undo': {
      const strokes = P.strokes ?? []
      return strokes.length ? set('strokes', strokes.slice(0, -1)) : world
    }
  }
}

function play(start: Start, edits: Edit[]): World {
  return edits.reduce(edit, begin(start))
}

/** Save the world and open it again, the way `way` does. A read-only world is only ever kept as the draft. */
async function reopen(world: World, way: Way): Promise<{ name: string; params: PlanetParams }> {
  storage.clear()
  table.rows.length = 0
  const { name, params, locked } = world
  if (way === 'draft' || locked) {
    // App.tsx: the draft written on pagehide, then resume() on the next visit
    localStorage.setItem('arc.current', JSON.stringify({ name, params, locked }))
    const draft = JSON.parse(localStorage.getItem('arc.current') ?? 'null')
    return { name: draft.name, params: sanitize(draft.params) }
  }
  // onSave
  const saveAs = name.trim() || 'Untitled world'
  if (way === 'device') {
    saveLocal('worlds', { slug: 'local:kept', name: saveAs, params, dot: '', sub: 'On this device', createdAt: '' })
    const w = localItems('worlds').find((x) => x.slug === 'local:kept')
    if (!w) throw new Error('the world kept on this device is not in its list')
    return { name: w.name, params: sanitize(w.params) }
  }
  const saved = await saveWorld(saveAs, params)
  const w = way === 'link' ? await getWorld(saved.slug) : (await listWorlds()).find((x) => x.slug === saved.slug)
  if (!w) throw new Error('the saved world is not in the gallery')
  // The share-link route and openWorld both open sanitize(w.params).
  return { name: w.name, params: sanitize(w.params) }
}

/* --- what the person sees ------------------------------------------------ */

const LOOK = [
  'generatorVersion', 'clouds', 'glow', 'lightAz', 'lightEl', 'spinDir', 'spinSpeed', 'rings', 'ringN', 'ringInner',
  'ringTilt', 'ringWidth', 'ringGap', 'ringOpacity', 'ringColor', 'moons', 'atmoColor', 'texture', 'cloudTexture',
] as const

/**
 * What is drawn: the terrain, by the key the terrain worker builds and caches
 * a world's geography under, and every setting outside it that the renderer reads.
 */
function drawn(p: PlanetParams): Record<string, unknown> {
  return { terrain: terrainV2CanonicalKey(p), ...Object.fromEntries(LOOK.map((k) => [k, p[k] ?? null])) }
}

function differences(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
}

const MAX_SEED = 1_000_000

type Case = { start: Start; edits: Edit[]; way: Way }
type Rule = (c: Case) => Promise<string | null>

/** A payload that cannot be opened is opens_any_saved_json's. */
const unopenable = (c: Case) => c.start.kind === 'opened' && !opened(c.start.payload)

/** Every world reopens looking as it did. */
const reopensAsDrawn: Rule = async (c) => {
  if (unopenable(c)) return null
  const world = play(c.start, c.edits)
  const back = await reopen(world, c.way)
  const before = drawn(world.params)
  const after = drawn(back.params)
  const changed = differences(before, after)
  if (!changed.length) return null
  if (changed.includes('terrain') && world.params.seed !== back.params.seed)
    return `the world reopens with other terrain: seed ${world.params.seed} came back as ${back.params.seed}`
  return `the world reopens with ${changed.join(', ')} changed: ${changed.map((k) => `${JSON.stringify(before[k]).slice(0, 120)} came back as ${JSON.stringify(after[k]).slice(0, 120)}`).join('; ')}`
}

/** Every world reopens under the name it was saved with. */
const keepsItsName: Rule = async (c) => {
  if (unopenable(c)) return null
  const world = play(c.start, c.edits)
  const expected = c.way === 'draft' || world.locked ? world.name : world.name.trim() || 'Untitled world'
  const back = await reopen(world, c.way)
  return back.name === expected ? null : `the world saved as ${JSON.stringify(expected)} reopens as ${JSON.stringify(back.name)}`
}

/**
 * The world opened from a saved payload, or null when opening it throws: such
 * payloads are opens_any_saved_json's, so between them every payload is checked.
 */
function opened(payload: unknown): PlanetParams | null {
  try {
    return sanitize(payload)
  } catch {
    return null
  }
}

/** Whatever JSON was saved, a world opens from it. */
const opensAnySavedJson: Rule = async (c) => {
  if (c.start.kind !== 'opened') return null
  try {
    sanitize(c.start.payload)
    return null
  } catch (error) {
    return `opening the saved payload throws: ${error instanceof Error ? error.message : String(error)}`
  }
}

/** A world already opened once reopens unchanged, however it was saved before: cleaning is done once. */
const reopeningAgainChangesNothing: Rule = async (c) => {
  if (c.start.kind !== 'opened' || !opened(c.start.payload)) return null
  const world = begin(c.start)
  const back = await reopen(world, c.way)
  const a = serialize(world.params)
  const b = serialize(back.params)
  if (a === b) return null
  const before = JSON.parse(a) as Record<string, unknown>
  const after = JSON.parse(b) as Record<string, unknown>
  const changed = differences(before, after)
  return `reopening a world that was opened once changes ${changed.join(', ')}: ${changed.map((k) => `${JSON.stringify(before[k]).slice(0, 120)} became ${JSON.stringify(after[k]).slice(0, 120)}`).join('; ')}`
}

/** The images the app ships, read from public/images2k rather than from the code's own list. */
const TEXTURES = new Set(
  readdirSync(new URL('../../public/images2k/', import.meta.url)).filter((f) => /\.(jpg|png|webp)$/.test(f)).map((f) => `images2k/${f}`),
)

const RANGES: Record<string, [number, number, boolean?]> = {
  seed: [0, MAX_SEED - 1, true],
  terrainSeed: [0, MAX_SEED - 1, true],
  ...Object.fromEntries(['mountains', 'water', 'roughness', 'clouds', 'glow', 'ice', 'lightAz', 'lightEl', 'spinSpeed', 'ringInner', 'ringTilt', 'ringWidth', 'ringGap', 'ringOpacity'].map((k) => [k, [0, 1]])),
  terrainAmplitude: [0, 2],
  terrainSharpness: [0.1, 6],
  terrainOffset: [-1, 1],
  terrainPeriod: [0.08, 3],
  terrainPersistence: [0.05, 1],
  terrainLacunarity: [1, 4],
  terrainOctaves: [1, 10, true],
  bumpStrength: [0, 2],
  bumpOffset: [0, 0.2],
  ringN: [1, 4, true],
  moons: [0, 3, true],
}

function inRange(v: unknown, [min, max, whole]: [number, number, boolean?]): boolean {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && (!whole || Number.isInteger(v))
}

/** What the renderer is promised of any world that has been opened: no value it can't draw. */
function outOfRange(p: PlanetParams): string | null {
  for (const [k, range] of Object.entries(RANGES)) {
    const v = p[k as keyof PlanetParams]
    if (k === 'terrainSeed' && v === undefined) continue
    if (!inRange(v, range)) return `${k} is ${JSON.stringify(v)}`
  }
  if (p.generatorVersion !== 1 && p.generatorVersion !== 2) return `generatorVersion is ${JSON.stringify(p.generatorVersion)}`
  if (![...PRESETS.map((x) => x.key), ...REFERENCES.map((x) => x.key)].includes(p.preset)) return `preset is ${JSON.stringify(p.preset)}`
  if (!['fractal', 'ridged', 'plates'].includes(p.terrainType as string)) return `terrainType is ${JSON.stringify(p.terrainType)}`
  if (p.spinDir !== 1 && p.spinDir !== -1) return `spinDir is ${JSON.stringify(p.spinDir)}`
  if (typeof p.rings !== 'boolean') return `rings is ${JSON.stringify(p.rings)}`
  const layers = p.terrainLayers ?? []
  if (layers.length !== 5) return `there are ${layers.length} terrain layers`
  for (const [i, l] of layers.entries()) {
    if (!inRange(l.transition, [0, 1]) || !inRange(l.blend, [0, 1]) || !inRange(l.color, [0, 0xffffff, true]))
      return `terrain layer ${i + 1} is ${JSON.stringify(l)}`
    if (i > 0 && l.transition < layers[i - 1].transition) return `terrain layer ${i + 1} starts below layer ${i}`
  }
  if (p.strokes) {
    if (p.generatorVersion !== 2) return 'a world on the old generator has sculpt strokes'
    if (pointCount(p.strokes) > pointBudget) return `the strokes hold ${pointCount(p.strokes)} points, past the budget of ${pointBudget}`
    for (const s of p.strokes) {
      if (!brushes.includes(s.tool)) return `a stroke has the tool ${JSON.stringify(s.tool)}`
      if (!inRange(s.radius, [0.05, 0.45])) return `a stroke has the radius ${s.radius}`
      if (!s.points.length) return 'a stroke has no points'
      for (const pt of s.points)
        if (pt.length !== 3 || !pt.every(Number.isFinite) || Math.abs(Math.hypot(...pt) - 1) >= 0.001)
          return `a stroke point ${JSON.stringify(pt)} is not on the world's surface`
    }
  }
  return null
}

/** Whatever was saved, the world opened from it holds nothing out of range. */
const cleanedWorldIsInRange: Rule = async (c) => {
  const p = c.start.kind === 'opened' ? opened(c.start.payload) : null
  if (!p) return null
  const problem = outOfRange(p)
  return problem && `a world opened from a saved payload has ${problem}`
}

/** Whatever was saved, the world opened from it names only textures the app ships, or none. */
const texturesAreTheAppsOwn: Rule = async (c) => {
  const p = c.start.kind === 'opened' ? opened(c.start.payload) : null
  if (!p) return null
  for (const k of ['texture', 'cloudTexture'] as const)
    if (p[k] != null && !TEXTURES.has(p[k] as string)) return `a world opened from a saved payload has the ${k} ${JSON.stringify(p[k])}, which is none of the app's own textures`
  return null
}

/** Whatever was saved, the ring and atmosphere colours of the world opened from it are colours. */
const coloursInRange: Rule = async (c) => {
  const p = c.start.kind === 'opened' ? opened(c.start.payload) : null
  if (!p) return null
  for (const k of ['ringColor', 'atmoColor'] as const)
    if (p[k] !== null && !inRange(p[k], [0, 0xffffff, true])) return `a world opened from a saved payload has the ${k} ${p[k]}, which is no colour`
  return null
}

/* --- telling a case ------------------------------------------------------ */

function tell({ start, edits, way }: Case, reopens = true): string {
  const from = start.kind === 'opened'
    ? `opened from the saved payload ${JSON.stringify(start.payload).slice(0, 600)}`
    : start.kind === 'new' ? 'a new world'
    : start.kind === 'type' ? `a new ${start.key} world with seed ${start.seed}`
    : start.kind === 'body' ? `a rolled system body (seed ${start.seed}${start.preset ? `, ${start.preset}` : ''}), visited`
    : start.kind === 'reference' ? `the read-only ${REFERENCES[start.index].name}`
    : start.kind === 'clone' ? `a clone of ${REFERENCES[start.index].name} with seed ${start.seed}`
    : `a branch of ${start.world} at ${start.age} Ma with seed ${start.seed}`
  const steps = edits.map((e) => {
    switch (e.kind) {
      case 'stroke':
        return `a ${e.tool} stroke of radius ${e.radius} with ${e.points.length} points`
      case 'seed':
        return `type ${JSON.stringify(e.typed)} in the Seed field`
      case 'name':
        return `name it ${JSON.stringify(e.name)}`
      case 'layer':
        return `set layer ${e.index + 1}'s ${e.part} to ${e.part === 'colour' ? e.colour : e.v}`
      default: {
        const { kind, ...rest } = e
        return `${kind} ${JSON.stringify(rest)}`
      }
    }
  })
  const then = `then save and reopen it as the ${way === 'draft' ? 'draft' : way === 'link' ? 'share link' : way === 'gallery' ? 'gallery entry' : 'copy on this device'}`
  return [`start: ${from}`, ...steps.map((s, i) => `${i + 1}. ${s}`), ...(reopens ? [then] : [])].join('\n')
}

/* --- running ------------------------------------------------------------- */

const rules: Array<[string, Rule, fc.Arbitrary<Start>]> = [
  ['reopens_as_drawn', reopensAsDrawn, startArb],
  ['keeps_its_name', keepsItsName, startArb],
  ['opens_any_saved_json', opensAnySavedJson, openedArb],
  ['reopening_again_changes_nothing', reopeningAgainChangesNothing, openedArb],
  ['cleaned_world_is_in_range', cleanedWorldIsInRange, openedArb],
  ['textures_are_the_apps_own', texturesAreTheAppsOwn, openedArb],
  ['colours_in_range', coloursInRange, openedArb],
]

/** The properties about what opening a payload gives, which reopen nothing. */
const OPENING_ONLY = new Set(['opens_any_saved_json', 'cleaned_world_is_in_range', 'textures_are_the_apps_own', 'colours_in_range'])

/** Known findings: in the suite they are expected to fail, until the code is fixed. */
const FINDINGS = new Set<string>()

/**
 * Runs one rule. With FORMAL_REPORT it never fails the test: it writes how
 * many inputs ran before the first failure, and the shrunk case, for check.mjs.
 */
async function check(rule: Rule, starts: fc.Arbitrary<Start>) {
  let ran = 0
  let failing: (Case & { problem: string }) | null = null
  const property = fc.property(starts, editsArb, wayArb, async (start, edits, way) => {
    let problem: string | null
    try {
      problem = await rule({ start, edits, way })
    } catch (error) {
      problem = `the code threw: ${error instanceof Error ? error.message : String(error)}`
    }
    if (!failing) ran++
    // Shrinking calls this again with smaller inputs, so the last failure kept is the smallest.
    if (problem) failing = { start, edits, way, problem }
    return !problem
  })
  await fc.assert(property, { seed: SEED, numRuns: RUNS }).catch(() => {})
  return { ran, failing: failing as (Case & { problem: string }) | null }
}

describe('a saved world reopens as it was saved', () => {
  const report = process.env.FORMAL_REPORT
  for (const [name, rule, starts] of rules) {
    const test = !report && FINDINGS.has(name) ? it.fails : it
    test(name, async () => {
      const { ran, failing } = await check(rule, starts)
      if (report) {
        appendFileSync(report, `${JSON.stringify({
          property: name,
          ran,
          failed: !!failing,
          problem: failing?.problem ?? null,
          case: failing ? tell(failing, !OPENING_ONLY.has(name)) : null,
        })}\n`)
        return
      }
      expect(failing && `${failing.problem}\n${tell(failing, !OPENING_ONLY.has(name))}`).toBeNull()
    }, 120_000)
  }
})

/* --- the cases that once broke, kept whatever the seed ------------------- */

describe('saved worlds: cases that once broke', () => {
  it('a seed typed past the largest stops at it, and reopens as the same terrain', async () => {
    const world = edit(begin({ kind: 'new' }), { kind: 'seed', typed: '1000000' })
    expect(world.params.seed).toBe(999_999)
    const back = await reopen(world, 'draft')
    expect(terrainV2CanonicalKey(back.params)).toBe(terrainV2CanonicalKey(world.params))
  })

  it('a name the field takes reopens whole from a share link, and a clone of it keeps " Clone"', async () => {
    const long = `!${' '.repeat(59)}!`
    const world = edit(begin({ kind: 'new' }), { kind: 'name', name: long })
    expect((await reopen(world, 'link')).name).toBe(world.name.trim())
    const clone = edit({ ...world, name: 'x'.repeat(WORLD_NAME_MAX) }, { kind: 'clone', seed: 1 })
    expect((await reopen(clone, 'gallery')).name).toBe(clone.name)
    expect(clone.name.endsWith(' Clone')).toBe(true)
  })

  it('a seed, ring count or moon count that no number can be made from opens as the default', () => {
    const p = sanitize(JSON.parse('{"seed":{"toString":null},"ringN":{"valueOf":null},"moons":{"toString":null}}'))
    expect([p.seed, p.ringN, p.moons]).toEqual([DEFAULT_PARAMS.seed, DEFAULT_PARAMS.ringN, 0])
  })

  it('a texture the app does not ship is dropped, and every texture it ships is kept', () => {
    expect(sanitize({ cloudTexture: 'images2k/nope.png' }).cloudTexture).toBeNull()
    for (const t of TEXTURES) expect(sanitize({ texture: t }).texture).toBe(t)
  })

  it('a ring or atmosphere colour that is no colour opens as none', () => {
    for (const v of [5e-324, -5e-324, 0.5, -1, 0x1000000, 1e300])
      expect(sanitize({ ringColor: v, atmoColor: v })).toMatchObject({ ringColor: null, atmoColor: null })
    expect(sanitize({ ringColor: 0, atmoColor: 0xffffff })).toMatchObject({ ringColor: 0, atmoColor: 0xffffff })
  })
})
