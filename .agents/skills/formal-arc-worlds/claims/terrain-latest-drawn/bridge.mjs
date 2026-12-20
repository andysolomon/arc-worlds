#!/usr/bin/env node
// Runs the real V2TerrainClient and v2 terrain worker beside Terrain.tla, along
// walks that together take every step TLC found, and compares after each step.
//
// The worker's terrain generation is replaced by a stand-in that yields once
// and checks for cancellation, the way compileTerrainV2Async does at each
// phase; everything that schedules, queues, cancels and filters is the real
// code. The worker's own yields go through a MessageChannel the walk controls,
// so the walk decides when each awaited step resumes.
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.env.CODE_ROOT
const v2 = join(root, 'src/engine/v2')
// client.ts imports './protocol' without an extension, as Vite allows.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && ctx.parentURL?.startsWith(pathToFileURL(v2).href)) {
      const ts = fileURLToPath(new URL(spec, ctx.parentURL)).replace(/\.js$/, '') + '.ts'
      if (existsSync(ts)) return { url: pathToFileURL(ts).href, shortCircuit: true }
    }
    return next(spec, ctx)
  },
})
const { V2TerrainClient } = await import(pathToFileURL(join(v2, 'client.ts')).href)
const protocol = await import(pathToFileURL(join(v2, 'protocol.ts')).href)

/* --- the worker, one fresh copy of its module for each worker started ------- */

// Generation is stood in for. A job yields at least once before it ends, as the
// real one does before deriving its artifact; this one also yields once while
// "compiling", and checks for cancellation there.
class TerrainV2CancelledError extends Error {
  constructor(phase) { super(`v2 terrain compilation cancelled at ${phase}`); this.phase = phase }
}
const model = {
  TerrainV2CancelledError,
  terrainV2CanonicalKey: (params) => `${params.slot}:${params.version}`,
  async compileTerrainV2Async(params, { shouldCancel, yieldControl }) {
    await yieldControl()
    if (shouldCancel()) throw new TerrainV2CancelledError('elevation')
    return { report: null }
  },
}
const artifacts = {
  deriveV2FlatArtifact: () => ({ width: 1, height: 1, rgba: new Uint8Array(4) }),
  deriveV2DetailedArtifact: () => { throw new Error('the walk asks only for flat artifacts') },
}
const deps = { './model.js': model, './artifacts.js': artifacts, './protocol.js': protocol }
// The module's own text, with its imports bound to the objects above, so that
// each worker gets module state of its own and the old ones can be collected.
process.emitWarning = () => {} // stripTypeScriptTypes is marked experimental
const workerSource = stripTypeScriptTypes(readFileSync(join(v2, 'worker.ts'), 'utf8'))
  .replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)'/gm, (_, names, from) => {
    if (!deps[from]) throw new Error(`worker.ts imports ${from}, which the bridge does not provide`)
    return `const {${names.replace(/\btype\s+\w+\s*,?/g, '')}} = __deps[${JSON.stringify(from)}]`
  })
if (/^\s*(import|export)\b/m.test(workerSource)) throw new Error('worker.ts has an import or export the bridge does not bind')
let startWorker
try {
  startWorker = new Function('self', 'MessageChannel', '__deps', workerSource)
} catch (error) {
  // Code that does not even load differs from the model at its first step.
  console.log(`differ 1\nworker.ts does not load: ${error.message}`)
  process.exit(1)
}

const settle = () => new Promise((resolve) => setImmediate(resolve))
// Code under a break may throw where nobody awaits it; that is a difference, not a crash of the bridge.
const thrown = []
process.on('unhandledRejection', (error) => thrown.push(error instanceof Error ? error.message : String(error)))
process.on('uncaughtException', (error) => thrown.push(error.message))

/* --- one walk's world ---------------------------------------------------------- */

const SLOTS = ['preview', 'focused']
const priority = (s) => (s === 'focused' ? 'focused' : 'preview')
const each = (f) => Object.fromEntries(SLOTS.map((s) => [s, f(s)]))

function world() {
  const w = {
    gens: [], gen: null, crashed: null, toC: [],
    drawn: each(() => 0), stale: false, crashedSince: each(() => false), made: each(() => 0), versionOf: new Map(),
  }
  w.client = new V2TerrainClient({
    createWorker: () => {
      const g = { n: w.gens.length + 1, toW: [], dead: false, yields: 0, port: null, scope: null }
      g.endpoint = {
        onmessage: null, onerror: null,
        postMessage: (m) => {
          if (m.type === 'render') w.versionOf.set(m.id, m.params.version)
          if (!g.dead) g.toW.push(structuredClone(m))
        },
        terminate: () => {},
      }
      w.gens.push(g)
      w.gen = g
      return g.endpoint
    },
    onArtifact: (r) => {
      const v = Number(r.canonicalKey.split(':')[1])
      w.drawn[r.slot] = v
      if (!w.client.desired.has(r.slot) || v !== w.made[r.slot]) w.stale = true
    },
    onError: () => { for (const s of SLOTS) w.crashedSince[s] = true },
  })
  return w
}

// A browser starts a worker's script once the first message waits for it.
function boot(w, g) {
  if (g.scope) return
  g.scope = { onmessage: null, postMessage: (m) => w.toC.push({ g, m: structuredClone(m) }), close: () => {} }
  class Channel {
    constructor() {
      this.port1 = { onmessage: null, close: () => {} }
      this.port2 = { postMessage: () => { g.yields++ }, close: () => {} }
      g.port = this.port1
    }
  }
  startWorker(g.scope, Channel, deps)
}
async function release(g) {
  if (g.yields === 0) return false
  g.yields--
  g.port.onmessage()
  await settle()
  return true
}

/* --- the model's form ---------------------------------------------------------- */

const wire = (m) => (m.type === 'render' ? { t: 'render', id: m.id, s: m.slot, v: m.params.version }
  : m.type === 'cancel' ? { t: 'cancel', ids: [...m.ids].sort() }
    : { t: 'suspend', on: m.suspended })
const back = (w, m) => ({ t: m.type, id: m.id, s: m.slot, v: m.type === 'artifact' ? Number(m.canonicalKey.split(':')[1]) : w.versionOf.get(m.id) })
const bag = (list) => list.map((m) => JSON.stringify(m)).sort()

function ofCode(w) {
  const c = w.client
  const g = w.gen
  const alive = !!g && !g.dead
  return {
    wanted: each((s) => c.desired.has(s)),
    versions: each((s) => c.desired.get(s)?.params.version ?? 0),
    order: [...c.desired.keys()],
    cActive: each((s) => c.active.get(s) ?? 0),
    completed: each((s) => c.completed.has(s)),
    cSusp: c.suspended,
    cHasWorker: c.worker !== null,
    nextId: c.nextId,
    drawn: { ...w.drawn },
    stale: w.stale,
    crashedSince: { ...w.crashedSince },
    toW: alive ? g.toW.map(wire) : [],
    wAlive: alive,
    working: alive && g.yields > 0,
    toC: bag(w.toC.filter((x) => ['artifact', 'cancelled'].includes(x.m.type)).map((x) => back(w, x.m))),
  }
}
function ofModel(s) {
  const msg = (m) => (m.t === 'render' ? { t: 'render', id: m.id, s: m.s, v: m.v }
    : m.t === 'cancel' ? { t: 'cancel', ids: [...m.ids.set].sort() }
      : { t: 'suspend', on: m.on })
  return {
    wanted: s.wanted,
    versions: each((x) => (s.wanted[x] ? s.made[x] : 0)),
    order: s.order,
    cActive: s.cActive,
    completed: s.completed,
    cSusp: s.cSusp,
    cHasWorker: s.cHasWorker,
    nextId: s.nextId,
    drawn: s.drawn,
    stale: s.stale,
    crashedSince: s.crashedSince,
    toW: s.toW.map(msg),
    wAlive: s.wAlive,
    working: s.wAlive && s.wPump !== 'idle',
    toC: bag(s.toC.map((m) => ({ t: m.t, id: m.id, s: m.s, v: m.v }))),
  }
}

/* --- the steps ----------------------------------------------------------------- */

const changed = (from, to, f) => SLOTS.find((s) => f(from, s) !== f(to, s))
const input = (s, version) => ({
  params: { generatorVersion: 2, seed: version, slot: s, version },
  priority: priority(s),
  artifact: { kind: 'flat', width: 1, height: 1 },
})
async function deliverToWorker(w, type) {
  const g = w.gen
  boot(w, g)
  const m = g.toW.shift()
  if (!m || m.type !== type) throw new Error(`the worker's next message is ${m?.type ?? 'nothing'}, not ${type}`)
  g.scope.onmessage({ data: m })
  await settle()
}
function deliverToClient(w, head) {
  const at = w.toC.findIndex((x) => x.m.type === head.t && x.m.id === head.id)
  if (at < 0) throw new Error(`no ${head.t} for job ${head.id} is on its way to the main thread`)
  const [{ g, m }] = w.toC.splice(at, 1)
  g.endpoint.onmessage({ data: m })
}
const steps = {
  Request: (w, from, to) => {
    const s = changed(from, to, (x, k) => x.made[k])
    w.made[s] = to.made[s]
    w.crashedSince[s] = false
    w.client.request(s, input(s, to.made[s]))
  },
  Cancel: (w, from, to) => w.client.cancel(changed(from, to, (x, k) => x.wanted[k])),
  Suspend: (w) => w.client.setSuspended(true),
  Resume: (w) => w.client.setSuspended(false),
  ReceiveArtifact: (w, from) => deliverToClient(w, from.toC[0]),
  ReceiveCancelled: (w, from) => deliverToClient(w, from.toC[0]),
  ClientOnError: (w) => w.crashed.endpoint.onerror({}),
  WorkerRender: (w) => deliverToWorker(w, 'render'),
  WorkerCancel: (w) => deliverToWorker(w, 'cancel'),
  WorkerSuspend: (w) => deliverToWorker(w, 'suspend'),
  // The job runs on through its yields until it posts its end.
  JobEnds: async (w, from) => {
    const id = from.wActive.id
    const ended = () => w.toC.some((x) => x.m.id === id && ['artifact', 'cancelled'].includes(x.m.type))
    const before = w.toC.filter((x) => x.m.id === id).length
    for (let i = 0; i < 6; i++) {
      if (w.toC.filter((x) => x.m.id === id).length > before && ended()) return
      if (!(await release(w.gen))) break
    }
    if (!(w.toC.filter((x) => x.m.id === id).length > before && ended())) throw new Error(`job ${id} did not end`)
  },
  PumpNext: async (w) => { if (!(await release(w.gen))) throw new Error('the pump was not waiting') },
  Crash: (w) => { w.gen.dead = true; w.gen.toW = []; w.crashed = w.gen },
}

/* --- the walks ------------------------------------------------------------------ */

const edges = readFileSync(process.env.EDGES, 'utf8').trim().split('\n')
const walks = readFileSync(process.env.WALKS, 'utf8').trim().split('\n')
let compared = 0
const failures = []
const check = (what, actual, expected) => {
  compared++
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a !== e) failures.push(`${what}\n  code:  ${a}\n  model: ${e}`)
}
// Steps a person or a timer can take that the model has no step for: the code must change nothing.
const idle = [
  ['pausing again', (w) => w.client.suspended, (w) => w.client.setSuspended(true)],
  ['resuming again', (w) => !w.client.suspended, (w) => w.client.setSuspended(false)],
  ...SLOTS.map((s) => [`cancelling ${s}, which wants nothing`, (w) => !w.client.desired.has(s), (w) => w.client.cancel(s)]),
]
const triedIdle = new Set()

for (const line of walks) {
  const w = world()
  const path = JSON.parse(line).map((i) => JSON.parse(edges[i]))
  check('the first state', ofCode(w), ofModel(path[0].from))
  for (const { action, from, to } of path) {
    try {
      await steps[action](w, from, to)
      await settle()
    } catch (error) {
      failures.push(`${action} from ${JSON.stringify(ofModel(from))}\n  the code: ${error.message}`)
      break
    }
    if (thrown.length) {
      failures.push(`${action} from ${JSON.stringify(ofModel(from))}\n  the code threw: ${thrown[0]}`)
      break
    }
    check(`${action} from ${JSON.stringify(ofModel(from))}`, ofCode(w), ofModel(to))
    if (failures.length) break
    const here = JSON.stringify(ofModel(to))
    for (const [name, when, act] of idle) {
      if (!when(w) || triedIdle.has(`${name} ${here}`)) continue
      triedIdle.add(`${name} ${here}`)
      const before = JSON.stringify(ofCode(w))
      act(w)
      await settle()
      check(`${name} must change nothing, from ${here}`, JSON.stringify(ofCode(w)), before)
    }
    if (failures.length) break
  }
  if (failures.length) break
}

if (failures.length) {
  console.log(`differ ${failures.length}`)
  console.log(failures[0])
  process.exit(1)
}
console.log(`compared ${compared}`)
