# Little Worlds implementation plan

## Feature roadmap (captured 2026-07-28)

Ordered by suggested sequence: display options and Pluto first (small, high-value,
and the moons toggle directly serves the performance budgets), then gallery/system
plumbing, then the content collections, then the rendering and theming work.

Cross-cutting constraint: every phase must pass the checked-in budgets in
`performance-budget.json` via the local benchmark and the Performance workflow.
Display toggles are cheap state and must stay out of system bake keys, matching
the invalidation rules already in place.

### 1. Solar Systems — orbit-view display options

All in the orbit view (`src/engine/viewport.ts`, controls in
`src/components/SystemsPanel.tsx`). Persist toggles in localStorage; none of them
may trigger a texture re-bake.

- [x] Colour each orbit path to match its planet's dominant colour (the same
      palette tone the planet itself falls back to before its bake lands).
- [x] Give moons orbit paths — drawn in each moon's own colour, in the
      single-world view, which is the only place moons render.
- [x] Toggle to hide all orbit paths.
- [x] While paths are hidden, hovering a planet in orbit view fades in that
      planet's path alone; it fades away when the pointer leaves.
- [x] Labels toggle: planet names as canvas-texture sprites in orbit view,
      constant screen size, renamed labels redrawn without any rebuild.
- [x] Moons toggle: moons are not built at all when off, skipping their
      meshes and per-frame Kepler work. Effect evidenced by the Playwright
      triangle/line counts; a benchmark scenario that exercises the toggle
      is noted under next steps.

### 2. Solar Systems — Pluto

- [x] Add Pluto to `src/engine/planets.ts` from measured values: a = 39.482 AU,
      e = 0.2488, i = 17.16°, 247.94-year period, 122.5° axial tilt with
      retrograde 6.39-day rotation.
- [x] Verified in both scale models: the drawn perihelion crosses inside
      Neptune's orbit while semi-major ordering is preserved, asserted with the
      same ellipse arithmetic `applyOrbits` draws with.
- [x] No Pluto map exists in the CC BY set, so it renders procedurally: a new
      `pluto` palette (tholin tans to nitrogen-ice plains, blue haze), and a
      canonical-seed rule (`realFor`) so a texture-less body keeps its measured
      identity — Charon, tilt, spectrometer profile — until it is reseeded.
- [x] Charon: over half Pluto's radius, mutually locked, 6.39-day orbit.
- [x] Unit tests: Kepler period reproduced from distance (existing ORBITS loop
      now covers Pluto); odd-orbit assertions; drawn-crossing assertions.
      Spectrometer gained Pluto's measured New Horizons profile.

### 3. Worlds — choose the target system, warn on duplicates

Extends the four add-a-world flows (commit f214b18). Today the Worlds gallery
adds to whatever system the Systems tab is showing.

- [x] In `src/components/WorldsPanel.tsx`, a picker chooses which system a
      gallery world is added to: the current system plus your saved systems.
      Choosing a saved target makes it the active system with the world added.
- [x] Duplicate warning before adding, never a refusal. Identity is the
      sanitized, serialized params (`worldInSystem`) — bodies do not store a
      slug, and params identity is stronger anyway: a renamed copy still
      counts, a reshaped one does not, render-only fields are ignored.
- [x] Read-only behaviour kept: adding to a read-only system still produces an
      editable copy, and the panel names the destination before anything moves.
- [x] Four unit tests for the identity check; a Playwright spec walks picker,
      read-only copy, warn, cancel, and add-anyway on route fixtures (no DB).

### 4. Worlds — ancient worlds collection

Built-in presets alongside the existing eight world types, rendered
procedurally so the Scan tab chemistry can agree with the story each one tells:

- [x] Archean Earth (~3 Gya): global iron-tinted ocean, basalt island arcs,
      orange methane haze, anoxic N₂–CO₂–CH₄ atmosphere, no ice caps.
- [x] Proterozoic Earth (~1 Gya): continents with nothing living on them,
      ~1% oxygen, red beds, blue sky at last.
- [x] Noachian Mars (~4 Gya): northern ocean, ~1 bar CO₂, water clouds, clays
      and valley networks.
- [x] Three new palettes; hand-written ANCIENT_PROFILES reconstructions that
      open with "Reconstructed:" — gated by the same canonical-seed identity
      rule as Pluto, detaching into an ordinary world of their family
      (FAMILY map) on reseed. Loaded whole from an Ancient worlds chip row
      on the Sculpt tab.

### 5. Exoplanets collection

Well-known exoplanets as built-in systems, with the tab's usual honesty about
provenance — these need a labelling nuance the current origins lack:
**measured orbit, imagined surface**.

- [x] TRAPPIST-1 as a complete built-in system: seven planets with measured
      distances, periods, eccentricities, radii and tidally-locked days,
      around its 0.0898 M☉ star.
- [x] Individual famous worlds as their own observed systems: Proxima
      Centauri b, 51 Pegasi b (hot Jupiter), Kepler-452 b. Every observed
      period is unit-tested to be Kepler-consistent with its distance.
- [x] New `observed` origin: "orbits and years measured; the worlds wearing
      them are imagined — nobody has seen these surfaces." Read-only like the
      other built-ins; duplicating notes what it was built from.
- [x] Ember dwarf star kind (0.1 M☉); A_MIN lowered to 0.01 AU so a
      duplicated compact system survives sanitisation with its orbits intact.
- [x] Engine adaptation the plan didn't foresee: `systemStretch` and
      `tempoFor` in scale.ts — a system fitting inside 1 AU is stretched to
      fill the frame and slowed until its fastest orbit is watchable, one
      factor each so internal ratios stay exact and the Solar System is
      provably untouched.
- [x] The phase-4 bundle flag, closed: profile prose now loads as its own
      chunk during the spectrometer sweep; entry fell below the phase-1
      baseline, and the size guard gained a per-lazy-chunk budget so split
      code can never again grow unwatched.

### 6. Pop-culture worlds

Homage systems from film and TV — Project Hail Mary (Erid at 40 Eridani,
Adrian at Tau Ceti) and Avatar (Pandora at Alpha Centauri A) — labelled
invented, like Andromeda.

- [x] Original procedural interpretations only: no copyrighted imagery or
      textures; short fictional names used referentially.
- [x] Scoped to single-star systems; binary rendering stays a possible future
      engine task, not a blocker.
- [x] The Star Wars collection (Outer Rim: Tatooine, Hoth, Mustafar) was
      built, then dropped at Andrew's request on 2026-07-29. Removed whole —
      presets, palettes, profiles, system and specs — rather than left
      unreferenced.
- [x] Avatar's Pandora is a moon of the gas giant Polyphemus. It first shipped
      on its own orbit because moons only render in the single-world view;
      the satellite-orbit work superseded that, so she truly orbits her planet
      while staying a visitable, scannable, sculptable world.
- [x] Each world gets Scan-tab chemistry consistent with its fiction where the
      fiction says (Erid's thick atmosphere, Adrian's Astrophage-warmed orbit,
      Pandora's xenon-heavy unbreathable air). Profiles open with "Fiction:"
      — same honesty rule as the ancient reconstructions — gated by canonical
      seeds, detaching into ordinary worlds of their family on reseed, and
      loaded as their own lazy chunk so the profiles chunk stays in budget.

### 7. Sculpting — animated fluids and two rendering tiers

- [x] Visible motion for liquids and gas: the water shell's normal is
      perturbed over time (one injected program variant, warmed before display),
      so light shimmers across water; lava ripples slower and heavier and
      pulses its glow; sculpted gas giants reach the animated gas shader —
      band drift and storm vortex — through the flat tier. Everything rides
      the same clock as rotation, so paused, hidden and offscreen freeze it:
      verified by pixel-identical paused frames and paused budgets at 0.
- [x] Two deliberate rendering tiers as a persisted display choice
      (Auto/Flat/Detailed on the Sculpt tab): **flat** is the baked
      orbit-view map on a smooth sphere via the bake worker; **detailed** is
      displaced geometry with the shells. Auto sends photos and gas giants
      flat and sculpted rock detailed. A photographed planet forced detailed
      renders the procedural interpretation its own params encode.
      `engine/surface.ts` stays the single source of what a world looks
      like, and the tier never enters params identity (pinned by test).

### 8. Universe — appearance attributes

- [x] Adjustable universe theme: starfield density (a doubled point pool
      drawn by setDrawRange — the default draws exactly the classic 1400
      stars), star brightness, overall exposure through LinearToneMapping
      (neutral is exactly 1.0, the identity — proven by shader math and a
      controlled A/B against the prior commit), and a nebula tint that is
      plain CSS behind the transparent canvas, free to the GPU by
      construction. A Universe section on the Systems tab; a new
      dataset.points diagnostic keeps the density signal truthful.
- [x] Storage decided as recommended: viewer preference (DisplayOptions,
      localStorage, validated and migration-safe). Never part of a world, a
      system, or a shared link; promotion to saved-system state remains open
      if sharing a look ever matters. One naming lesson recorded: the warm
      tint could not be called Ember — the Sculpt tab already answers to
      that name, and the perf benchmark clicks chips by exact name.

### 9. Moons that are worlds

The app already carries 22 moons across seven planets with measured radii,
distances, periods and inclinations — but they are decorative geometry: no
params, so they cannot be visited, scanned or sculpted. The popular ones
deserve to be worlds, on exactly the terms Pluto already is: measured body, no
photographic map in the CC BY set, procedural surface, canonical seed, and a
hand-written measured profile.

Promoted set — the ones with real character: **the Moon**, **Io**, **Europa**,
**Ganymede**, **Titan**, **Enceladus**, **Triton**.

- [x] A moon becomes a world by naming one: `Moon.world = { preset, seed }`.
      The orbital elements it already carries stay the single source of where
      it is; the new field only says which world is standing there. Keeps
      `engine/planets.ts` data-only — no params import, no cycle.
- [x] A `MOONS` collection beside `SOLAR`/`ANCIENT`/`FICTION`, seven new
      palettes, seven `REAL` entries (tidally locked, so the sidereal day is
      the orbital period), and seven measured `REAL_PROFILES`. The existing
      planet profiles already gesture at these worlds — Jupiter's says the
      interest is in the moons, Saturn's names the Enceladus plume — so the
      prose has somewhere to arrive.
- [x] Reachable two ways: click a moon where it already orbits, and a
      "Moons you can visit" row on the Sculpt tab. The canvas click alone
      was a few pixels of moving sprite — not discoverable, not keyboard
      reachable, and not testable without hunting for it.
- [x] Reseed detaches into an ordinary world of its family, same rule as
      Pluto and the reconstructions (FAMILY: ice for the icy ones, lava for
      Io, desert for the Moon).

### 10. Satellite orbits in the orbit view

- [x] `SystemBody.orbits` names a parent, and the satellite's plane hangs off
      that body's node in the scene graph — so it inherits the planet's
      position every frame, orbit line included, with no hand-written
      ordering. Pandora circles Polyphemus; the seven promoted moons circle
      their planets.
- [x] The drawn-distance problem, measured rather than guessed: satellites map
      into a band starting at 1.3× the parent's drawn radius, whose outer edge
      is the room actually available — half the distance to the nearest other
      orbit, less the planet's own radius. Generous to scale (Jupiter has 5.4
      units); nothing at all to same size, where planets are drawn 0.24 wide
      with 0.29 between orbits and already overlap at conjunction, so the band
      collapses to its floor. Unit-tested at both extremes.
- [x] Satellites are moons, so the moons toggle drops them entirely — the
      performance lever now does more work, and an e2e spec proves the
      geometry leaves the scene.
- [x] Framing bug this surfaced: scale mode parked the camera at the outermost
      orbit, which fails when a system's only planet is close in — Alpha
      Centauri A framed itself inside its own star. The star is now held to a
      share of the frame, which costs the Solar System nothing.
- [x] Satellites carry no baked map and a coarser path: a few pixels wide at
      system scale, they are indistinguishable from the palette tone they
      already wear, and they get the real surface in the single-world view.
      Build-bodies and first-render both came out faster than before the
      satellites existed.

### 11. Building your own moons

- [x] Any body in a system you own can be given a moon, or told to orbit
      another body instead of the star. A moon's distance is measured from
      its planet and quoted in that planet's radii; its year follows from the
      planet's size, since mass goes as the cube of radius at a given density
      — which reproduces the Moon within half a percent and Jupiter's moons
      within three.
- [x] Guards: moons of moons are refused at both ends, removing a planet
      returns its moons to the star with a distance that means something
      there, and a distance measured from a planet is re-derived rather than
      carried over when a world changes what it orbits.

### 12. Getting around, and holding still (delivered 2026-07-31)

- [x] The back button's offer to put a world into a system is one it keeps.
      Adding goes through the same `addWorld` every other route uses, so a
      read-only system is copied rather than edited, and the Systems tab comes
      along so the new world is in the list as well as in the sky. A system
      with no room left offers a look instead of a place it cannot give.
- [x] The planet in a moon's sky can be clicked to travel to it — the same
      journey the back button makes, and deliberately the same code, so the
      two can never disagree. Hit-tested as the sphere it is rather than
      against its geometry, which is both the cheap answer and the exact one.
      Its rings are left out: clicking Saturn should mean clicking Saturn.
- [x] "Hold on hover" in the time bar stops the clock while the pointer rests
      on a planet or a moon, and starts it again when the pointer moves off.
      It is the same stop the Pause button makes, so everything riding on the
      clock freezes together — rotation, orbits, water, cloud, lava — and the
      render loop goes idle exactly as it does when paused. Remembered between
      visits, unlike the speeds, because it is a habit rather than a speed.
      Named "Hold", not "Pause", because no button's accessible name may
      contain another's.
- [x] Fixed along the way: three's shader-readiness poll reads material state
      that a rebuild can free underneath it — travelling to a moon while the
      orbit view is still warming up is enough — and when it throws in its own
      timer the promise never settles and the frame loop waits on it forever.
      Reproduced on `main` roughly one run in six. A deadline on the wait turns
      a viewport frozen until reload into one late frame.

### 13. The Moon, properly (delivered 2026-08-01)

- [x] A moon is never drawn smaller than it is. The sub-linear size curve
      survives only as a floor, for Phobos and Deimos, which are subpixels at
      their true size; above it the number is the measurement. Our Moon goes
      from 0.09 of Earth to its real 0.273, and Charon from a pebble to the
      half of Pluto that it is.
- [x] The single-world camera frames the whole of a moon's orbit, derived from
      the field of view instead of the old flat 1.32× — which had no
      relationship to it and left two thirds of every orbit off screen. The
      Earth is smaller for it, and the Moon is now something you watch go
      round rather than something you catch in the corner twice a lap.
- [x] In the orbit view a moon's year is tied to its planet's, not to the wall
      clock. Each planet's moons share one factor, slowed together until the
      fastest is watchable, so their ratios are exact. Our Moon now laps Earth
      about eleven times a year against a true thirteen; it used to manage one
      lap every four years, which read as not going round at all.
- [x] Tidal lock in the orbit view. Every measured satellite is locked and the
      table says so — its sidereal day is its orbital period — so its drawn
      spin is read off its drawn orbit rather than run on a second clock that
      happened to agree before the two were compressed differently.
- [x] The lock is visible, which it never was on a plain sphere: the Moon wears
      the measured albedo difference between highlands and maria, turned toward
      us and held there. Iapetus's dark half moves to the leading hemisphere,
      where it belongs.
- [x] Moons cast shadows. A moon between the sun and its world drops a real
      shadow on it — a solar eclipse — and the moon's orbital node precesses,
      which is why eclipses come in seasons rather than once an orbit. The
      world does not cast back: a lunar eclipse would mean drawing tens of
      thousands of triangles a second time every frame. Gas giants do not
      receive, their bands being a hand-written shader that samples no shadow
      map; that is a shader to be written, not a decision.
- [x] Fixed along the way: every regeneration after the first — a time scale, a
      toggle, a slider — slammed the single-world camera back to 3.15 whenever
      the world had moons, so a moon system framed itself once and lost it at
      the next keystroke.
### 14. Planet terrain generation v2 prototype (delivered 2026-08-01)

Implements the hybrid direction in
`docs/planet-terrain-generation-research/research.md`: Arc Worlds remains the
runtime foundation, v1 remains immutable, and richer geography compiles into
the existing flat and detailed rendering tiers rather than replacing them.

- [x] Version world geography explicitly. Missing or malformed
      `generatorVersion` is v1; saved/API/system identity and cache keys carry
      the version; newly rolled/reseeded worlds opt into v2. Canonical built-in
      worlds remain v1.
- [x] Pin complete v1 output with SHA-256 fixtures for the full 256x128 flat
      RGBA map and the standard detailed position, color, and normal buffers.
      `engine/surface.ts` remains unchanged.
- [x] Add one cached 642-cell geodesic graph with typed CSR adjacency and
      deterministic phases for continent-scale elevation, ridge-distance
      mountains, priority-flood drainage, accumulated flow, prevailing-wind
      moisture, temperature, and biomes.
- [x] Resample that single canonical model into both cloud-composited flat RGBA
      and Three-compatible detailed position/color/normal buffers. Coastlines,
      drainage, and biomes are never regenerated at render resolution.
- [x] Put v2 behind its own lazy module worker. Focused work preempts previews;
      compilation yields between bounded phases; latest-wins slots reject
      obsolete uploads; canonical arrays remain worker-owned; only final
      artifacts transfer.
- [x] Preserve the previous complete artifact during recompilation, use a
      palette placeholder only on first generation, keep Orbit on shared smooth
      geometry, and upload detailed normals without a main-thread
      `computeVertexNormals()` call or a new shader topology.
- [x] Suspend/cancel v2 work while paused, hidden, or offscreen, resume only missing
      artifacts, and explicitly dispose the worker, transferred textures, and
      Three.js resources.
- [x] Cover topology, seams, poles, hydrology invariants, determinism,
      flat/detail identity, cloud artifact identity, async cancellation,
      stale-result suppression, suspension/resume, disposal, and full v1
      compatibility.
- [x] Before increasing canonical resolution or adding a custom normal shader,
      add a dedicated 24-body v2 throughput/cancellation/memory browser scenario
      and keep it within the research prototype's 3 s / 64 MB gates. The first
      implementation deliberately stays on `MeshStandardMaterial` and the
      modest graph until measured visual value justifies more cost.

### 15. V2 Meadow visual direction (delivered 2026-08-01)

Use Dan Greenheck's `threejs-procedural-planets` demo as a narrowly scoped
surface reference for Terrain, elevation Layers, and Bump Mapping. Do not adapt
its clouds, lighting, atmosphere, per-fragment multi-octave shader,
unconditional animation loop, particle system, or full-frame bloom pass.

- [x] Preserve the canonical graph as the source of continents, drainage, and
      climate while adding deterministic worker-side fractal surface detail at
      artifact resolution. Flat and detailed artifacts must sample the same
      detail function and canonical identity.
- [x] Replace discrete Meadow biome patches with continuous height, moisture,
      temperature, and ridge blends: deep ocean, turquoise shallows, narrow
      warm beaches, saturated meadow/forest, dark rock, and restrained snow.
- [x] Retune v2 Meadow material roughness, water opacity/specular response,
      cloud altitude/opacity, atmospheric intensity, and directional contrast
      without interaction-time shader topology changes or main-thread
      procedural loops.
- [x] Add deterministic detail/color tests, inspect a canonical browser
      screenshot,
      and full bundle/browser/performance evidence before delivery.

### 16. Orbital climate and universal v2 seeds (delivered 2026-08-01)

Make a world's place in a stellar system a physical input to its generated
surface rather than an animation-only property. Keep the result honest: this
is a deterministic first-order energy-balance estimate, not a weather or
general-circulation simulation and never an assertion that life exists.

- [x] Add stellar luminosity, orbit-averaged flux, Bond-albedo equilibrium
      temperature, atmosphere-profile greenhouse warming, eccentric
      perihelion/aphelion bounds, conservative habitable-zone edges, and
      bounded satellite tidal heating.
- [x] Derive liquid-water state, persistent polar-frost latitude/coverage,
      evaporation/moisture, and Earth-like vegetation potential from that
      shared climate. Feed it through v2 worker identity, biome generation,
      flat/detail color, water/cloud shells, system cards, and spectrometer.
- [x] Make editable measured-system copies procedural so moving Earth can
      actually freeze or dry its appearance instead of retaining a static
      photograph. Keep the measured original photographic and label every
      computed climate as modeled.
- [x] Route standalone, preset, ancient, moon, Solar System, fiction,
      observed-system, surprise-world, and rolled-system seeds through v2.
      Continue reading explicitly old/unversioned saved payloads as v1 until
      the user reseeds or reshapes them.
- [x] Cover Earth at 1 AU, Earth at Jupiter's sixth-planet orbit, satellite
      stellar distance, luminosity fallback, climate-driven worker output,
      and the full browser edit/visit/scan journey.
- [x] Complete bundle, full browser, idle-render, and real-GPU performance
      verification before delivery.

### 17. V2 24-body generation stress gate (delivered 2026-08-01)

Before increasing the canonical graph resolution or adding custom terrain
shader work, exercise the actual separately loaded v2 worker at a deliberately
larger-than-current system size. The benchmark is engineering evidence, not a
visitor-facing route, and must remain outside the application entry bundle.

- [x] Add a deterministic 24-body mix that requests production-sized flat and
      detailed artifacts through the real v2 worker and records end-to-end
      throughput, per-phase/worker generation time, transferred bytes, and
      bounded canonical-cache behavior. All previews must settle within the
      research gate of 3,000 ms and incremental cache memory within 64 MB.
- [x] Include latest-wins replacement and focused-over-preview preemption so
      obsolete jobs are observed as cancelled and never counted as delivered
      GPU-ready artifacts. No compile phase may exceed 50 ms and a superseded
      job must stop spending worker time within 100 ms of replacement.
- [x] Record browser heap memory where the engine exposes it, clearly marking
      the metric unavailable elsewhere rather than inventing a value. Verify
      teardown/worker disposal and keep the scenario deterministic enough for
      before/after comparison on the same machine.
- [x] Add a repeatable Bun command, focused automated contract coverage, and
      measured results in `PERFORMANCE_RESULTS.md`; then rerun the normal type,
      lint, unit, e2e, bundle, and browser performance gates.

### 18. One world, one surface; living-world diversity (delivered 2026-08-01)

- [x] Retire Auto / Flat / Detailed as user-facing choices. A rocky world now
      always receives displaced terrain, fluid, cloud, and atmosphere detail;
      a gas giant keeps its physically appropriate animated weather shader
      without presenting that renderer as a lower-quality tier.
- [x] Keep orbit geometry inexpensive enough for 24-body systems while deriving
      its coastlines, terrain colours, biomes, ice, and composited clouds from
      the same canonical v2 model and seed-stable fields used in the focused
      planet or moon view.
- [x] Replace Meadow's single hard-coded green/blue ramp with eight controlled,
      deterministic ecosystem families. Give Pandora six separate alien
      biosphere families, so a shared terrain profile no longer implies a
      shared visual identity.
- [x] Apply each ecosystem's ocean identity to both the terrain projection and
      detailed water shell. Continue applying orbital-climate vegetation,
      liquid-water, temperature, and polar-ice constraints over that identity.
- [x] Preserve narrow invalidation: cloud-only edits rebake only the cloud map,
      not canonical geography or detailed geometry. The cloud worker and v2
      orbit artifact now sample the same seamless weather function.
- [x] Complete lint, browser, bundle-size, and real-GPU performance checks; add
      the final measurements to `progress.txt` before marking this phase done.

### 19. Natural terrestrial cloud systems (delivered 2026-08-01)

- [x] Replace the four-wave v2 mask that produced continent-sized white blobs
      with a seed-stable, domain-warped 3D weather field combining synoptic,
      billow, wisp, and weak circulation scales.
- [x] Treat mask output as optical depth: retain translucent cloud margins,
      sharply limit fully opaque plateaus, and keep climate-scaled coverage as
      the threshold control rather than changing a seed's weather geography.
- [x] Compile each seeded field once per worker bake. Sample the same field for
      the 512×256 focused shell and a 64×32 filtered orbit weather raster, so
      the systems agree while 24-body preview generation stays inside the 10%
      performance regression rule.
- [x] Replace the unlit cloud shell with a Lambert-lit transparent shell, so
      atmospheric clouds receive the same star and ambient illumination as the
      planet instead of glowing white across the night side.
- [x] Share the v2 opacity policy across orbit compositing and the detailed
      shell; add deterministic pixel parity, Pandora morphology, and focused
      visual regression coverage.
- [x] Complete type, lint, unit, production build, bundle, browser, v2-worker,
      and real-GPU performance verification before delivery.

### 20. Worlds workspace and immutable reference worlds (delivered 2026-08-01)

- [x] Remove Sculpt and Scan as top-level destinations. Keep only Worlds and
      Systems, with Worlds opening by default and organizing the complete
      workflow as Build, Analyze, and Saved.
- [x] Preserve every former sculpting control, the full spectrometer, saved
      gallery, share/save flow, moon navigation, and system-add flow inside the
      consolidated Worlds workspace. Reset panel scroll when destinations
      change so the first relevant decision is never hidden.
- [x] Treat measured planets, ancient reconstructions, fiction worlds, and
      canonical moons shipped with Little Worlds as immutable references, even
      inside an editable copy of their system. Disable name, seed, shape,
      appearance, and save controls while retaining exploration and analysis.
- [x] Add an explicit Clone-to-Build action. A clone keeps the source family
      and physical controls, receives a new v2 procedural seed, drops canonical
      photo/cloud maps, clears reference selection, and lands in Worlds → Build
      as an editable standalone world.
- [x] Keep editable worlds addable to the active system at any point; block a
      reference original from being added until it is cloned. A read-only
      system still becomes an editable copy before receiving the new world.
- [x] Draw the star-specific conservative liquid-water habitable zone directly
      on each stellar-distance slider. Continue recalculating flux,
      equilibrium/surface temperature, seasonal bounds, liquid water, polar
      ice, vegetation potential, and generated artifacts as the world moves.
- [x] Add unit coverage for canonical-reference identity and Playwright coverage
      for the two-tab workspace, immutable clone journey, visible habitable-zone
      band, climate response at Jupiter distance, and moon clone/reseed flow.
- [x] Complete type, lint, unit, production build, bundle, full browser,
      targeted visual, worker-stress, and real-GPU performance verification
      before delivery.

### 21. External surface-reference boundary (delivered 2026-08-01)

- [x] Limit the `threejs-procedural-planets` reference to three named surface
      concepts: Terrain, smooth elevation Layers, and Bump Mapping.
- [x] Keep those concepts in the existing v2 worker pipeline: canonical
      geography plus local relief, climate/ecosystem-aware blended colour
      layers, and a transferred precomputed normal map on `MeshStandardMaterial`.
- [x] Explicitly exclude the demo's clouds, lighting, atmosphere, bloom,
      complete shader material, and continuous render loop from Arc Worlds.
- [x] Retain Arc Worlds' independently authored, seed-stable, climate-driven
      weather field and its own star lighting and atmosphere implementations.
- [x] Update research, implementation, and source documentation so later work
      cannot mistake visual reference scope for an upstream runtime dependency.

### 22. Fine procedural surface authoring and world navigation (delivered 2026-08-01)

The Worlds builder now exposes the useful authoring depth of the external
procedural-planet reference without importing its presentation choices. A
world's scientific v2 geography remains the source of truth; the controls are
part of that world's serialized identity and are evaluated by the existing
terrain/artifact workers.

- [x] Add Terrain controls for fractal, ridged, and plate-like relief, with
      amplitude, sharpness, offset, period, persistence, lacunarity, and octave
      controls. Values are sanitized and bounded before they reach a worker.
- [x] Add five elevation Layers with transition, blend, colour, and RGB
      controls. Layers tint the biome/climate result after the scientific pass;
      they do not replace water, temperature, moisture, or polar-ice modelling.
- [x] Add Bump Mapping strength and offset controls. Bump data is baked into the
      detailed normal map and the material normal scale, while the canonical
      coastlines and climate fields stay stable.
- [x] Keep clouds, lighting, and atmosphere native to Arc Worlds. No external
      cloud shader, bloom, atmosphere, material, or unconditional render loop
      was added.
- [x] Remove the global Surprise me action and let the Worlds panel occupy the
      full desktop sidebar height. Add an explicit Worlds home action so a
      planet opened from a gallery or system can return to the collection.
- [x] Preserve parent-relative satellite motion when a system body is opened in
      Worlds. System children are mapped to the same Kepler moon integrator used
      by single-world views, with browser coverage for both presentations.
- [x] Keep the dense Worlds builder panel in a lazy chunk so the initial entry
      stays below the gzip budget without hiding any authoring controls once
      Worlds → Build is opened.
- [x] Verify fine controls, navigation, and satellite motion in Playwright;
      keep the established renderer and worker performance budgets green.

### 14. The sky from where you are standing (delivered 2026-08-01)

- [x] A display option, `Sky`, draws the real sky in the single-world view:
      the star this world orbits and the other planets of its system, in the
      directions and at the angular sizes they truly have from here. Nothing
      about it is compressed, which makes it the only part of the app at true
      scale, and that is the point of it — the orbit view pulls Neptune in to
      eight times Mercury's distance rather than seventy-seven, so nothing in
      it can show what the system's size actually means.
- [x] The star is drawn at its measured angular size: 1.14° to 1.73° across
      from Mercury as its eccentric orbit swings, 0.53° from Earth, a spark of
      0.011° from Pluto. A disc at the true size with a bloom around it, the
      bloom scaled from the disc so a small sun glows small.
- [x] The planets are points of light, because that is what they are — Jupiter
      from Earth is forty arcseconds, a fiftieth of the Moon. They carry their
      own colour and a brightness read like a magnitude: reflected sunlight,
      falling off with distance twice and dimmed by the phase turned away.
- [x] Names come from the existing Labels option. Without them the sky is
      honest and illegible — a true-size planet is a point, and a point among
      fourteen hundred invented stars is not a planet anybody can find.
- [x] The whole sky is turned by the single rotation that lands its star on the
      light, so every angle within it is the true one measured from a sun that
      is still wherever the light sliders put it. What that leaves free is the
      roll about the sun's own axis, and nothing observable depends on it.
- [x] A moon observes from its planet — ours is a fifth of a percent of the way
      to the Sun, which moves nothing by a pixel — and never lists that planet,
      which the view already draws beside it at 28° across.
- [x] A sculpted world is nowhere in particular and gets no sky, only the
      invented starfield it always had.

### Removed scope

- The dedicated Venus field trip was removed on 2026-07-29 after product
  review. Little Worlds retains the existing sculptor, world, and system
  experiences without a `/venus` detail route or planet-page content pack.

## Performance plan (delivered 2026-07-28)

### Goal

Keep Arc Worlds responsive while opening and manipulating procedural multi-world
systems, particularly in Safari on high-density displays.

### Success criteria

- Opening an eight-world custom system produces no procedural-bake task over 50 ms
  on the browser main thread.
- First interaction with a newly visible scene remains below 200 ms INP.
- Passive animation targets 30 fps; direct manipulation remains full-rate.
- Paused, hidden, and offscreen viewports stop scheduling render work.
- Saved share links use immutable edge/browser caching and execute near the
  database region.
- Every pull request enforces bundle and browser budgets and compares
  performance-sensitive metrics with its base revision on the same runner.
- Future feature work has a documented performance checklist and repository
  guidance that treats performance as an acceptance criterion.

### Delivered

- [x] Move orbit-map and cloud-map noise loops into module workers.
- [x] Transfer RGBA buffers and upload them as mapped `DataTexture`s.
- [x] Ignore stale worker results and cancel superseded system/cloud jobs.
- [x] Keep mapped shader variants stable with palette/transparent placeholders.
- [x] Warm new shader/material topology with `compileAsync` before presentation.
- [x] Cache moon geometry and materials for reuse across visits.
- [x] Recompute procedural sphere vertices only for surface-affecting params.
- [x] Exclude names, lighting, animation, and other cheap state from system bake keys.
- [x] Cap DPR at 1.5, disable MSAA above 1.5 DPR, and lower DPR after sustained slow frames.
- [x] Render passive rotation at 30 fps and use render-on-demand while paused.
- [x] Suspend rendering while the document is hidden or viewport is offscreen.
- [x] Remove live-canvas backdrop blur and throttle diagnostic DOM writes.
- [x] Cache immutable saved worlds/systems for one year.
- [x] Pin Vercel functions to `iad1`, adjacent to the configured `us-east-1` database.
- [x] Add checked-in browser, idle-rendering, and bundle-size budgets.
- [x] Add a repeatable local Chromium benchmark with one-run smoke and three-run
  median modes.
- [x] Add automated budget and relative-regression checks.
- [x] Add a dedicated GitHub Performance workflow with downloadable evidence.
- [x] Add a performance-aware pull request checklist.
- [x] Add project-specific performance policy and commands to `AGENTS.md`.

### Verification

- [x] TypeScript project references compile.
- [x] Oxlint passes.
- [x] Unit suite covers deterministic world/cloud pixel baking.
- [x] Production build emits procedural baking as a separate worker asset.
- [x] Playwright covers first render, measured systems, and custom multi-world systems.
- [x] Production deployment is ready in `iad1` and the live alias passes a WebGL/worker smoke test.
- [x] Controlled Chromium A/B benchmark recorded against pre-optimization `main`.
- [x] New bundle-budget script passes against a clean production build.
- [x] New local performance smoke and three-run median pass browser and idle-work budgets.
- [x] Typecheck, lint, unit, build, and end-to-end suites pass with the guardrails.
- [x] Re-profile production on the original Safari hardware. Done 2026-07-29
      with `bun run perf:engines`, which measures frame gaps rather than long
      tasks because WebKit has never implemented the Long Tasks API. On the
      target M4 Pro the largest stall is 31 ms in WebKit and 38 ms in
      Chromium's Metal backend, with no frame over 50 ms in either — the
      passive cadence itself. The 353 ms stall the budgets track belongs to
      SwiftShader, the software rasteriser headless Chromium falls back to,
      and is not something a visitor meets. Full write-up in
      PERFORMANCE_RESULTS.md.

### Orbit transition shader warmup follow-up (delivered 2026-07-29)

- [x] Correct the benchmark interpretation: long-task observation begins at
      Orbit view `pointerdown`, so this is a view-transition metric rather than
      page-startup work.
- [x] Add phase attribution for system regeneration, body construction, label
      rasterization, shader kickoff/readiness, first render, maximum render
      duration, and shader-program count.
- [x] Restrict `compileAsync` to the visible system subtree. Three.js compiles
      hidden descendants when handed the whole scene; the scoped warmup reduced
      transition-added programs from 12 to 4 in the controlled Chromium run.
- [x] Defer planet label canvases, textures, sprites, and their shared program
      until the Labels toggle is enabled; preserve rename, scale-mode, disposal,
      and toggle behavior.
- [x] Enforce ≤4 transition-added shader programs and ≤50 ms synchronous shader
      kickoff in `performance-budget.json`.
- [x] Repeat the phase-attributed benchmark on the original hardware, done
      2026-07-29 with `bun run perf:engines`. WebKit on Apple's GPU and
      Chromium on Metal agree within 7 ms and neither stalls at all; the
      driver hypothesis was wrong, and the long task belongs to headless
      Chromium's software rasteriser. See PERFORMANCE_RESULTS.md.
- [ ] Optional: the same run in Safari itself rather than its engine. Needs
      `safaridriver --enable`, which wants an administrator and cannot run
      headless. It would confirm rather than discover.

### 23. Make authored elevation layers visibly effective (delivered 2026-08-02)

- [x] Treat each layer as a real elevation-ramp colour, with transition points
      and `Blend factor (n→n+1)` controlling the hand-off width.
- [x] Keep the ramp ordered when a user drags transition points past one
      another, both in persisted input sanitization and worker snapshots.
- [x] Apply the same layer ramp to flat/orbit artifacts and detailed vertex
      colours; keep the scientific biome, water, ice, moisture, and climate
      pass underneath instead of replacing it.
- [x] Feed the authored base layer into the detailed water shell and include
      terrain-layer values in the focused gas/flat invalidation key so edits do
      not leave a stale projection visible.
- [x] Add regression coverage proving transition, blend, and colour changes
      alter both flat and detailed artifacts, plus coverage for ordered layers.
- [x] Run the full typecheck, lint, unit, browser, build, bundle, terrain-worker,
      and performance gates before delivery.

### 24. One world, one appearance — and a settings home (delivered 2026-08-09)

- [x] Give the tab pills the navigation they imply: Worlds returns to the Worlds
      workspace, replacing the `‹ Worlds home` link inside the panel, and Systems
      takes the viewport to the system rather than leaving a single world on
      screen behind the orbit controls.
- [x] Run the sidebar the full height of the window by making the shell a row
      and giving the header to the stage beside it.
- [x] Move the viewer preferences — display switches, starfield, exposure,
      nebula — out of the Systems panel into a settings modal reachable from the
      header on any tab. `Hold on hover` stays in the time bar; a second control
      of the same name would make every name-based lookup ambiguous.
- [x] Fix gas giants rendering near-black in the single-world view: `GAS_FRAG`
      sampled an sRGB-tagged map, which the sampler decodes to linear, then wrote
      that linear value straight to the framebuffer with no tone mapping and no
      encode. The same texture on a standard material in the orbit view round
      tripped correctly, which is why one giant looked like two planets.
- [x] Encode `solidTexture`'s bytes, which were linear components in an
      sRGB-tagged texture, so every first-frame placeholder is the colour asked
      for.
- [x] Give orbiting worlds the single view's surface treatment: clouds returned
      as their own layer and hung on a shell instead of being composited flat
      into the albedo, and the relief normal map derived by the same shared pass
      the detailed artifact uses, so the bumps are the same bumps.
- [x] Stop disposing scene-graph materials while a shader warmup may still be
      polling them. `compileAsync` keeps its material set and polls each
      program on a timer; a rebuild freeing one made three throw inside that
      timer, where nothing catches it, so the promise never settled and the
      view sat on the compile deadline. Rebuilding the bodies did exactly that.
- [x] Run the full typecheck, lint, unit, browser, build, bundle,
      terrain-worker, and performance gates before delivery.

### 25. Worlds home is every world in the app (delivered 2026-08-22)

- [x] Turn the third Worlds segment from `Saved` — a private shelf of whatever
      this browser had saved — into `Browse`, the catalog the Worlds pill has
      been landing on since §24. The measured planets, the moons, the deep-time
      reconstructions, the observed exoplanets, the invented worlds and the
      homages were all reachable only by touring the Systems tab one system at
      a time; three of them (Erid, Adrian, Pandora) had no way in from Worlds
      at all.
- [x] Assemble the catalog in `lib/catalog` from the same tables the canvas
      builds from — `BUILT_IN_SYSTEMS`, `ANCIENT`, `PRESETS` — so a world added
      to a system appears in Worlds home without anyone listing it twice. A
      body's category comes from its system's own `origin`, with fiction
      checked first so a homage in an `imagined` system is not filed as merely
      invented.
- [x] Categories: Your worlds, The Solar System, Moons, Ancient worlds,
      Observed exoplanets, Imagined worlds, From fiction, Start a new world.
      Each carries one line on what it is, so the honesty the scans keep is
      visible in the list as well.
- [x] Give four dozen cards a way through: a search that reads the name, the
      subtitle and the system, and a category chip row that always names every
      category, including the ones the current search has emptied.
- [x] Open anything through one entry point, and lock it by the identity rule
      the rest of the app already uses — a canonical seed or a photographic map
      means a reference world. Opening Earth from Worlds home and visiting it
      from Systems now land in the same place with the same lock. A world type
      is not a world yet, so it rolls a fresh seed instead.
- [x] Stop a failed gallery hiding the catalog. The saved section carries its
      own status; the several dozen worlds that ship with the app render either
      way.
- [x] Lazy-load the panel the way §22 lazy-loaded the builder. The app opens on
      Build, so the catalog leaves the entry chunk: 252,797 B gzip, 940 B below
      the pre-change baseline, with the panel a 2,827 B lazy chunk.
- [x] Run the full typecheck, lint, unit, browser, build, bundle, and
      performance gates before delivery.

### 25. The performance gate stops measuring the rasteriser (delivered 2026-08-22)

- [x] Attribute PR #19's reproducible `taskDurationMs` regression (+23.6% and
      +23.3%, absolute budgets passing) rather than waiving it: script time
      moved 204 → 211 ms and layout and style duration were zero, so the extra
      main-thread time is neither JavaScript, layout, nor style.
- [x] Reproduce it locally for the first time, having established that headless
      Chromium here runs the same SwiftShader path CI does, and isolate the cost
      with a five-way A/B: one extra blended sphere per cloudy world, ten of
      sixteen local points, unchanged by a cheaper shell material.
- [x] Measure and reject hiding idle cloud shells: first render 28.1 → 20.0 ms,
      `taskDurationMs` unmoved, because the shells are legitimately visible for
      nearly all of the six-second window.
- [x] Move `taskDurationMs` out of the relative regression list and put
      `scriptDurationMs` in its place with a 60 ms noise floor, keeping both
      absolute ceilings untouched as the guard.
- [x] Cover the checker itself with fixtures for all four cases, and re-run
      lint, build, bundle, and browser gates.

### 26. Arc Worlds redesign (local build, 2026-12-11)

- [x] Restore world-specific terrain colors and finish focused edits while paused.
- [x] Build a responsive Home, catalog, draft recovery and device-local saves.
- [x] Paint six brush types on rocky worlds and look around from a surface site.
- [x] Connect the Earth and Mars timelines, spectrum, orbit editor and expeditions.
- [x] Verify the build, compare Orbit performance and archive the
      [implementation plan](docs/archive/arc-redesign-IMPLEMENTATION_PLAN.md)
      and [progress](docs/archive/arc-redesign-progress.txt).

Additional histories, walking, calibrated spectra and incremental terrain
updates remain future work.

### 27. Illustrated world atlas (local redesign, 2026-12-11)

- [x] Replace the prior visual system, logo, typefaces and navigation with
      an original astronomical field guide layout.
- [x] Frame the live, editable planet against a panoramic twilight sky. Move
      the eight starting presets into New world and link the illustrated atlas
      to Earth, Mars, Europa, Titan and TRAPPIST-1.
- [x] Apply the new controls, typography and headings to the existing tools.
- [x] Check phone and desktop layouts, the new dialog and destination flow,
      and compare bundle and Orbit costs against phase 26.

### 28. Observe and Sculpt (local redesign, 2026-12-11)

- [x] Open existing worlds in Observe with camera presets, a collapsible guide,
      moon and parent links, and separate routes to Scan, Land, Time and Orbit.
- [x] Keep editing tools in Sculpt. Confirm a procedural copy of a reference
      world, preserve the latest studio draft during visits and group fine controls.
- [x] Add keyboard and tap controls for turning and zooming, native dialog focus,
      Escape navigation, and lighting presets at a fixed landing site.
- [x] Render sunlight, atmospheric scattering, Earth reflections, Europa ice,
      Titan haze and landing skies through the existing Three.js materials.
- [x] Exercise mobile and desktop layouts, reduced motion, returning to a draft,
      canceling a copy and branching from a reference world's timeline.

### 29. Historical reference views (local update, 2026-12-11)

- [x] Reconstruct 35 Earth maps at explicit ages from the Cao et al. model
      with a reproducible offline build and attribution.
- [x] Share the correct reference across the atlas, timeline, landing and
      spectrometer views. Keep procedural branches separate.
- [x] Distinguish reconstructed continental fragments, illustrative Archean
      Earth and the modern Mars basemap. Explain uncertainty and cite sources.
- [x] Replace unsupported interpolation and precise gas and mineral percentages
      with dated snapshots and qualitative evidence for ancient profiles.
- [x] Check the map index, reference identities, date controls, copy behavior
      and on-demand asset loading on phone and desktop.

### 30. Vercel preview (2026-12-12)

- [x] Deploy the current worktree to the existing `little-worlds` project
      and confirm Vercel reports the preview as ready. Production is unchanged.

### 31. Production deployment (2026-12-12)

- [x] Deploy the current worktree to the `little-worlds` production project and
      confirm the live alias serves it. The deploy was built from the local
      worktree; that source then reached `main` through PR #28.

### 32. Scanning removed, surface view rebuilt (2026-12-13)

This supersedes every earlier mention of Scan, Analyze and the spectrometer.

- [x] Remove the Scan and Analyze destinations, the spectrometer datasets, the
      chart and the scan effect. Two expeditions now ask for a landing instead.
- [x] Replace the close-up of the globe with a landing site in metres, built in
      a worker and loaded on the first landing (`src/engine/ground/`).
- [x] Compute each sky and the light on the ground from that world's air, with
      black skies where there is none.
- [x] Give each world its own landforms, rocks, water and plants, and place
      parent planets and moons at their true angular size.
- [x] Replace sun direction with local time and shrink the landing controls.
- [x] Return to the globe with a message if the site cannot be built.
- [x] Cover sites, skies and terrain with unit tests, and idling, the round trip
      and the failure path with browser tests.

Walking, weather and clouds that move are not part of this.

### 33. Phones, tablets and desktop (2026-12-13)

- [x] Draw shadows where the GPU cannot compare depths. On the iOS simulators
      everything near the visitor was black. The app now tests for it once.
- [x] Keep every landing control on screen upright and sideways, and give phones
      held sideways two columns on every other screen (`src/sideways.css`).
- [x] Follow the finger when dragging, glide after a flick, and zoom by pinch,
      wheel or the plus and minus keys.
- [x] Slow a glide by time, not by frames, so it lasts as long on every device.
- [x] Redraw after the browser takes the graphics context away and returns it.
- [x] Skip scenery that is out of view and thin out distant plants.
- [x] Draw more pixels per point on small screens, within a fixed pixel budget.
- [x] Fit long world names to the Observe column without breaking a word.
- [x] Cover layouts, gliding and recovery with browser tests
      (`e2e/devices.spec.ts`).

### 34. Property checks on system edits (2026-12-20)

- [x] Check with fast-check that every system edit changes only the body it
      names and leaves each moon with one planet that is really there
      (`src/lib/system-edits.property.test.ts`, claim `moons-attached-once` in
      the local `formal-arc-worlds` skill).
- [x] Fix the finding: `addWorld` kept a name already in the system, after
      which every re-sort doubled that name's moons and a save past 24 bodies
      dropped a world. `addWorld` and `addMoon` now take the next free name in
      the line (Earth, then Earth II), as `duplicateBody` already did, sized to
      fit the 40 characters a saved system keeps.
- [x] Repair systems saved before the fix that already hold two bodies of one
      name: `sanitizeSystem` drops exact copies and gives a remaining twin the
      next free name, and `sortByDistance` lists each moon once.
- [x] Stop a rename in the Systems panel from making a twin: `renameBody`
      takes a free name and carries a planet's moons to it, and the name field
      commits when it is left or Enter is pressed.

### 35. Terrain worker liveness check (2026-12-20)

- [x] Check with TLA+ that every view asking the v2 terrain worker for a world
      ends up drawn with its latest request, and never with one it replaced
      (claim `terrain-latest-drawn` in the local `formal-arc-worlds` skill). A
      bridge runs the real `V2TerrainClient` and worker module on every step
      of the model.
- [x] Fix the finding: a focused request that arrives while a preview is being
      made cancels the preview inside the worker, and the client never asked
      for it again. `V2TerrainClient.receive` now sends the request again when
      a cancellation it did not ask for arrives while the page is awake. The
      viewport did not reach this before the fix.

### 36. Saved world round-trip check (2026-12-20)

- [x] Check with fast-check that a world reopens as it was saved, as the
      draft, a share link, the gallery or the copy on this device, and that
      opening any saved payload gives a world the renderer can draw (claim
      `world-reopens-as-saved` in the local `formal-arc-worlds` skill). The
      properties are in `src/lib/world-save.property.test.ts` and run the real
      client calls and `api/worlds` handlers, with the database stood in for.
- [x] Fix the findings:
  - [x] The Seed field took seeds of a million or more, which reopened as
        other terrain. It now stops at 999,999 (`seedFromField`).
  - [x] The Name field took names longer than the 60 characters the server
        keeps, so a link or the gallery reopened them cut. It now stops at
        60, and a clone's name is cut so that " Clone" survives.
  - [x] `sanitize` threw on a seed, ring count or moon count that is a JSON
        object which cannot be made a number. It now takes the default.
  - [x] `safeTexture` accepted texture paths the app does not ship. It now
        takes only the nine textures in `public/images2k`.
  - [x] Ring and atmosphere colours outside 0..0xffffff are now dropped, as
        no colour was chosen.
