/// <reference types="node" />
/**
 * Every edit to a system changes the bodies it names, and nothing else — so a
 * moon belongs to one planet that is really there.
 *
 * Property tests on the real editing functions, over generated sequences of
 * the edits the Systems panel, the orbit map and Worlds home make. This is the
 * claim `moons-attached-once` in `.agents/skills/formal-arc-worlds`: its
 * `check.mjs` runs this file with FORMAL_REPORT set and reads the results.
 * Without it this is an ordinary part of the suite.
 *
 * FC_SEED and FC_RUNS choose another seed or more runs.
 */
import { appendFileSync } from 'node:fs'
import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { BUILT_IN_SYSTEMS } from '../data/systems'
import type { SystemBody, SystemDef } from '../engine/types'
import { moveOrbit } from './orbit-edit'
import { CURRENT_PARAMS, sanitize, serialize, surprise } from './params'
import {
  A_MAX, A_MIN, MAX_BODIES, addMoon, addRolledWorld, addWorld, duplicateBody, duplicateSystem, emptySystem, removeBodyAt, renameBody,
  rollSystem, sanitizeSystem, setParent,
} from './systems'

const SEED = Number(process.env.FC_SEED) || 7
const RUNS = Number(process.env.FC_RUNS) || 2000

/* --- what a person can do ------------------------------------------------ */

type Start =
  | { kind: 'empty'; seed: number }
  | { kind: 'rolled'; seed: number }
  | { kind: 'catalog'; at: number }
  /** The panel's Duplicate button on a catalogue system: an editable copy. */
  | { kind: 'copy'; at: number }
  /**
   * A copy saved before new bodies took free names, reopened: it holds a second
   * planet under one planet's name, and that planet's moons listed twice.
   */
  | { kind: 'saved'; at: number; twin: number }

/**
 * The body an edit names: any body, a planet with moons, or a moon — the last
 * two so that the cases about moons come up often. Some picks name no body.
 */
interface Pick { n: number; of: 'any' | 'host' | 'moon' }

type Edit =
  | { kind: 'addWorld'; name: string | Pick; seed: number | null }
  | { kind: 'addRolled'; seed: number }
  | { kind: 'addMoon'; at: Pick; seed: number }
  | { kind: 'setParent'; at: Pick; parent: Pick | null }
  | { kind: 'remove'; at: Pick }
  | { kind: 'duplicate'; at: Pick }
  | { kind: 'move'; at: Pick; distance: number }
  | { kind: 'saveAndReopen' }
  | { kind: 'rename'; at: Pick; name: string | Pick }

// Names a sculpted or saved world arrives with. A pick stands for the name
// of a body already in the system: visiting a body opens it in the sculptor
// under its own name, and adding it from there, or adding the same saved
// world twice, brings that name in again.
const NAMES = ['Peachmoss', 'Earth', 'Mirabelle', 'Wimpond III', '', '  Earth  ']
// The full 40 characters a saved system keeps, so that a numeral has to fit.
const LONG = 'Halcyon Reach of the Far Southern Marrow'
// A narrow seed range, so rolled worlds sometimes share a name too.
const seed = fc.integer({ min: 0, max: 40 })
const at: fc.Arbitrary<Pick> = fc.record({ n: fc.nat({ max: 30 }), of: fc.constantFrom('any' as const, 'host' as const, 'moon' as const) })

// The catalogue is weighted up, and the copy most: it is where an editable
// system already carries moons.
const catalogAt = fc.nat({ max: BUILT_IN_SYSTEMS.length - 1 })
const startArb: fc.Arbitrary<Start> = fc.oneof(
  { weight: 1, arbitrary: fc.record({ kind: fc.constantFrom('empty' as const), seed }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constantFrom('rolled' as const), seed }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constantFrom('catalog' as const), at: catalogAt }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constantFrom('copy' as const), at: catalogAt }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constantFrom('saved' as const), at: catalogAt, twin: fc.nat({ max: 30 }) }) },
)
const host: fc.Arbitrary<Pick> = fc.record({ n: fc.nat({ max: 30 }), of: fc.constantFrom('any' as const, 'host' as const) })

const nameArb = fc.oneof({ weight: 3, arbitrary: fc.constantFrom(...NAMES) }, { weight: 1, arbitrary: fc.constantFrom(LONG) }, { weight: 3, arbitrary: at })

const editArb: fc.Arbitrary<Edit> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ kind: fc.constantFrom('addWorld' as const), name: nameArb, seed: fc.option(seed) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom('addRolled' as const), seed }) },
  // Moons are weighted up: every rule here is about them.
  { weight: 5, arbitrary: fc.record({ kind: fc.constantFrom('addMoon' as const), at: host, seed }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constantFrom('setParent' as const), at, parent: fc.option(at) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constantFrom('remove' as const), at }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constantFrom('duplicate' as const), at }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constantFrom('move' as const), at, distance: fc.double({ min: 0.001, max: 120, noNaN: true }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom('saveAndReopen' as const) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constantFrom('rename' as const), at, name: nameArb }) },
)
const editsArb = fc.array(editArb, { maxLength: 20 })

function begin(s: Start): SystemDef {
  if (s.kind === 'empty') return emptySystem(s.seed)
  if (s.kind === 'rolled') return rollSystem(s.seed)
  if (s.kind === 'copy') return duplicateSystem(BUILT_IN_SYSTEMS[s.at])
  if (s.kind === 'saved') return sanitizeSystem(JSON.parse(JSON.stringify(savedBeforeTheFix(s))))
  return BUILT_IN_SYSTEMS[s.at]
}

/** What the code before the fix saved after adding a world under a planet's name. */
function savedBeforeTheFix(s: { at: number; twin: number }): SystemDef {
  const copy = duplicateSystem(BUILT_IN_SYSTEMS[s.at])
  const planets = copy.bodies.filter((b) => !b.orbits)
  const hosts = planets.filter((p) => copy.bodies.some((b) => b.orbits === p.name))
  const pool = hosts.length ? hosts : planets
  if (!pool.length) return copy
  const p = pool[s.twin % pool.length]
  const a = Math.min(A_MAX, Math.max(...planets.map((b) => b.a)) * 1.5)
  const moons = copy.bodies.filter((b) => b.orbits === p.name)
  return { ...copy, bodies: [...copy.bodies, { ...p, a }, ...moons.map((m) => ({ ...m }))] }
}

function index(p: Pick, def: SystemDef): number {
  const pool = def.bodies.map((_, i) => i).filter((i) =>
    p.of === 'any' ? true
      : p.of === 'moon' ? !!def.bodies[i].orbits
        : def.bodies.some((b) => b.orbits === def.bodies[i].name))
  // One more than the pool, so some picks name no body.
  const k = p.n % (pool.length + 1)
  return k < pool.length ? pool[k] : def.bodies.length
}
const nameAt = (p: Pick, def: SystemDef) => def.bodies[index(p, def)]?.name
const nameOf = (n: string | Pick, def: SystemDef, otherwise: string) => typeof n === 'object' ? nameAt(n, def) ?? otherwise : n

/** The real call each edit makes, as the app makes it. */
function apply(def: SystemDef, e: Edit): SystemDef {
  // The panel offers remove, re-parent and duplicate only on an editable system.
  const offered = def.origin === 'custom'
  switch (e.kind) {
    case 'addWorld': {
      return addWorld(def, nameOf(e.name, def, 'Peachmoss'), e.seed === null ? CURRENT_PARAMS : surprise(e.seed).params)
    }
    case 'addRolled':
      return addRolledWorld(def, undefined, e.seed)
    case 'addMoon':
      return addMoon(def, index(e.at, def), undefined, e.seed)
    case 'setParent':
      return offered ? setParent(def, index(e.at, def), e.parent === null ? '' : nameAt(e.parent, def) ?? '') : def
    case 'remove':
      return offered ? removeBodyAt(def, index(e.at, def)) : def
    case 'duplicate':
      return offered ? duplicateBody(def, index(e.at, def)) : def
    case 'move':
      return moveOrbit(def, index(e.at, def), e.distance)
    case 'saveAndReopen':
      // What the server stores and what the app opens again.
      return sanitizeSystem(JSON.parse(JSON.stringify(def)))
    case 'rename':
      // The panel shows a body's name field only on an editable system.
      return offered ? renameBody(def, index(e.at, def), nameOf(e.name, def, 'Peachmoss')) : def
  }
}

interface Step {
  before: SystemDef | null
  edit: Edit | null
  after: SystemDef
  /** The system handed to the edit, as it was afterwards. */
  touched: string | null
  /** On the first step only: where the run began. */
  start?: Start
}

function play(start: Start, edits: Edit[]): Step[] {
  let def = begin(start)
  const steps: Step[] = [{ before: null, edit: null, after: def, touched: null, start }]
  for (const edit of edits) {
    const snapshot = JSON.stringify(def)
    const after = apply(def, edit)
    steps.push({ before: JSON.parse(snapshot), edit, after, touched: JSON.stringify(def) === snapshot ? null : JSON.stringify(def) })
    def = after
    // No edit can lawfully pass the limit, and the steps already played show
    // it; going on only lets a doubling list run away with the test's time.
    if (def.bodies.length > 4 * MAX_BODIES) break
  }
  return steps
}

/* --- the rules ----------------------------------------------------------- */

const world = (b: SystemBody) => serialize(sanitize(b.params))
// Size, tilt and the other orbital elements are not this claim's: saving
// clamps a radius to at least 0.15, so a saved copy of Enceladus reopens bigger.
/** A body for this claim: its name, what it orbits, how far out, and what world it is. */
const whole = (b: SystemBody) => JSON.stringify([b.name, b.orbits ?? null, b.a, world(b)])
/** The same body, wherever it has been moved to. */
const itself = (b: SystemBody) => JSON.stringify([b.name, world(b)])

function count(bodies: SystemBody[], key: (b: SystemBody) => string) {
  const m = new Map<string, number>()
  for (const b of bodies) m.set(key(b), (m.get(key(b)) ?? 0) + 1)
  return m
}
/** Bodies in `a` and not in `b`, counting repeats. */
function minus(a: SystemBody[], b: SystemBody[], key: (b: SystemBody) => string): SystemBody[] {
  const left = count(b, key)
  return a.filter((x) => {
    const n = left.get(key(x)) ?? 0
    if (n === 0) return true
    left.set(key(x), n - 1)
    return false
  })
}
const distinctNames = (def: SystemDef) => new Set(def.bodies.map((b) => b.name)).size === def.bodies.length
const names = (bodies: SystemBody[]) => bodies.map((b) => (b.orbits ? `${b.name} (moon of ${b.orbits})` : b.name)).join(', ') || 'none'

/** Every moon orbits a planet that is in the system; none orbits a moon. */
function moonOrbitsAPlanet(steps: Step[]): string | null {
  for (const { after } of steps) {
    for (const b of after.bodies) {
      if (!b.orbits) continue
      if (!after.bodies.some((p) => p.name === b.orbits && !p.orbits)) return `${b.name} orbits ${b.orbits}, which is not a planet in the system`
    }
  }
  return null
}

/**
 * An edit adds, removes or changes the one body it names, and leaves every
 * other body as it was. Removing a planet also returns its moons to the star.
 * Saving and reopening changes nothing.
 *
 * Checked on every edit that leaves each body with a name of its own, before
 * and after. The code finds bodies by name, so an edit that gives two bodies
 * one name is `names_stay_distinct`'s to catch: between them, every edit is
 * checked by one of the two.
 */
function editChangesOnlyItsBody(steps: Step[]): string | null {
  for (const { before, edit, after, touched } of steps) {
    if (!before || !edit || !distinctNames(before) || !distinctNames(after)) continue
    if (touched) return `${edit.kind} changed the system it was given`
    const gone = minus(before.bodies, after.bodies, whole)
    const added = minus(after.bodies, before.bodies, whole)
    const say = (what: string) => `${edit.kind}: ${what}. Before: ${names(before.bodies)}. After: ${names(after.bodies)}`
    const i = 'at' in edit ? index(edit.at, before) : -1
    // The panel offers these three on an editable system only; elsewhere they are no edit at all.
    const offered = before.origin === 'custom' || !['remove', 'setParent', 'duplicate', 'rename'].includes(edit.kind)
    const target = offered ? before.bodies[i] : undefined
    const room = before.bodies.length < MAX_BODIES

    switch (edit.kind) {
      case 'addWorld':
      case 'addRolled':
      case 'addMoon':
      case 'duplicate': {
        const accepted =
          edit.kind === 'addMoon' ? !!target && !target.orbits && room
            : edit.kind === 'duplicate' ? !!target && room
              : room
        if (gone.length) return say(`${names(gone)} changed or went missing`)
        if (!accepted) {
          if (added.length) return say(`refused, yet added ${names(added)}`)
          break
        }
        if (added.length !== 1) return say(`one body should have been added, and ${added.length} were: ${names(added)}`)
        const [b] = added
        if (edit.kind === 'addMoon' && b.orbits !== target!.name) return say(`the new moon orbits ${b.orbits ?? 'the star'}, not ${target!.name}`)
        if (edit.kind !== 'addMoon' && edit.kind !== 'duplicate' && b.orbits) return say(`the new world orbits ${b.orbits}, not the star`)
        if (edit.kind === 'duplicate' && (world(b) !== world(target!) || b.orbits !== target!.orbits)) return say(`the copy of ${target!.name} is a different world`)
        break
      }
      case 'remove': {
        if (!target) {
          if (gone.length || added.length) return say('nothing was named, yet the bodies changed')
          break
        }
        const moons = before.bodies.filter((b) => b.orbits === target.name)
        const expectedGone = [target, ...moons]
        if (minus(gone, expectedGone, whole).length || minus(expectedGone, gone, whole).length) return say(`expected ${names(expectedGone)} to change, and ${names(gone)} did`)
        if (minus(added, moons, itself).length || minus(moons, added, itself).length) return say(`the moons of ${target.name} should stay, around the star: ${names(added)}`)
        if (added.some((b) => b.orbits)) return say(`a moon of ${target.name} still orbits something`)
        break
      }
      case 'rename': {
        // The body keeps its place and everything but its name, and its moons follow it.
        const now = target ? after.bodies[i]?.name : undefined
        const expected = before.bodies.map((b, k) =>
          k === i && target ? { ...b, name: now! } : target && b.orbits === target.name ? { ...b, orbits: now } : b)
        if (minus(after.bodies, expected, whole).length || minus(expected, after.bodies, whole).length) {
          return say(target ? `only ${target.name} should have a new name, and its moons follow it` : 'nothing was named, yet the bodies changed')
        }
        if (!target) break
        const wanted = nameOf(edit.name, before, 'Peachmoss').trim().slice(0, 40)
        const free = !before.bodies.some((b, k) => k !== i && b.name === wanted)
        if (!wanted && now !== target.name) return say(`an empty name renamed ${target.name} to ${now}`)
        if (wanted && free && now !== wanted) return say(`${target.name} should be named ${wanted}, and is ${now}`)
        break
      }
      case 'setParent':
      case 'move':
      case 'saveAndReopen': {
        const allowed = edit.kind === 'saveAndReopen' || !target ? [] : [target]
        if (minus(gone, allowed, whole).length) return say(`${names(minus(gone, allowed, whole))} changed, and only ${names(allowed)} may`)
        if (minus(added, allowed, itself).length || added.length > gone.length) return say(`${names(added)} appeared`)
        // And the body named ends up where it was asked to go, or stays put when refused.
        const now = target && after.bodies.find((x) => x.name === target.name)
        if (edit.kind === 'setParent' && target) {
          const parentName = edit.parent === null ? '' : nameAt(edit.parent, before) ?? ''
          const parent = parentName ? before.bodies.find((x) => x.name === parentName) : null
          const accepted = !parentName
            || (!!parent && parent !== target && !parent.orbits && !before.bodies.some((x) => x.orbits === target.name))
          const wanted = accepted ? parentName || undefined : target.orbits
          if (now?.orbits !== wanted) return say(`${target.name} should orbit ${wanted ?? 'the star'}, and orbits ${now?.orbits ?? 'the star'}`)
        }
        if (edit.kind === 'move' && target && !target.orbits) {
          const wanted = Math.min(A_MAX, Math.max(A_MIN, edit.distance))
          if (now?.a !== wanted) return say(`${target.name} should be ${wanted} AU out, and is ${now?.a} AU out`)
        }
        break
      }
    }
  }
  return null
}

/** No edit gives two bodies in a system the same name. */
function namesStayDistinct(steps: Step[]): string | null {
  for (const { before, edit, after } of steps) {
    if (before && !distinctNames(before)) continue
    if (!distinctNames(after)) {
      const seen = new Set<string>()
      const twice = after.bodies.find((b) => seen.size === seen.add(b.name).size)
      return `${edit ? edit.kind : 'the starting system'} left two bodies named ${twice?.name}: ${names(after.bodies)}`
    }
  }
  return null
}

/**
 * Reopening a system saved before the fix keeps every body it really had, the
 * twin planet among them under a name of its own, and each moon once.
 */
function reopeningRepairsTwins(steps: Step[]): string | null {
  const { start, after } = steps[0]
  if (start?.kind !== 'saved') return null
  const real = sanitizeSystem(JSON.parse(JSON.stringify(duplicateSystem(BUILT_IN_SYSTEMS[start.at]))))
  const saved = savedBeforeTheFix(start)
  const lost = minus(real.bodies, after.bodies, whole)
  if (lost.length) return `reopening lost ${names(lost)}: ${names(after.bodies)}`
  const extra = minus(after.bodies, real.bodies, whole)
  if (saved.bodies.length === real.bodies.length) {
    return extra.length ? `reopening added ${names(extra)}` : null
  }
  const twin = saved.bodies[real.bodies.length]
  if (extra.length !== 1 || extra[0].orbits || extra[0].a !== twin.a || world(extra[0]) !== world(twin)) {
    return `reopening should add only the second ${twin.name}, under a name of its own, and added ${names(extra)}`
  }
  return null
}

/* --- telling a case ------------------------------------------------------ */

function tell(start: Start, edits: Edit[]): string {
  let def = begin(start)
  const lines = [
    `start: ${start.kind === 'catalog' ? `the catalogue's ${def.name}` : start.kind === 'copy' ? `a copy of the catalogue's ${BUILT_IN_SYSTEMS[start.at].name}` : start.kind === 'saved' ? `a copy of ${BUILT_IN_SYSTEMS[start.at].name} saved before the fix, as ${names(savedBeforeTheFix(start).bodies)}, reopened` : start.kind === 'empty' ? 'an empty system' : `rolled system ${start.seed}`} → ${names(def.bodies)}`,
  ]
  edits.forEach((e, n) => {
    const i = 'at' in e ? index(e.at, def) : -1
    const on = def.bodies[i]?.name ?? `(no body ${i + 1})`
    const what = {
      addWorld: () => `add the world "${nameOf((e as { name: string | Pick }).name, def, 'Peachmoss')}"`,
      addRolled: () => 'roll a world into orbit',
      addMoon: () => `add a moon to ${on}`,
      setParent: () => `make ${on} orbit ${(e as { parent: Pick | null }).parent === null ? 'the star' : nameAt((e as { parent: Pick }).parent, def) ?? 'the star'}`,
      remove: () => `remove ${on}`,
      duplicate: () => `duplicate ${on}`,
      move: () => `move ${on} to ${(e as { distance: number }).distance.toPrecision(3)} AU`,
      saveAndReopen: () => 'save and reopen',
      rename: () => `rename ${on} "${nameOf((e as { name: string | Pick }).name, def, 'Peachmoss')}"`,
    }[e.kind]()
    def = apply(def, e)
    lines.push(`${n + 1}. ${what} → ${names(def.bodies)}`)
  })
  return lines.join('\n')
}

/* --- running ------------------------------------------------------------- */

const rules: Array<[string, (steps: Step[]) => string | null]> = [
  ['moon_orbits_a_planet', moonOrbitsAPlanet],
  ['edit_changes_only_its_body', editChangesOnlyItsBody],
  ['names_stay_distinct', namesStayDistinct],
  ['reopening_repairs_twins', reopeningRepairsTwins],
]

/**
 * Runs one rule. With FORMAL_REPORT it never fails the test: it writes how
 * many inputs ran before the first failure, and the shrunk case, for check.mjs.
 */
async function check(rule: (steps: Step[]) => string | null) {
  let ran = 0
  let failing: { start: Start; edits: Edit[]; problem: string } | null = null
  const property = fc.property(startArb, editsArb, (start, edits) => {
    let problem: string | null
    try {
      problem = rule(play(start, edits))
    } catch (error) {
      problem = `the code threw: ${error instanceof Error ? error.message : String(error)}`
    }
    if (!failing) ran++
    // Shrinking calls this again with smaller inputs, so the last failure kept is the smallest.
    if (problem) failing = { start, edits, problem }
    return !problem
  })
  await fc.assert(property, { seed: SEED, numRuns: RUNS }).catch(() => {})
  return { ran, failing: failing as { start: Start; edits: Edit[]; problem: string } | null }
}

describe('system edits keep each moon with one planet', () => {
  const report = process.env.FORMAL_REPORT
  for (const [name, rule] of rules) {
    it(name, async () => {
      const { ran, failing } = await check(rule)
      if (report) {
        appendFileSync(report, `${JSON.stringify({
          property: name,
          ran,
          failed: !!failing,
          problem: failing?.problem ?? null,
          case: failing ? tell(failing.start, failing.edits) : null,
        })}\n`)
        return
      }
      expect(failing && `${failing.problem}\n${tell(failing.start, failing.edits)}`).toBeNull()
    }, 60_000)
  }
})
