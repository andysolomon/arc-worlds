---
name: formal-arc-worlds
description: Checks Arc Worlds' formal claims against the real code. With property tests, that every system edit changes only the body it names and leaves each moon with one planet that is really there. With property tests too, that a saved or shared world reopens as it was saved and that opening any saved payload gives a world the renderer can draw. With TLA+, that every view asking the v2 terrain worker for a world ends up drawn with its latest request, and never with one it replaced. Use after a change to src/lib/systems.ts, src/lib/orbit-edit.ts, the Systems panel's name field, the catalogue systems, sanitize, src/engine/brush.ts, api/worlds, the Sculpt panel or brush controls, saving and opening in App.tsx, src/engine/v2/client.ts, src/engine/v2/worker.ts or the viewport's terrain requests, when a claim is stale, or before promising any of them.
---

# Formal claims of Arc Worlds

Run from the repository root.

```bash
bun install
F=.agents/skills/formal-arc-worlds/scripts/formal.mjs
node $F setup tla        # TLC and Java, pinned, in ~/.cache/arc-formal. Once per machine
node $F verify           # everything: checks each claim, runs it, runs every break. About ten minutes
```

`moons-attached-once` and `world-reopens-as-saved` need no tools beyond the project's own Vitest and fast-check. `terrain-latest-drawn` needs TLC from `setup tla`, and Node 24 or later, which runs the TypeScript of the client and worker directly.

| Claim | Promise | Checked with |
|---|---|---|
| `terrain-latest-drawn` | While the page is awake, every view that asked the terrain worker for a world ends up showing the terrain of its latest request, and never shows terrain from a request it replaced. | TLA+: every order of steps for an orbit preview asked for twice and a focused world once, a pause and a wake, and a view taken down or the worker crashing, compared on every step with the real `V2TerrainClient` and worker |
| `world-reopens-as-saved` | A world reopens as it was saved, as the draft, a share link, the gallery or the copy on this device: the same terrain, sculpting, colours, rings and light, under the same name; and whatever a saved world holds, the world opened from it holds nothing the renderer cannot draw. | fast-check on the real `sanitize`, `readStrokes`, `saveWorld`, `getWorld`, `listWorlds`, `saveLocal`, `localItems` and the `api/worlds` handlers, with the database stood in for: 4,000 generated cases for each of seven properties, seed 7 |
| `moons-attached-once` | Every edit to a system adds, removes or changes only the body it names, and leaves each moon orbiting one planet that is really there. | fast-check on the real `addWorld`, `addRolledWorld`, `addMoon`, `setParent`, `removeBodyAt`, `duplicateBody`, `renameBody`, `moveOrbit` and `sanitizeSystem`: 4,000 generated systems for each of four properties, seed 7, each up to 20 edits |

The properties live in the suite, in `src/lib/system-edits.property.test.ts`, so `bun run test` runs them too, at 2,000 systems to keep the suite quick. The claim's `check.mjs` runs that file at 4,000, with `FORMAL_REPORT` set, and turns the result into what `formal.mjs` reads. The rarest break needs about 500.

## Saving and reopening a world

`src/lib/world-save.property.test.ts` makes worlds the way the editor does: from a new world, a world type, a visited system body, a real world, a clone, a deep-time branch, or a saved payload, then up to 20 edits from the Sculpt panel, the Seed field, the brush and the Name field. It saves each through the real client calls and API handlers, with `fetch` routed to the handlers and a stand-in for the database that keeps a row as JSON, or through the draft or the copy on this device, and opens it again. "Looks the same" is the terrain worker's cache key for the world's geography, `terrainV2CanonicalKey`, and every setting the renderer reads beside it. The test repeats the editor's handlers rather than running the components, so `App.tsx`, `SculptPanel.tsx` and `BrushTools.tsx` are in `covers`. Its `check.mjs` runs it at 4,000 cases; the rarest break needs about 600.

The check found five bugs, now fixed: seeds of a million or more, which the Seed field took and saving wrapped round; names past the 60 characters saving keeps, typed or made by Clone; a seed, ring count or moon count saved as a JSON object that `Number()` throws on; texture paths the app does not ship; and ring and atmosphere colours outside 0 to 0xffffff. The Seed field and `sanitize` now share `SEED_LIMIT`, and the Name field, Clone and the server's `cleanName` share `WORLD_NAME_MAX`, so change them together. A new texture in `public/images2k` must be added to `TEXTURES` in `params.ts`, or worlds that use it lose it on opening; an example test reads the folder and fails for one left off. Each fixed case is also a plain example test at the end of the file. A property that fails for a bug not yet fixed goes in `FINDINGS` there, which makes it `it.fails` in the suite, and in `findings` in the claim.

`node $F show` prints what each claim assumes and leaves out. Read that before you repeat a promise to anyone.

## The terrain worker

`Terrain.tla` models `V2TerrainClient` on the page, the worker module, and the messages between them. The bridge runs the real `client.ts` and `worker.ts` along walks that take every step TLC found, one fresh worker module for each worker started, and compares after each step. It replaces only the terrain generation and artifact builders, with a stand-in that yields once and checks for cancellation as the real compiler does at a phase boundary; the worker's own yields go through a channel the walk controls.

`LatestDrawn` was broken until the client asked again for a job the worker dropped. A focused request that arrives while a preview is being made cancels the preview inside the worker. The client used to clear the preview's slot on that cancellation and ask for nothing more, so the preview was never drawn. Now `receive` sends the request again, and a break in the model and one in the code show that the promise depends on it. The client clears `active` before every cancel it sends, so a cancellation that matches `active` is always the worker's own. `node $F chart terrain-latest-drawn` draws one preview's life.

The bounds are set by what the bridge can replay: about 72,000 states. More requests or both a cancel and a crash in one run make the state graph too large for the tool to hand to the bridge.

## Names

The code finds a body's planet by name, so a name must belong to one body. `addWorld`, `addMoon`, `duplicateBody` and `renameBody` give a body the next free name in its line when its own is taken (Earth, then Earth II), shortened so that its numeral fits in the 40 characters a saved system keeps, and a renamed planet takes its moons with it. `names_stay_distinct` checks that every edit keeps names apart.

Systems saved before that fix can hold two bodies of one name, with the moons of that name listed twice. `sanitizeSystem` repairs them when they are opened: an exact copy goes, and a twin left over takes a free name. `reopening_repairs_twins` checks that on generated systems saved the way the old code saved them.

## After a change

```bash
node $F check                       # needs no tools: which claims the change made stale
node $F verify moons-attached-once
node $F verify world-reopens-as-saved
node $F verify terrain-latest-drawn # about two minutes, then a minute or so for each break
FC_SEED=3 FC_RUNS=10000 bun run test src/lib/system-edits.property.test.ts   # another seed, more runs
FC_SEED=3 FC_RUNS=10000 bun run test src/lib/world-save.property.test.ts
```

- A property that fails: the output has the edits, in a person's words, that break it, shrunk by fast-check. Replay them on the code before you blame the code: the generator or the check may be wrong. Don't weaken the property.
- `STALE`: read the diff it names. Update the generator, `claim.json` or the breaks if they no longer describe the code, run `verify`, then `node $F sync moons-attached-once`. Sync only what you confirmed.
- A bridge that fails: the code no longer does what was checked. The output has the step, the state before it, what the code did and what the model says.
- A new edit function, or a new caller that writes `system.bodies` itself, is not covered until the generator makes it: add it to `apply` in the test file and to `map` in `claim.json`.
- A new world control, a new way into the editor, or a new way to save or open a world is not covered until `world-save.property.test.ts` makes it: add it to `edit`, `begin` or `reopen` there.

A break's `find` text must be in the code once. When the code around it changes, write the break again so that it makes the same mistake.

## Limits

`world-reopens-as-saved` runs no browser, database or React component: it repeats the editor's handlers and stands in for Postgres. It compares what is drawn through the terrain key and settings, not pixels, and does not check whether a reopened world is editable, where a slider sits, or worlds inside a saved system.

`terrain-latest-drawn` leaves out worker error replies, `dispose`, phase and telemetry messages, the real terrain generation, and more than one view of each kind.

The run starts from the real catalogue and from generated systems, never from hand-written JSON. A rename is checked as `renameBody`; the panel's `NameInput`, which calls it when the field is left, is not run here (one e2e test drives it). Changing the star is not covered. Sizes, tilts and years are outside the promise.

`.agents/` is gitignored in this repo: committing this skill takes `git add -f .agents/skills/formal-arc-worlds`.
