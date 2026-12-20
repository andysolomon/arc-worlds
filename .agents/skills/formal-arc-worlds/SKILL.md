---
name: formal-arc-worlds
description: Checks Arc Worlds' formal claims against the real code. Today one claim, with property tests on the real system-editing functions, that every edit changes only the body it names and leaves each moon with one planet that is really there. Use after a change to src/lib/systems.ts, src/lib/orbit-edit.ts, the Systems panel's name field, the catalogue systems or sanitize, when a claim is stale, or before promising that editing or saving a system cannot add, lose or re-home a moon.
---

# Formal claims of Arc Worlds

Run from the repository root.

```bash
bun install
F=.agents/skills/formal-arc-worlds/scripts/formal.mjs
node $F verify           # everything: checks the claim, runs it, runs every break. Under a minute
```

No tools to set up: the only claim is property tests, run by the project's own Vitest and fast-check.

| Claim | Promise | Checked with |
|---|---|---|
| `moons-attached-once` | Every edit to a system adds, removes or changes only the body it names, and leaves each moon orbiting one planet that is really there. | fast-check on the real `addWorld`, `addRolledWorld`, `addMoon`, `setParent`, `removeBodyAt`, `duplicateBody`, `renameBody`, `moveOrbit` and `sanitizeSystem`: 4,000 generated systems for each of four properties, seed 7, each up to 20 edits |

The properties live in the suite, in `src/lib/system-edits.property.test.ts`, so `bun run test` runs them too, at 2,000 systems to keep the suite quick. The claim's `check.mjs` runs that file at 4,000, with `FORMAL_REPORT` set, and turns the result into what `formal.mjs` reads. The rarest break needs about 500.

`node $F show` prints what the claim assumes and leaves out. Read that before you repeat the promise to anyone.

## Names

The code finds a body's planet by name, so a name must belong to one body. `addWorld`, `addMoon`, `duplicateBody` and `renameBody` give a body the next free name in its line when its own is taken (Earth, then Earth II), shortened so that its numeral fits in the 40 characters a saved system keeps, and a renamed planet takes its moons with it. `names_stay_distinct` checks that every edit keeps names apart.

Systems saved before that fix can hold two bodies of one name, with the moons of that name listed twice. `sanitizeSystem` repairs them when they are opened: an exact copy goes, and a twin left over takes a free name. `reopening_repairs_twins` checks that on generated systems saved the way the old code saved them.

## After a change

```bash
node $F check                       # needs no tools: which claims the change made stale
node $F verify moons-attached-once
FC_SEED=3 FC_RUNS=10000 bun run test src/lib/system-edits.property.test.ts   # another seed, more runs
```

- A property that fails: the output has the edits, in a person's words, that break it, shrunk by fast-check. Replay them on the code before you blame the code: the generator or the check may be wrong. Don't weaken the property.
- `STALE`: read the diff it names. Update the generator, `claim.json` or the breaks if they no longer describe the code, run `verify`, then `node $F sync moons-attached-once`. Sync only what you confirmed.
- A new edit function, or a new caller that writes `system.bodies` itself, is not covered until the generator makes it: add it to `apply` in the test file and to `map` in `claim.json`.

A break's `find` text must be in the code once. When the code around it changes, write the break again so that it makes the same mistake.

## Limits

The run starts from the real catalogue and from generated systems, never from hand-written JSON. A rename is checked as `renameBody`; the panel's `NameInput`, which calls it when the field is left, is not run here (one e2e test drives it). Changing the star is not covered. Sizes, tilts and years are outside the promise.

`.agents/` is gitignored in this repo: committing this skill takes `git add -f .agents/skills/formal-arc-worlds`.
