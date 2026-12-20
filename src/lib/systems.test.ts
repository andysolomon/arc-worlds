import { describe, expect, it } from 'vitest'
import {
  ALPHA_CENTAURI, ANDROMEDA, ERIDANI_40, KEPLER_452, MILKY_WAY,
  PEGASI_51, PROXIMA, TAU_CETI, TRAPPIST,
} from '../data/systems'
import { ORBITS } from '../engine/planets'
import { periodFor, starRadius, starSize } from '../engine/scale'
import { CURRENT_GENERATOR_VERSION, LEGACY_GENERATOR_VERSION } from '../engine/types'
import {
  A_MAX, A_MIN, MASS_MAX, MASS_MIN, MAX_BODIES, STAR_KINDS,
  addMoon, addRolledWorld, addWorld, bodyFromWorld, dayFor, duplicateBody,
  duplicateSystem, emptySystem, hasRoom, moonHosts, nextDistance, removeBodyAt, renameBody, retime,
  rollSystem, sanitizeSystem, satPeriodFor, setParent, sortByDistance,
  worldInSystem,
} from './systems'
import { DEFAULT_PARAMS } from './params'

describe('periodFor', () => {
  it('reproduces the measured periods of the real planets', () => {
    // Kepler's third law is the whole reason a custom system can be given a
    // distance and still orbit believably, so it has to match the real ones.
    for (const [name, a, period] of ORBITS) {
      expect(periodFor(a, 1), `${name}`).toBeCloseTo(period, 0)
    }
  })

  it('speeds everything up around a heavier star', () => {
    expect(periodFor(1, 2)).toBeLessThan(periodFor(1, 1))
    expect(periodFor(1, 0.5)).toBeGreaterThan(periodFor(1, 1))
  })
})

describe('starRadius', () => {
  it('matches the real stars each kind stands in for', () => {
    // Rough measured radii: Proxima-like M dwarfs track mass almost exactly,
    // while Sirius A (2.06 M☉) is only 1.71 R☉ — the swelling slows above the Sun.
    const measured: Array<[number, number]> = [
      [0.28, 0.29], [0.78, 0.79], [1, 1], [1.6, 1.5], [2.4, 2.05],
    ]
    for (const [mass, radius] of measured) {
      expect(starRadius(mass), `${mass} M☉`).toBeCloseTo(radius, 1)
    }
  })

  it('tracks mass below the Sun and lags behind it above', () => {
    for (const m of [0.1, 0.3, 0.5]) expect(starRadius(m)).toBeCloseTo(m, 6)
    for (const m of [1.2, 2, 3]) {
      expect(starRadius(m * 1.5)).toBeGreaterThan(starRadius(m))
      expect(starRadius(m * 1.5)).toBeLessThan(starRadius(m) * 1.5)
    }
  })
})

describe('starSize', () => {
  it('leaves the Sun exactly where it was, so the Solar System is untouched', () => {
    expect(starSize(1)).toBe(1)
  })

  it('draws every star kind at a distinguishable size', () => {
    const drawn = STAR_KINDS.map((k) => Math.round(10 * starSize(k.mass)))
    expect(drawn).toEqual([...drawn].sort((a, b) => a - b))
    expect(new Set(drawn).size).toBe(STAR_KINDS.length)
  })

  it('compresses the range, so no star swallows the innermost orbit', () => {
    // True radii span about 7×; drawn, that is pulled in to roughly 2×, which
    // is the whole reason a blue-white star still leaves its inner planets room.
    const spread = starSize(2.4) / starSize(0.28)
    expect(spread).toBeGreaterThan(1.7)
    expect(spread).toBeLessThan(2.2)
  })

  it('stays sane at both ends of the mass slider', () => {
    for (const m of [MASS_MIN, MASS_MAX, 0, -5, 1e9]) {
      expect(starSize(m)).toBeGreaterThanOrEqual(0.62)
      expect(starSize(m)).toBeLessThanOrEqual(1.3)
    }
  })
})

describe('the built-in systems', () => {
  it('carries the measured orbits straight through to the Solar System', () => {
    expect(MILKY_WAY.origin).toBe('measured')
    // Nine planets orbit the Sun; the rest of the list is their moons.
    const planets = MILKY_WAY.bodies.filter((b) => !b.orbits)
    expect(planets).toHaveLength(9)
    planets.forEach((b, i) => {
      expect(b.a).toBe(ORBITS[i][1])
      expect(b.period).toBe(ORBITS[i][2])
      // Pluto has no CC BY photographic map, so it renders procedurally and
      // claims its measured identity through the canonical seed instead.
      if (b.name === 'Pluto') expect(b.texture).toBeNull()
      else expect(b.texture).toMatch(/^images2k\//)
    })
    expect(MILKY_WAY.bodies.find((b) => b.name === 'Saturn')?.ring).toBeTruthy()
  })

  it("gives Pluto its odd orbit: crossing Neptune's, well out of the plane", () => {
    const pluto = MILKY_WAY.bodies.find((b) => b.name === 'Pluto')!
    const neptune = MILKY_WAY.bodies.find((b) => b.name === 'Neptune')!
    // Perihelion inside Neptune's orbit — the 1979–1999 arrangement, forever.
    expect(pluto.a * (1 - pluto.e)).toBeLessThan(neptune.a)
    expect(pluto.inc).toBeGreaterThan(15)
    // Mutually locked with Charon, spinning backwards, on its side and then some.
    expect(pluto.day).toBeLessThan(0)
    expect(pluto.tilt).toBeGreaterThan(90)
  })

  it('keeps the Sun exactly white, which is what leaves it rendered untouched', () => {
    // The star shader paints the Sun from a hand-tuned ramp and generates every
    // other star from its own colour, crossfading on distance from white. Give
    // the Sun a tint and it quietly stops being the painted one.
    expect(MILKY_WAY.star.color).toBe(0xffffff)
  })

  it('labels the observed systems and gives their imagined surfaces no maps', () => {
    for (const s of [TRAPPIST, PROXIMA, PEGASI_51, KEPLER_452]) {
      expect(s.origin).toBe('observed')
      expect(s.sub).toMatch(/observed/)
      for (const b of s.bodies) expect(b.texture).toBeNull()
    }
  })

  it('carries measured periods that Kepler reproduces from the distances', () => {
    // The observed orbits must be self-consistent under the same law the app
    // uses everywhere, or duplicating one would visibly re-time it on save.
    for (const s of [TRAPPIST, PROXIMA, PEGASI_51, KEPLER_452]) {
      for (const b of s.bodies) {
        const derived = periodFor(b.a, s.star.mass)
        expect(Math.abs(derived - b.period) / b.period, b.name).toBeLessThan(0.02)
      }
    }
  })

  it('lets a duplicated TRAPPIST-1 survive sanitisation intact', () => {
    const out = sanitizeSystem(duplicateSystem(TRAPPIST))
    expect(out.origin).toBe('custom')
    expect(out.bodies).toHaveLength(7)
    // The tightest orbit sits inside the old 0.04 AU floor; the new floor
    // keeps its measured distance rather than shoving it outward.
    expect(out.bodies[0].a).toBeCloseTo(0.01154, 5)
    expect(out.star.mass).toBeCloseTo(0.0898, 4)
  })

  it('marks every homage system as imagined, with no photographic maps', () => {
    for (const s of [ERIDANI_40, TAU_CETI, ALPHA_CENTAURI]) {
      expect(s.origin, s.name).toBe('imagined')
      expect(s.sub, s.name).toMatch(/imagined/)
      for (const b of s.bodies) expect(b.texture, b.name).toBeNull()
    }
  })

  it('derives every homage year from its own star, like everything else', () => {
    // The fictions are invented but the physics is not negotiable: a saved
    // copy re-derives periods on sanitisation, so they must already agree.
    for (const s of [ERIDANI_40, TAU_CETI, ALPHA_CENTAURI]) {
      // Satellites orbit their planet, not the star, so Kepler-from-the-star
      // has nothing to say about them.
      for (const b of s.bodies.filter((x) => !x.orbits)) {
        const derived = periodFor(b.a, s.star.mass)
        expect(Math.abs(derived - b.period) / b.period, b.name).toBeLessThan(0.001)
      }
    }
  })

  it('gives every story world its canonical seed, so it keeps its identity', () => {
    const seeds: Record<string, number | undefined> = {
      Erid: 2021, Adrian: 1021, Pandora: 2009,
    }
    for (const s of [ERIDANI_40, TAU_CETI, ALPHA_CENTAURI]) {
      for (const b of s.bodies) {
        if (seeds[b.name] !== undefined) expect(b.params.seed, b.name).toBe(seeds[b.name])
      }
    }
  })

  it('puts Pandora in orbit around Polyphemus, as the fiction has it', () => {
    const [polyphemus, pandora] = ALPHA_CENTAURI.bodies
    expect(polyphemus.name).toBe('Polyphemus')
    expect(pandora.name).toBe('Pandora')
    expect(pandora.orbits).toBe('Polyphemus')
    // Its distance and year are its own, measured from the planet.
    expect(pandora.a).toBeLessThan(polyphemus.a)
    expect(pandora.period).toBeLessThan(0.05)
  })

  it('keeps every satellite listed directly after the planet it orbits', () => {
    // A satellite's distance is measured from its planet, so sorting the list
    // by distance alone would file the Moon in front of Mercury.
    const sorted = sortByDistance(MILKY_WAY.bodies)
    for (let i = 0; i < sorted.length; i++) {
      const b = sorted[i]
      if (!b.orbits) continue
      const parent = sorted.findIndex((x) => x.name === b.orbits)
      expect(parent, b.name).toBeGreaterThanOrEqual(0)
      expect(parent, b.name).toBeLessThan(i)
      // Nothing orbiting the star may come between a planet and its moons.
      for (let k = parent + 1; k < i; k++) expect(sorted[k].orbits, b.name).toBeTruthy()
    }
  })

  it('lets a duplicated Solar System keep its moons through sanitisation', () => {
    const out = sanitizeSystem(duplicateSystem(MILKY_WAY))
    expect(out.bodies).toHaveLength(MILKY_WAY.bodies.length)
    const moon = out.bodies.find((b) => b.name === 'Moon')!
    expect(moon.orbits).toBe('Earth')
    // Its year is its own — a Kepler year at 0.00257 AU from the Sun would be
    // about a day and a half, which is not what the Moon does.
    expect(moon.period).toBeCloseTo(27.322 / 365.25, 4)
    expect(moon.a).toBeCloseTo(0.002569, 5)
  })

  it('marks Andromeda as imagined and gives it no photographic maps', () => {
    expect(ANDROMEDA.origin).toBe('imagined')
    expect(ANDROMEDA.sub).toMatch(/imagined/)
    for (const b of ANDROMEDA.bodies) expect(b.texture).toBeNull()
  })

  it('derives Andromeda’s years from its own star', () => {
    for (const b of ANDROMEDA.bodies) {
      expect(b.period).toBeCloseTo(periodFor(b.a, ANDROMEDA.star.mass), 6)
    }
  })
})

describe('sanitizeSystem', () => {
  it('never lets a payload claim its numbers are measured', () => {
    const out = sanitizeSystem({ ...MILKY_WAY, origin: 'measured' })
    expect(out.origin).toBe('custom')
  })

  it('clamps everything hostile without throwing', () => {
    const out = sanitizeSystem({
      id: '../../etc/passwd',
      name: '  ',
      star: { name: '', color: 1e12, mass: 9999 },
      bodies: Array.from({ length: 50 }, () => ({
        name: '',
        a: 1e9,
        e: 5,
        radius: 999,
        period: 0.0001,
        params: { preset: 'temperate', water: 5, texture: '../../etc/passwd' },
        ring: { inner: -5, outer: 1e9, opacity: 44, map: '/etc/passwd', bands: [[9, 9, 9, 9]] },
      })),
    })

    expect(out.id).toBe('etcpasswd')
    expect(out.name).toBe('Untitled system')
    expect(out.star.mass).toBe(MASS_MAX)
    expect(out.star.color).toBeLessThanOrEqual(0xffffff)
    expect(out.bodies).toHaveLength(MAX_BODIES)

    const b = out.bodies[0]
    expect(b.a).toBe(A_MAX)
    expect(b.e).toBeLessThanOrEqual(0.7)
    expect(b.radius).toBeLessThanOrEqual(16)
    expect(b.params.texture).toBeNull()
    expect(b.params.water).toBe(1)
    expect(b.ring?.map).toBeUndefined()
    expect(b.ring?.opacity).toBeLessThanOrEqual(1)
  })

  it('derives the period rather than trusting the one it was sent', () => {
    const out = sanitizeSystem({
      star: { mass: 1 },
      bodies: [{ name: 'X', a: 4, period: 0.001, params: DEFAULT_PARAMS }],
    })
    expect(out.bodies[0].period).toBeCloseTo(periodFor(4, 1), 6)
  })

  it('survives rubbish input', () => {
    for (const junk of [null, undefined, 42, 'nope', [], { bodies: 'no' }]) {
      const out = sanitizeSystem(junk)
      expect(out.origin).toBe('custom')
      expect(out.bodies).toEqual([])
    }
  })

  it('orders a saved system outward from its star', () => {
    const out = sanitizeSystem({
      star: { mass: 1 },
      bodies: [3, 0.5, 9, 1].map((a) => ({ name: `w${a}`, a, params: DEFAULT_PARAMS })),
    })
    expect(out.bodies.map((b) => b.a)).toEqual([0.5, 1, 3, 9])
  })

  it('preserves explicit generator versions while migrating unversioned bodies to v1', () => {
    const out = sanitizeSystem({
      star: { mass: 1 },
      bodies: [
        { name: 'Legacy', a: 1, params: { ...DEFAULT_PARAMS, generatorVersion: undefined } },
        { name: 'New', a: 2, params: { ...DEFAULT_PARAMS, generatorVersion: CURRENT_GENERATOR_VERSION } },
      ],
    })
    expect(out.bodies.find((b) => b.name === 'Legacy')?.params.generatorVersion)
      .toBe(LEGACY_GENERATOR_VERSION)
    expect(out.bodies.find((b) => b.name === 'New')?.params.generatorVersion)
      .toBe(CURRENT_GENERATOR_VERSION)
  })
})

describe('duplicateSystem', () => {
  const copy = duplicateSystem(MILKY_WAY)

  it('becomes editable but keeps what makes the planets look right', () => {
    expect(copy.origin).toBe('custom')
    expect(copy.bodies.map((b) => b.texture)).toEqual(MILKY_WAY.bodies.map((b) => b.texture))
    expect(copy.bodies.find((b) => b.name === 'Saturn')?.ring).toBeTruthy()
  })

  it('does not share state with the original', () => {
    const c = duplicateSystem(MILKY_WAY)
    c.bodies[0].a = 99
    c.bodies[0].params.seed = 1
    c.star.mass = 2
    expect(MILKY_WAY.bodies[0].a).toBe(ORBITS[0][1])
    expect(MILKY_WAY.bodies[0].params.seed).not.toBe(1)
    expect(MILKY_WAY.star.mass).toBe(1)
  })
})

describe('retime', () => {
  it('re-derives every period when the star changes', () => {
    const heavier = retime({ ...duplicateSystem(ANDROMEDA), star: { ...ANDROMEDA.star, mass: 2 } })
    heavier.bodies.forEach((b, i) => {
      expect(b.period).toBeCloseTo(periodFor(b.a, 2), 6)
      expect(b.period).toBeLessThan(ANDROMEDA.bodies[i].period)
    })
  })
})

describe('bodyFromWorld', () => {
  it('is deterministic for a given world', () => {
    const a = bodyFromWorld('X', DEFAULT_PARAMS, 1, 1)
    const b = bodyFromWorld('X', DEFAULT_PARAMS, 1, 1)
    expect(a).toEqual(b)
  })

  it('turns a retrograde sculpt into a retrograde day', () => {
    expect(dayFor({ ...DEFAULT_PARAMS, spinDir: -1 })).toBeLessThan(0)
    expect(dayFor({ ...DEFAULT_PARAMS, spinDir: 1 })).toBeGreaterThan(0)
    // A faster spin slider means a shorter day.
    expect(dayFor({ ...DEFAULT_PARAMS, spinSpeed: 1 })).toBeLessThan(
      dayFor({ ...DEFAULT_PARAMS, spinSpeed: 0 }),
    )
  })

  it('places each new world outside the last', () => {
    let def = { ...ANDROMEDA, bodies: [] as typeof ANDROMEDA.bodies }
    for (let i = 0; i < 3; i++) {
      const a = nextDistance(def)
      def = { ...def, bodies: sortByDistance([...def.bodies, bodyFromWorld(`w${i}`, DEFAULT_PARAMS, a, 1)]) }
    }
    const dists = def.bodies.map((b) => b.a)
    expect(dists).toEqual([...dists].sort((x, y) => x - y))
    expect(new Set(dists).size).toBe(3)
  })
})

describe('adding a world', () => {
  /** A system filled to the limit, one rolled world at a time. */
  const filled = () => {
    let s = emptySystem(3)
    for (let i = 0; i < MAX_BODIES; i++) s = addRolledWorld(s, undefined, i)
    return s
  }

  it('rolls the type it was asked for, straight into orbit', () => {
    // The point of this route is that a world need never pass through the
    // sculptor at all, so the system has to come back with one already in it.
    const s = addRolledWorld(emptySystem(7), 'ice', 42)
    expect(s.bodies).toHaveLength(1)
    expect(s.bodies[0].params.preset).toBe('ice')
    expect(s.bodies[0].params.generatorVersion).toBe(CURRENT_GENERATOR_VERSION)
  })

  it('is reproducible from its seed', () => {
    expect(addRolledWorld(emptySystem(7), 'lava', 9)).toEqual(addRolledWorld(emptySystem(7), 'lava', 9))
  })

  it('keeps every orbit distinct even when the system is filled to the limit', () => {
    // Geometric spacing alone overshoots the outer limit around the tenth
    // world; clamping there would stack the last few at the same distance.
    const dists = filled().bodies.map((b) => b.a)
    expect(dists).toHaveLength(MAX_BODIES)
    for (let i = 1; i < dists.length; i++) expect(dists[i]).toBeGreaterThan(dists[i - 1])
    expect(Math.max(...dists)).toBeLessThanOrEqual(A_MAX)
  })

  it('refuses a full system rather than dropping the world in silence', () => {
    const s = filled()
    expect(hasRoom(s)).toBe(false)
    expect(addWorld(s, 'One more', DEFAULT_PARAMS)).toBe(s)
  })

  it('adds to an editable copy when the system is read-only', () => {
    // From the world gallery the system is not even on screen, so refusing the
    // click would be inexplicable — copying the Solar System is the honest move.
    const out = addWorld(MILKY_WAY, 'Peachmoss', DEFAULT_PARAMS)
    expect(out.origin).toBe('custom')
    expect(out.bodies).toHaveLength(MILKY_WAY.bodies.length + 1)
    // Not on the end any more: a new world goes to the emptiest gap there is,
    // which in this system is the belt, so it sorts in between Mars and
    // Jupiter rather than past Pluto. What has to hold is that it arrived,
    // with an orbit of its own that no other body already occupies.
    const added = out.bodies.find((b) => b.name === 'Peachmoss')!
    expect(added).toBeDefined()
    expect(added.a).toBeGreaterThan(0)
    for (const b of out.bodies) {
      if (b !== added && !b.orbits) expect(b.a, b.name).not.toBeCloseTo(added.a, 6)
    }

    // The original is untouched: nine planets and their moons, as before.
    expect(MILKY_WAY.origin).toBe('measured')
    expect(MILKY_WAY.bodies.filter((b) => !b.orbits)).toHaveLength(9)
  })

  it('never leaves a world nameless', () => {
    expect(addWorld(emptySystem(1), '   ', DEFAULT_PARAMS).bodies[0].name).toBe('Untitled world')
  })

  it('gives a world whose name is taken the next name in its line', () => {
    // Bodies find their planet by name, so two of one name would share each
    // other's moons: adding an Earth to the Solar System used to add a Moon too.
    const out = addWorld(MILKY_WAY, 'Earth', DEFAULT_PARAMS)
    expect(out.bodies).toHaveLength(MILKY_WAY.bodies.length + 1)
    expect(out.bodies.filter((b) => b.name === 'Moon')).toHaveLength(1)
    expect(out.bodies.filter((b) => b.name === 'Earth II')).toHaveLength(1)
    expect(out.bodies.find((b) => b.name === 'Moon')?.orbits).toBe('Earth')

    let s = addWorld(emptySystem(1), 'Peachmoss', DEFAULT_PARAMS)
    s = addWorld(s, 'Peachmoss', DEFAULT_PARAMS)
    expect(s.bodies.map((b) => b.name).sort()).toEqual(['Peachmoss', 'Peachmoss II'])
    expect(addMoon(s, 0, undefined, 7).bodies).toHaveLength(3)
  })

  it('names a new moon apart from every body already in the system', () => {
    // A world rolled from the same seed as the moon carries the same name.
    const s = addRolledWorld(emptySystem(1), 'temperate', 7)
    const moon = addMoon(s, 0, 'temperate', 7)
    expect(new Set(moon.bodies.map((b) => b.name)).size).toBe(2)
  })

  it('keeps every name distinct, and short enough to save, in a full system', () => {
    let s = emptySystem(1)
    const long = 'A'.repeat(40)
    while (hasRoom(s)) s = addWorld(s, long, DEFAULT_PARAMS)
    const names = s.bodies.map((b) => b.name)
    expect(new Set(names).size).toBe(MAX_BODIES)
    for (const n of names) expect(n.length, n).toBeLessThanOrEqual(40)
    // Saving cuts names at 40 characters, so they must survive a round trip.
    expect(sanitizeSystem(JSON.parse(JSON.stringify(s))).bodies.map((b) => b.name).sort()).toEqual([...names].sort())
  })

  it('repairs a system saved with two bodies of one name', () => {
    // Before new bodies took free names, adding an Earth to a copy of the Solar
    // System saved a second Earth, and the Moon under both of them.
    const copy = duplicateSystem(MILKY_WAY)
    const earth = copy.bodies.find((b) => b.name === 'Earth')!
    const moon = copy.bodies.find((b) => b.name === 'Moon')!
    const saved = { ...copy, bodies: [...copy.bodies, { ...earth, a: 40 }, { ...moon }] }

    const out = sanitizeSystem(JSON.parse(JSON.stringify(saved)))
    expect(out.bodies).toHaveLength(copy.bodies.length + 1)
    expect(out.bodies.filter((b) => b.name === 'Moon')).toHaveLength(1)
    expect(out.bodies.find((b) => b.name === 'Moon')?.orbits).toBe('Earth')
    expect(out.bodies.find((b) => b.name === 'Earth II')?.a).toBe(40)
    // And saving it again changes nothing more.
    expect(sanitizeSystem(JSON.parse(JSON.stringify(out)))).toEqual(out)
  })

  it('lists a moon once, even under two planets of its name', () => {
    const planet = { ...MILKY_WAY.bodies.find((b) => b.name === 'Earth')! }
    const moon = MILKY_WAY.bodies.find((b) => b.name === 'Moon')!
    expect(sortByDistance([planet, { ...planet, a: 40 }, moon])).toHaveLength(3)
  })
})

describe('renameBody', () => {
  const system = duplicateSystem(MILKY_WAY)
  const at = (name: string) => system.bodies.findIndex((b) => b.name === name)

  it('takes a planet\'s moons along to its new name', () => {
    const out = renameBody(system, at('Earth'), 'Terra')
    expect(out.bodies[at('Earth')].name).toBe('Terra')
    expect(out.bodies.find((b) => b.name === 'Moon')?.orbits).toBe('Terra')
    expect(out.bodies.map((b) => b.orbits)).toEqual(
      system.bodies.map((b) => (b.orbits === 'Earth' ? 'Terra' : b.orbits)),
    )
  })

  it('gives a name another body has the next one in its line', () => {
    // Jupiter's moons go with it, and Saturn keeps its own.
    const out = renameBody(system, at('Jupiter'), 'Saturn')
    expect(out.bodies[at('Jupiter')].name).toBe('Saturn II')
    expect(out.bodies.find((b) => b.name === 'Io')?.orbits).toBe('Saturn II')
    expect(out.bodies.find((b) => b.name === 'Titan')?.orbits).toBe('Saturn')
  })

  it('keeps the old name for an empty one, and trims what it keeps', () => {
    expect(renameBody(system, at('Earth'), '   ')).toBe(system)
    expect(renameBody(system, at('Earth'), '  Terra  ').bodies[at('Earth')].name).toBe('Terra')
    expect(renameBody(system, at('Earth'), 'x'.repeat(60)).bodies[at('Earth')].name).toHaveLength(40)
  })
})

describe('duplicateBody', () => {
  const base = addWorld(emptySystem(5), 'Mirabelle', DEFAULT_PARAMS)
  const dup = duplicateBody(base, 0)

  it('copies the world onto its own orbit further out', () => {
    expect(dup.bodies).toHaveLength(2)
    expect(dup.bodies[1].a).toBeGreaterThan(dup.bodies[0].a)
    expect(dup.bodies[1].period).toBeCloseTo(periodFor(dup.bodies[1].a, dup.star.mass), 6)
    expect(dup.bodies[1].params).toEqual(base.bodies[0].params)
  })

  it('carries the name on down the line rather than calling it a copy', () => {
    expect(dup.bodies[1].name).toBe('Mirabelle II')
    expect(duplicateBody(dup, 0).bodies.at(-1)?.name).toBe('Mirabelle III')
    // A world that already has a suffix carries on from where it is, rather
    // than backfilling a lower numeral: a copy of Mirabelle II is Mirabelle III.
    expect(duplicateBody(dup, 1).bodies.at(-1)?.name).toBe('Mirabelle III')
    const iv = addWorld(emptySystem(5), 'Mirabelle IV', DEFAULT_PARAMS)
    expect(duplicateBody(iv, 0).bodies.at(-1)?.name).toBe('Mirabelle V')
    // Names a sculpted world happens to carry are never mistaken for numerals.
    const minor = addWorld(emptySystem(5), 'Glimkin Minor', DEFAULT_PARAMS)
    expect(duplicateBody(minor, 0).bodies.at(-1)?.name).toBe('Glimkin Minor II')
  })

  it('does not share state with the world it copied', () => {
    const d = duplicateBody(base, 0)
    d.bodies[1].params.seed = 999
    expect(base.bodies[0].params.seed).not.toBe(999)
  })

  it('refuses an index that is not a world, or a system it may not edit', () => {
    expect(duplicateBody(base, 9)).toBe(base)
    expect(duplicateBody(MILKY_WAY, 0)).toBe(MILKY_WAY)
  })
})

describe('rollSystem', () => {
  it('is reproducible from its seed', () => {
    expect(rollSystem(1234)).toEqual(rollSystem(1234))
    expect(rollSystem(1234).name).not.toBe(rollSystem(4321).name)
  })

  it('always produces something the server would accept unchanged', () => {
    for (let seed = 0; seed < 40; seed++) {
      const rolled = rollSystem(seed)
      expect(rolled.bodies.length).toBeGreaterThanOrEqual(3)
      expect(rolled.bodies.length).toBeLessThanOrEqual(MAX_BODIES)

      const clean = sanitizeSystem(rolled)
      expect(clean.bodies).toHaveLength(rolled.bodies.length)
      // Distances strictly increase outward, so no two worlds share an orbit.
      const dists = clean.bodies.map((b) => b.a)
      for (let i = 1; i < dists.length; i++) expect(dists[i]).toBeGreaterThan(dists[i - 1])
      // And every year is the one its distance implies.
      for (const b of clean.bodies) {
        expect(b.period).toBeCloseTo(periodFor(b.a, clean.star.mass), 6)
      }
    }
  })

  it('uses the current generator for rolled and bundled seeded worlds', () => {
    expect(rollSystem(1234).bodies.every(
      (b) => b.params.generatorVersion === CURRENT_GENERATOR_VERSION,
    )).toBe(true)
    expect(MILKY_WAY.bodies.every(
      (b) => b.params.generatorVersion === CURRENT_GENERATOR_VERSION,
    )).toBe(true)
  })
})

describe('worldInSystem', () => {
  const params = { ...DEFAULT_PARAMS, seed: 777 }

  it('finds a world that was added, whatever it was renamed to', () => {
    const sys = addWorld(emptySystem(1), 'Original', params)
    expect(worldInSystem(sys, params)).toBe(true)
    // Identity is the params, not the name on the card.
    const renamed = {
      ...sys,
      bodies: sys.bodies.map((b) => ({ ...b, name: 'Something else' })),
    }
    expect(worldInSystem(renamed, params)).toBe(true)
  })

  it('does not match a different world of the same type', () => {
    const sys = addWorld(emptySystem(1), 'Original', params)
    expect(worldInSystem(sys, { ...params, seed: 778 })).toBe(false)
    expect(worldInSystem(sys, { ...params, water: params.water + 0.2 })).toBe(false)
    // Generator version is geography, so the same seed/sliders interpreted by
    // v2 cannot be mistaken for the v1 world already in orbit.
    expect(worldInSystem(sys, { ...params, generatorVersion: CURRENT_GENERATOR_VERSION })).toBe(false)
  })

  it('ignores render controls, which are not part of a world', () => {
    const sys = addWorld(emptySystem(1), 'Original', params)
    expect(
      worldInSystem(sys, { ...params, mode: 'system', sizeMode: 'scale', showPaths: false }),
    ).toBe(true)
  })

  it('is empty-system safe', () => {
    expect(worldInSystem(emptySystem(1), params)).toBe(false)
  })
})

describe('building your own moons', () => {
  const twoWorlds = () => {
    let d = addRolledWorld(emptySystem(11), 'temperate', 5)
    d = addRolledWorld(d, 'gasAmber', 6)
    return d
  }

  it('rolls a moon into orbit around the body you asked for', () => {
    const d = addMoon(twoWorlds(), 0)
    const moon = d.bodies.find((b) => b.orbits)!
    expect(moon.orbits).toBe(d.bodies[0].name)
    // Its distance is measured from the planet, so it is far inside the
    // floor an ordinary orbit has to clear.
    expect(moon.a).toBeLessThan(A_MIN)
    expect(moon.period).toBeGreaterThan(0)
  })

  it('derives a moon’s year from the planet, close to the real ones', () => {
    // The Moon at its true distance from an Earth-sized planet.
    expect(satPeriodFor(0.002569, 1, false) * 365.25).toBeCloseTo(27.3, 0)
    // A bigger planet pulls harder, so the same orbit comes round sooner.
    expect(satPeriodFor(0.002569, 4, false)).toBeLessThan(satPeriodFor(0.002569, 1, false))
  })

  it('offers exactly the bodies a moon could orbit, with usable indices', () => {
    // What the moon maker on Worlds home asks before it offers a host: the
    // planets, and never a satellite, since addMoon would refuse one anyway.
    const d = addMoon(twoWorlds(), 0)
    const hosts = moonHosts(d)
    expect(hosts.map((h) => h.name)).toEqual(
      d.bodies.filter((b) => !b.orbits).map((b) => b.name),
    )
    // The index has to address the same system it was asked about — the
    // sort in addMoon moves bodies around, so a stale one aims at a stranger.
    for (const h of hosts) expect(d.bodies[h.index].name).toBe(h.name)
    // And every one of them is a host addMoon will actually accept.
    for (const h of hosts) expect(addMoon(d, h.index)).not.toBe(d)
  })

  it('refuses moons of moons, in both directions', () => {
    const d = addMoon(twoWorlds(), 0)
    const moonIndex = d.bodies.findIndex((b) => b.orbits)
    // Neither by asking for a moon of a moon...
    expect(addMoon(d, moonIndex)).toBe(d)
    // ...nor by making a planet that already has one into a moon itself.
    const planetIndex = d.bodies.findIndex((b) => !b.orbits)
    const other = d.bodies.find((b, k) => !b.orbits && k !== planetIndex)!
    expect(setParent(d, planetIndex, other.name)).toBe(d)
  })

  it('returns a world to the star, with a distance that means something', () => {
    const d = addMoon(twoWorlds(), 0)
    const i = d.bodies.findIndex((b) => b.orbits)
    const back = setParent(d, i, '')
    const world = back.bodies.find((b) => b.name === d.bodies[i].name)!
    expect(world.orbits).toBeUndefined()
    // Its old distance was measured from a planet and would be nonsense here.
    expect(world.a).toBeGreaterThanOrEqual(A_MIN)
  })

  it('does not leave a moon orbiting a planet that has been removed', () => {
    const d = addMoon(twoWorlds(), 0)
    const parent = d.bodies.find((b) => !b.orbits)!
    const out = removeBodyAt(d, d.bodies.indexOf(parent))
    expect(out.bodies.some((b) => b.name === parent.name)).toBe(false)
    for (const b of out.bodies) expect(b.orbits).toBeUndefined()
  })

  it('survives the round trip through storage', () => {
    const out = sanitizeSystem(addMoon(twoWorlds(), 0))
    const moon = out.bodies.find((b) => b.orbits)!
    expect(moon.orbits).toBeTruthy()
    expect(out.bodies.some((b) => b.name === moon.orbits)).toBe(true)
  })
})

describe('where a new world goes', () => {
  it('fills the emptiest gap rather than the far end of everything', () => {
    // The bug: dropped outside a system that already reaches Pluto, a new
    // world landed at 67 AU with a 550-year year. Kepler was right and the
    // placement was useless — at fourteen seconds to the drawn year that is
    // one lap every two hours, which reads as a planet that does not move.
    const a = nextDistance(MILKY_WAY)
    expect(a).toBeGreaterThan(1.6)
    expect(a).toBeLessThan(5.2)
    // The belt between Mars and Jupiter, which is where it belongs.
    expect(a).toBeCloseTo(Math.sqrt(1.5237 * 5.2029), 4)
    // And a year somebody can watch go round, rather than one they cannot.
    expect(periodFor(a, 1)).toBeLessThan(6)
  })

  it('still grows outward while outside is the emptiest place there is', () => {
    // A system being built from nothing must behave exactly as it always did:
    // each world outside the last, 1.7× out, none of them stacked.
    let def = emptySystem(1)
    const placed: number[] = []
    for (let i = 0; i < 5; i++) {
      const a = nextDistance(def)
      placed.push(a)
      def = { ...def, bodies: sortByDistance([...def.bodies, bodyFromWorld(`w${i}`, DEFAULT_PARAMS, a, 1)]) }
    }
    expect(placed[0]).toBeCloseTo(0.6, 6)
    for (let i = 1; i < placed.length; i++) {
      expect(placed[i], `world ${i}`).toBeCloseTo(placed[i - 1] * 1.7, 6)
    }
  })

  it('ignores moons, which are measured from somewhere else entirely', () => {
    // A satellite's distance is in AU from its planet, so it is not a rung on
    // this ladder at all — reading it as one would put a new world between two
    // orbits that were never next to each other.
    const withMoons = MILKY_WAY
    const withoutMoons = { ...MILKY_WAY, bodies: MILKY_WAY.bodies.filter((b) => !b.orbits) }
    expect(nextDistance(withMoons)).toBeCloseTo(nextDistance(withoutMoons), 9)
  })
})
