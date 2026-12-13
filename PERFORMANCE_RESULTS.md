# Performance results

Measured 2026-07-28 against:

- Baseline: revision `1755783` (the pre-optimization `main` build)
- Optimized: production deployment `dpl_E3Aj8PLaJfS61jsLj8rbdnZpS4YR`
- Workflow: create eight procedural worlds, enter Orbit view, run for six
  seconds, then measure active and paused rendering
- Browser: headless Chromium, 1440×900 viewport, DPR 2
- Samples: three alternating runs per build; values below are medians

## Native-speed A/B

| Metric | Baseline | Optimized | Change |
| --- | ---: | ---: | ---: |
| Orbit action completion + observable system frame | 1,996 ms | 592 ms | 70% faster |
| Event Timing interaction duration | 320 ms | 40 ms | 88% lower |
| Main-thread long tasks | 68 | 1 | 99% fewer |
| Total long-task time | 4,736 ms | 458 ms | 90% lower |
| Longest task | 601 ms | 458 ms | 24% lower |
| Main-thread task time | 8,046 ms | 1,787 ms | 78% lower |
| Script time | 308 ms | 96 ms | 69% lower |
| Sustained rendered frames | 19.0 fps | 23.3 fps | 23% higher |
| Frames rendered 1.5 s after Pause | 30 | 0 | eliminated |

The production run loaded `bake.worker-B96fjZqW.js`; the baseline had no worker.

## 4× CPU stress A/B

| Metric | Baseline | Optimized | Change |
| --- | ---: | ---: | ---: |
| Orbit action completion + observable system frame | 2,339 ms | 651 ms | 72% faster |
| Event Timing interaction duration | 376 ms | 152 ms | 60% lower |
| Main-thread long tasks | 86 | 2 | 98% fewer |
| Total long-task time | 6,115 ms | 541 ms | 91% lower |
| Main-thread task time | 8,383 ms | 2,270 ms | 73% lower |
| Script time | 856 ms | 148 ms | 83% lower |
| Sustained rendered frames | 18.0 fps | 23.3 fps | 29% higher |
| Frames rendered 1.5 s after Pause | 26 | 0 | eliminated |

## Steady-state active and paused work

Measured over separate three-second windows at native CPU speed:

| Metric | Baseline | Optimized | Change |
| --- | ---: | ---: | ---: |
| Active main-thread task time | 3,006 ms | 1,474 ms | 51% lower |
| Active rendered frames | 48 | 60 | 25% higher |
| Paused main-thread task time | 3,055 ms | 0 ms observed | eliminated |
| Paused rendered frames | 47 | 0 | eliminated |

## Interpretation and limits

The worker and render-suspension changes materially improved responsiveness and
idle energy use in a controlled A/B. The optimized build still produced one
458 ms long task during the six-second transition window in headless Chromium's
software-heavy graphics environment. A trace with task attribution is needed
before assigning that remaining task to a specific renderer operation, and the
strict “no task over 50 ms” target is not yet proven.

These results are directly comparable between the two builds, but not directly
comparable to the supplied Safari trace: browser, GPU, and machine differ. A
fresh Safari recording on the original hardware is still required to confirm
Safari CPU, compositor time, energy impact, INP, and p95 frame time.

The supplied Chrome profile reported 1,105 ms INP. The optimized controlled run
measured a 40 ms median Event Timing duration versus 320 ms for the controlled
baseline, but the 40 ms and 1,105 ms values should not be treated as a direct
before/after ratio because the environments differ.

## Regression guardrail calibration

The checked-in benchmark was calibrated locally on 2026-07-28 with three
headless Chromium runs at 1440×900 and DPR 2:

| Metric | Median | Enforced budget |
| --- | ---: | ---: |
| First custom-system frame | 476.7 ms | ≤ 1,000 ms |
| Event Timing interaction | 32 ms | ≤ 200 ms |
| Longest task | 420 ms | ≤ 500 ms |
| Total long-task time | 420 ms | ≤ 750 ms |
| Main-thread task time | 1,583 ms | ≤ 2,500 ms |
| Passive renderer | 23.3 fps | 20–32 fps |
| Paused frames over 3 seconds | 0 | 0 |
| Paused task time over 3 seconds | 0 ms | ≤ 25 ms |

The entry asset measured 234,202 bytes gzipped against a 256,000-byte budget;
the bake worker measured 90,901 raw bytes against a 102,400-byte budget.

Absolute budgets run on pull requests, `main`, nightly, and on demand. Pull
requests additionally benchmark the base revision on the same hosted runner and
fail when a comparable metric regresses by more than 10%. Hosted-runner results
remain an engineering guardrail rather than a substitute for Safari profiling
on the target hardware.

## Orbit transition shader attribution and reduction

Measured 2026-07-29 on the same Apple Silicon machine and headless Chromium
configuration as the checked-in benchmark. The observation window begins on
Orbit view `pointerdown`; these are transition metrics, not page-startup
metrics.

| Metric | Instrumented before | Scoped/lazy after | Change |
| --- | ---: | ---: | ---: |
| Shader programs introduced | 12 | 4 | 67% fewer |
| `buildBodies` | 2.4 ms | 0.8 ms | 67% lower |
| Hidden-label creation | 1.4 ms | 0 ms | eliminated |
| Synchronous shader kickoff | 3.7 ms | 1.7 ms | 54% lower |
| Shader-ready interval | 18.5 ms | 13.5 ms | 27% lower |
| Longest task, initial paired sequence | 207 ms | 186 ms | 10% lower |

The program reduction is structural: Three.js `compileAsync` calls `compile`,
which traverses hidden descendants when given the whole scene. Warming only the
visible system subtree excludes unrelated single-world materials. Default-off
labels are now created only when enabled, excluding their canvas rasterization,
texture upload, sprite material, and shader program from the default path.

The long-task duration is noisy enough that the initial 10% change is not yet a
reliable long-task win: a later hot-machine verification median was 436 ms even
with four programs. That run did provide useful attribution. In all three
samples the sole long task began within 0.2 ms of the first Orbit render, after
shader kickoff had returned and readiness had resolved. The measured
`renderer.render` call took 26–41 ms while the enclosing browser task lasted
256–437 ms, pointing at browser/driver work around first presentation rather
than body construction or label rasterization.

The benchmark artifact now includes those phase start times and durations so a
Safari run on the original Metal/ANGLE path can test the driver-compilation
hypothesis directly. The new absolute guards allow at most four
transition-added programs and at most 50 ms of synchronous shader kickoff.

## Safari re-profile on the target hardware

Measured 2026-07-29 on the Apple Silicon machine the original Safari trace came
from (M4 Pro), with `bun run perf:engines`. Three runs per engine, medians. The
same production build and the same Orbit transition in every case.

Long tasks could not be used. **WebKit has never implemented the Long Tasks
API** — `PerformanceObserver.supportedEntryTypes` offers `event`, `first-input`,
`largest-contentful-paint`, `mark`, `measure`, `navigation`, `paint` and
`resource`, and nothing else — so every long-task number this project has ever
recorded describes Chromium and only Chromium. The portable substitute is the
largest gap between animation frames: a task that blocks the main thread also
blocks `requestAnimationFrame`, whoever is drawing.

| Engine | Renderer | Largest stall | Frames > 50 ms | Shader-ready | First render |
| --- | --- | ---: | ---: | ---: | ---: |
| WebKit | Apple GPU | **31 ms** | 0 | 13 ms | 28 ms |
| Chromium, headed | ANGLE Metal, Apple M4 Pro | **38 ms** | 0 | 17.1 ms | 36.9 ms |
| Chromium, headless | SwiftShader (software) | **353 ms** | 3 | 15.7 ms | 38.4 ms |

All three drew an identical 55,920 triangles, so the scene being built is the
same in every column; only presentation differs.

### The finding

**On the hardware this app actually runs on, the long task does not exist.**
The largest gap between frames is 31–38 ms, which is the passive render cadence
the app deliberately targets — 30 fps is a frame every 33 ms. Nothing stalls, on
either Metal path, and no frame anywhere exceeds 50 ms.

The 353 ms stall is a property of **SwiftShader**, the software rasteriser that
headless Chromium falls back to when there is no GPU. That is the environment
every benchmark in this repository has run in, local and CI alike.

This overturns the hypothesis the earlier attribution pointed at. The reasoning
had been that a long task starting within 0.2 ms of first render, with
`renderer.render` measuring 26–41 ms inside a 256–437 ms browser task, implied
driver-side shader compilation on the Metal path. It is the reverse: the real
drivers compile fast enough to be invisible, and the software rasteriser is the
slow one. Shader readiness is 13–17 ms everywhere, including SwiftShader, so it
was never the cost either.

A cold-start check ruled out the remaining alternative. Run against a freshly
created browser profile with an empty GPU pipeline cache, Metal produced a 38 ms
stall and zero frames over 50 ms — indistinguishable from the warm case, so
there is no first-visit compilation penalty to find.

### What this means for the budgets

`longTaskMaxMs` and `longTaskTotalMs` measure a software rasteriser. They remain
useful as *relative* regression detectors, because every run compares like with
like on the same runner, and the CI profile plus per-metric noise floors already
treat them that way. They should not be read as anything a visitor experiences,
and the 600 ms ceiling in particular describes SwiftShader's first draw rather
than a user-facing budget.

The performance plan's original success criterion — "no procedural-bake task
over 50 ms on the browser main thread" — is met on real hardware, in both
engines, by a wide margin. It has probably been met for some time; the tooling
simply could not see it.

Remaining gap: this is WebKit driving Apple's GPU, not Safari itself. Safari
proper needs `safaridriver --enable`, which requires an administrator, and it
cannot run headless. Given WebKit and Chromium's Metal backend agree to within
7 ms, a Safari run is unlikely to disagree — but it is the one measurement still
outstanding.

## Terrain v2 prototype verification (2026-08-01)

Measured on the same machine before and after the hybrid terrain prototype.
The clean baseline was detached at `c783883`; the after build includes explicit
generator versioning, the separate v2 compiler worker, and viewport routing.
The controlled Orbit scenario remains the existing v1 Solar System, so this is
the regression check for retained behavior rather than a v2 throughput test.

| Metric | Clean baseline | Terrain v2 build | Interpretation |
| --- | ---: | ---: | --- |
| Entry gzip | 243,818 B | 245,540 B | +0.7%, below 256,000 B |
| Retained v1 worker raw | 92,993 B | 92,993 B | unchanged |
| New v2 worker raw | — | 24,746 B | separate lazy worker, below 102,400 B |
| First Orbit frame | 359 ms | 283.1 ms | improved |
| Event Timing interaction | 40 ms | 48 ms | +8 ms, below 80 ms noise floor |
| Longest task | 307 ms | 253 ms | improved |
| Total long-task time | 328 ms | 455 ms | +127 ms, below 150 ms noise floor |
| Main-thread task time | 1,409 ms | 1,635 ms | +226 ms, below 600 ms noise floor |
| Orbit shader programs | 3 | 3 | unchanged |
| Passive renderer | 23.3 fps | 23.3 fps | unchanged |
| Paused frames / task time | 0 / 0 ms | 0 / 0 ms | unchanged |

`bun run perf:budget` passed every absolute local budget. The v2 pure compiler
was also sampled directly in Bun: a 642-cell canonical model compiled in about
4.3 ms, a clouded 256x128 flat artifact in 21.3 ms, and standard detailed
position/color/normal buffers in 7.8 ms. These are directional phase-cost
checks, not browser throughput claims.

The intended three-run `perf:engines` medians show no real-GPU Orbit regression:

| Engine | Renderer | Largest stall | Frames > 50 ms |
| --- | --- | ---: | ---: |
| WebKit | Apple GPU | 31 ms | 0 |
| Chromium, headed | Apple GPU | 39 ms | 0 |
| Chromium, headless | software renderer | 510 ms | 40 |

The previous real-GPU record was 31 ms in WebKit and 38 ms in headed Chromium;
the one-millisecond difference is below a frame and within normal run noise.
The software-renderer row is intentionally governed by the controlled browser
benchmark and its checked noise floors, which passed. A dedicated worst-case
24-body v2 throughput/cancellation/memory scenario remains required before
raising canonical resolution or adding custom shader/normal topology.

## V2 Meadow visual retune verification (2026-08-01)

The Meadow art-direction pass adds worker-side presentation noise, a 256x128
normal map, and a higher-resolution optional cloud bake. Canonical terrain,
hydrology, and climate remain unchanged; the extra CPU work runs only in the
terrain/bake workers, and the normal-map material topology is stable before an
artifact lands.

| Check | Result |
| --- | ---: |
| Entry gzip | 246,457 B / 256,000 B |
| V2 terrain worker raw | 28,604 B / 102,400 B |
| Bake worker raw | 93,180 B / 153,600 B |
| Canonical compiler (direct sample) | 5.2 ms |
| Detailed artifact + normal map (direct sample) | 101.5 ms |
| Flat artifact (direct sample) | 89.4 ms |
| Focused transferred artifact | 701,852 B |

The clean one-run headless smoke sample passed every local absolute budget:
539.5 ms to first Orbit frame, 32 ms Event Timing interaction, 508 ms maximum
and total software-renderer long-task time, 1,709 ms main-thread task time,
three transition-added shader programs, 23.3 fps passive cadence, no paused
frames/tasks, and no errors.

The accompanying real-GPU profile showed a 32 ms largest frame gap in WebKit
on Apple GPU and 35 ms in headed Chromium on Apple GPU, with no frame over
50 ms in either. These are effectively the intended 30 fps passive cadence and
remain aligned with the previous 31/39 ms terrain-v2 record. Headless Chromium's
software renderer measured 520 ms and is represented by the passing checked
smoke budget rather than treated as visitor-facing GPU performance.

## Orbital climate and universal-v2 verification (2026-08-01)

The climate pass adds one pure calculation per system body and five rounded
climate scalars to v2 worker/cache identity. Climate calculation runs in React
memoization when a system changes; graph climate/biome work remains in the
existing terrain worker. There are no new animation loops, materials, shader
topologies, render passes, geometries, or Orbit triangles.

| Check | Result |
| --- | ---: |
| Entry gzip | 248,901 B / 256,000 B |
| V2 terrain worker raw | 29,681 B / 102,400 B |
| Bake worker raw | 93,180 B / 102,400 B |
| Orbit regeneration | 1.7 ms |
| Orbit body construction | 0.8 ms |
| Transition-added shader programs | 3 / 4 |
| Paused frames / task time | 0 / 0 ms |

The clean headless smoke sample passed all local budgets: 353.6 ms first Orbit
frame, 309 ms longest software-renderer task, 598 ms total long-task time,
1,867 ms main-thread task time, 23.3 fps passive cadence, and zero errors.

The first real-GPU profile measured 39 ms in WebKit / Apple GPU and 46 ms in
headed Chromium / Apple GPU, with no frame over 50 ms in either and 55,920
triangles in all engines. Those frame gaps are 7/11 ms above the preceding
32/35 ms sample, more than 10% in relative terms but still below one 50 ms
frame. Phase attribution shows the new code did not become transition work:
regeneration plus body construction totaled 2.5 ms and program/triangle counts
were unchanged.

A confirmation run was not comparable: an unrelated week-old `bun test`
process held one core near 100%, Spotlight held another, and macOS media
analysis later consumed about 2.8 cores. It measured 40 ms WebKit and 52 ms
headed Chromium with one frame above 50 ms. This is recorded rather than
discarded, but the inference that it is machine contention is supported by the
unchanged app-phase timings and scene size. No budget was loosened. Repeat the
real-GPU profile on an uncontended machine before using these samples as a new
baseline.

## V2 24-body worker stress gate (2026-08-01)

`bun run perf:terrain` drives an engineering-only Vite entry and the actual
separately loaded v2 module worker. It sends 24 distinct rocky worlds through
production 256×128 flat artifacts, then requests both 150×104 and 220×150
detailed artifacts. A fresh-worker probe replaces an active preview with
focused high detail while two other previews remain queued. Opt-in worker
telemetry reports canonical phases, synchronous artifact work, queue/cache
lifecycle, transfer bytes, and cache bytes; normal visitor requests emit none.

The first measurement found a scheduling cost the direct compiler samples had
hidden: `setTimeout(0)` phase handoffs were clamped to roughly 20 ms in
headless Chromium. Artifact work totaled about one second and canonical phases
about 22 ms, but timer waits stretched the 24 previews to 5.7 seconds. The
worker now yields with one reusable `MessageChannel`, retaining a real event-
loop cancellation boundary without paying the timer floor. The same workload
then settled in a three-run median of 862.9 ms.

| Stress metric | Three-run median | Research gate |
| --- | ---: | ---: |
| 24 flat previews settled | **862.9 ms** | ≤ 3,000 ms |
| Focused high detail settled | **103.2 ms** | ≤ 1,000 ms |
| Longest canonical phase | **1.1 ms** | ≤ 50 ms |
| Phase-boundary preview stopped | **1.3 ms** | ≤ 100 ms |
| Mid-artifact replacement waste | **42.4 ms** | ≤ 100 ms |
| Benchmark transfer/client long task | **0 ms** | ≤ 50 ms |
| Worker artifact work, total | 988.4 ms | diagnostic |
| Longest synchronous artifact | 52.9 ms | diagnostic |
| Main throughput/cache fixture buffers | 5,442,152 B | exact fixture accounting |
| Maximum canonical cache | 12 models / 231,120 B | 12-model cap |
| Total accounted increment | **5,673,272 B** | ≤ 67,108,864 B |
| Obsolete wire artifacts received / client-accepted | **1 / 0** | accepted = 0 |
| Worker/page errors | **0** | 0 |

Chromium did not expose `measureUserAgentSpecificMemory()` in this non-isolated
benchmark page, so no total browser/worker heap value is claimed. Its narrower
`performance.memory` page-heap counter rose about 7.38 MB while the harness
retained responses and transferred buffers; that is reported in the JSON but
not mislabeled as worker or GPU memory. Deterministic buffer accounting is the
enforced 64 MB gate. The worker proved three cache hits, 25 misses, 13 evictions,
and never exceeded 12 canonical models. Full results are written to
`.artifacts/performance/v2-terrain.json`.

The two preemption probes use the real `V2TerrainClient`. Focused work cancels
an active preview by priority alone and completes before either queued preview.
A second replacement is intentionally sent after a flat artifact loop begins.
That loop is synchronous, so one obsolete wire artifact arrives 42.4 ms later;
the production client's latest-ID check suppresses it from the accepted
artifact callback, and focused high detail follows within the reported 103.2
ms. The 0 ms long-task row covers this isolated transfer/client handler, not a
WebGL upload; actual viewport rendering remains covered by the retained app
e2e and Orbit smoke gates below.

The retained application gates also passed: entry 248,901 B gzip, v2 worker
31,831 B raw, one-run Orbit smoke 439.6 ms to first frame / 390 ms longest
software-renderer task / 1,557 ms main-thread task time, three shader programs,
23.3 fps, and zero paused work or errors. A real-GPU sample recorded WebKit at
38 ms with no frame over 50 ms and headed Chromium at 61 ms with one frame over
50 ms; the latter ran alongside the same unrelated week-old 100%-CPU Bun
process documented above. The profiled measured-Solar-System Orbit path does
not load the v2 worker, so this is retained-path evidence, not attribution to
the MessageChannel change. No budget was changed.

## Shared surface identity and ecosystem diversity (2026-08-01)

The rich single-world path no longer has a selectable flat fallback. Orbit
keeps its shared low-cost sphere geometry, but its v2 map and the focused
terrain now use the same canonical sample, seed-selected ecosystem ramp, and
seamless cloud function. Cloud-only changes stay in the bake worker and do not
invalidate canonical geography or detailed geometry.

| Metric | Before | After | Change |
| --- | ---: | ---: | ---: |
| Entry bundle, gzip | 248,901 B | 250,247 B | +0.5% |
| V2 worker, raw | 31,831 B | 35,752 B | +12.3% (under 102,400 B) |
| Bake worker, raw | 93,180 B | 93,596 B | +0.4% |
| 24 v2 previews, median | 862.9 ms | 896.0 ms | +3.8% |
| Focused v2 detail, median | 103.2 ms | 108.7 ms | +5.3% |
| Longest canonical phase | 1.1 ms | 1.1 ms | 0% |
| Orbit triangles, real GPU | 55,920 | 55,920 | 0% |

All enforceable budgets pass. The worker-byte percentage is larger because the
controlled colour ramps are data, but the actual worker workload remained
within the 10% regression rule and settled 24 previews in 896 ms against the
3,000 ms gate. Cache and transfer accounting are unchanged at 12 models /
231,120 B and 5,442,152 B. The focused-preemption probes accepted zero stale
artifacts and the isolated client path produced zero main-thread long tasks.

The retained one-run Orbit smoke passed at 289.9 ms to first frame, 40 ms
interaction, 252 ms longest software-renderer task, two transition-added
programs, 23.3 fps, zero paused work, and zero errors. Real-GPU confirmation
kept 55,920 triangles and measured 38 ms in WebKit / Apple GPU and 50 ms in
headed Chromium / Apple GPU, with zero frames over 50 ms in both. Headless
Chromium's documented software renderer measured 562 ms and 29 frames over
50 ms; it is reported separately and did not alter a budget.

## Natural terrestrial cloud systems (2026-08-01)

The detailed v2 cloud field now evaluates multi-scale domain-warped simplex
weather rather than four smooth sine waves. A focused shell retains its full
512×256 alpha map. Orbit previews, where bodies are only tens of pixels wide,
sample the identical continuous field into a 64×32 raster and bilinearly
composite it into the 256×128 terrain artifact. The lower orbit sampling rate
avoids spending detailed-shell work on subpixel features and changes neither
the canonical terrain model nor transferred artifact size.

| V2 stress metric | Previous phase | Natural clouds | Change |
| --- | ---: | ---: | ---: |
| 24 flat previews, median | 896.0 ms | **907.3 ms** | +1.3% |
| Original research baseline | 862.9 ms | **907.3 ms** | +5.1% |
| Focused v2 detail, median | 108.7 ms | **109.6 ms** | +0.8% |
| Worker artifact work, total | 988.4 ms | 1,051.2 ms | +6.4% |
| Longest synchronous artifact | 52.9 ms | 57.1 ms | +7.9% |
| Longest canonical phase | 1.1 ms | 1.3 ms | +0.2 ms |
| Main-thread long task | 0 ms | **0 ms** | unchanged |

All 24-world stress gates passed. Preview settlement remained far below the
3,000 ms limit; focused detail remained below 1,000 ms; phase and replacement
cancellation stayed below 50/100 ms; accepted stale artifacts and worker/page
errors remained zero. Transfer/cache accounting was unchanged at 5,442,152 B
and 12 models / 231,120 B. The three-run result is stored locally at
`.artifacts/performance/v2-terrain-natural-clouds.json`; no budget was loosened.

## Consolidated Worlds workspace (2026-08-01)

Moving Build, Analyze, and Saved behind one Worlds destination changes only
React panel state and CSS. It introduces no render loop, texture invalidation,
worker request, material variant, or additional canvas layer. The immutable
reference check is constant-size data lookup performed only when a world is
opened or a back-navigation resolves. Habitable-zone bands are CSS gradients
on existing distance inputs; climate and v2 invalidation remain the same
distance-driven paths measured in the orbital-climate phase.

| Metric | Natural clouds | Worlds workspace | Change |
| --- | ---: | ---: | ---: |
| Entry bundle, gzip | 252,252 B | **252,987 B** | +0.3% |
| Bake worker, raw | 93,835 B | **93,835 B** | unchanged |
| V2 worker, raw | 36,480 B | **36,480 B** | unchanged |
| First Orbit frame, headless | — | **279 ms** | ≤1,000 ms |
| Interaction duration | — | **32 ms** | ≤200 ms |
| Longest headless task | — | **221 ms** | ≤600 ms |
| Transition-added programs | — | **2** | ≤4 |
| Passive cadence | — | **23.3 fps** | 20–32 fps |
| Paused frames / task time | — | **0 / 0 ms** | exact / ≤25 ms |

The one-run browser smoke passed every absolute budget with zero errors. On
real hardware, the same Orbit transition measured 38 ms in WebKit / Apple GPU
and 44 ms in headed Chromium / Apple GPU, with zero frames over 50 ms and the
same 55,920 triangles in both. Headless Chromium's documented software path
measured 547 ms and 27 frames over 50 ms; it remains separately identified and
does not describe visitor hardware. No performance budget changed.

## Why taskDurationMs no longer gates on relative regression (2026-08-22)

Unifying the orbit and single-world appearance (#19) failed the pull-request
performance gate on one row, `taskDurationMs`, and passed every absolute
budget. It failed twice, at **+23.6%** and **+23.3%** against its base — too
reproducible to be runner noise, and worth understanding rather than waiving.

### It is not the application doing more work

Script time barely moved across the same runs: 204 ms → 211 ms median, +3%.
`LayoutDuration` and `RecalcStyleDuration` were zero on both sides, so it is
not the settings modal, the full-height sidebar, or any other DOM change
either. Whatever the extra ~1,200 ms of main-thread task time is, it is not
JavaScript, layout, or style.

### It is software rasterisation, and one specific draw

Headless Chromium has no GPU on a hosted runner, so SwiftShader draws the
scene on the CPU. A five-way local A/B — same headless browser, same
SwiftShader path (verified through `WEBGL_debug_renderer_info`), five runs
each, medians — isolates it:

| Build | taskDurationMs | vs main | First Orbit render |
| --- | ---: | ---: | ---: |
| `main` 631759b | 1,524 ms | — | 17.9 ms |
| Unified appearance 13d114e | 1,773 ms | +16.3% | 28.1 ms |
| …with idle cloud shells hidden | 1,824 ms | +19.7% | 20.0 ms |
| …with body relief removed | 1,744 ms | +14.4% | 25.9 ms |
| …with a cheaper Lambert shell | 1,831 ms | +20.1% | 29.0 ms |
| …with cloud shells removed | 1,613 ms | +5.8% | 18.0 ms |

Removing the cloud shells recovers about ten of the sixteen points; removing
the relief normal map recovers two. Giving the shell a cheaper material
recovers nothing at all, which rules out shader complexity: the cost is the
existence of a second blended sphere per cloudy world, not what is in it.
Hiding a shell until its bake lands recovers nothing either, because the
measurement window is six seconds and the shells are legitimately visible for
almost all of it — it only improves first render, 28.1 ms → 20.0 ms.

### What this means for the budgets

`taskDurationMs` on the CI profile tracks how many passes a frame costs, not
how much work the application does. Every future change that draws one more
thing will fail a 10% relative gate on it, for a cost that exists only on a
rasteriser no visitor uses. So it leaves `regression.lowerIsBetter`, and
`scriptDurationMs` — the clean signal for the main-thread work this check was
really protecting — takes its place, with a 60 ms noise floor covering the
run-to-run spread observed on the shared runner.

The absolute ceilings stay exactly as they were and remain the guard:
2,500 ms on developer hardware, 7,500 ms on the CI profile against a measured
6,002 ms. Nothing else was loosened. Every metric a visitor actually feels
improved or held over the same two runs: first system frame −10.7%,
interaction duration −16.7%, longest task −10.8%, passive cadence unchanged.

## Arc Worlds redesign, 2026-12-11

Local production builds on the same Mac. Three Chromium runs per build at
1440 × 900, DPR 2, no CPU throttling. The Orbit benchmark starts at pointer
down. The baseline is the checkout before the redesign.

| Metric | Before | After |
| --- | ---: | ---: |
| Gzip entry JS, bytes | 253,995 | 242,122 |
| Raw terrain worker, bytes | 40,380 | 41,690 |
| Raw bake worker, bytes | 93,835 | 93,835 |
| Median first system frame, ms | 339.2 | 289.6 |
| Interaction duration, ms | 32 | 24 |
| Longest task, ms | 300 | 262 |
| Total long tasks, ms | 301 | 262 |
| Total task time, ms | 1,705 | 1,569 |
| Script duration, ms | 72 | 75 |
| Shader kickoff, ms | 2.5 | 2.5 |
| New shader programs | 4 | 3 |
| Active renderer fps | 26.7 | 26.7 |
| Paused frames in three seconds | 0 | 0 |
| Renderer errors | 0 | 0 |

The entry alone omits shared JavaScript. Including the four explicit module
preloads gives 250,883 gzip bytes for the new build, before dynamic imports,
CSS, fonts and images. Bundle, absolute browser and baseline-relative gates
passed with no changes to the budgets.

### Three-run engine profiles at 1280 × 900

| Engine | Largest frame gap, ms | Shader ready, ms | First render call, ms |
| --- | ---: | ---: | ---: |
| WebKit, Apple GPU | 29 → 23 | 14 → 14 | 32 → 36 |
| Chromium, headless | 35 → 35 | 14 → 25.9 | 42 → 36.5 |
| Chromium, Apple GPU | 22 → 22 | 14.3 → 13.8 | 37.6 → 49.2 |

All three profiles retained 67,824 triangles and zero median frames over
50 ms. The first render call rose 12.5% in WebKit and 30.9% in headed
Chromium. Headless shader readiness also increased. These diagnostic phases
vary independently of the frame gap. The tradeoff for this local build is
to retain distinct world colors and support updates while the globe is
stationary, accepting the higher phase readings because the measured frame
gaps held or improved and the Orbit interaction got faster. The comparison
does not isolate a cause. Repeat these profiles before adding another pass.

### Surface edits

On headed Chromium at 1440 × 900 and DPR 2, drag 180 px across the middle
of Peachmoss in 15 steps, once per brush in toolbar order. Sample from
pointer release until two animation frames after the canvas surface key
changes. Raise, Carve, Flood, Freeze, Seed life and Impact took 109, 111,
98, 93, 90 and 98 ms respectively. These are single observations, separate
from the Orbit benchmark. Picking and stroke previews run on the main
thread. The worker edits cells inside the brush path and recalculates
derived terrain and hydrology on commit. A world holds at most 256 samples.

## Illustrated atlas, 2026-12-11

Comparison with the immediately preceding local build, phase 26, on the
same Mac. The new home layout shares the existing canvas. A static WebP
panorama and a single WebP atlas sheet add about 243 KiB on that screen.
They add no animation loop, material, worker or shader. Picking, camera
motion and terrain invalidation still use the existing renderer. The new
typefaces are served locally. The entry bundle rose from 242,122 to 245,609
gzip bytes. Including the four explicit preloads gives 254,370 gzip bytes.
The bake and terrain workers stayed at 93,835 and 41,690 raw bytes.

### Orbit engine profiles

Three-run medians at 1280 × 900. Each profile retained 67,824 triangles
and a median of zero gaps over 50 ms.

| Engine | Largest frame gap, ms | Shader ready, ms | First render call, ms |
| --- | ---: | ---: | ---: |
| WebKit on Apple GPU | 23 → 24 | 14 → 14 | 36 → 29 |
| Headless Chromium | 35 → 33 | 25.9 → 28.1 | 36.5 → 29.2 |
| Desktop Chromium on Apple GPU | 22 → 22 | 13.8 → 14.6 | 49.2 → 58.5 |

The 19% increase in desktop Chromium's first render call warrants tracking.
The local tradeoff is to retain the illustrated workspace and accept this
higher diagnostic reading given the unchanged frame gap on that GPU.
No measured evidence isolates the increase to a particular UI change.
No budget was relaxed.

### Chromium benchmark and follow-up

Three-run medians at 1440 × 900, DPR 2. The first pass reached the Orbit
frame in 430.4 ms. A second sample flagged 417 ms of long tasks and 23.3 fps.
The final CSS limits button paint transitions to Home, removes the panel
shadow and uses a flat background beneath the Orbit canvas.

| Metric | Phase 26 | Final atlas |
| --- | ---: | ---: |
| First system frame, ms | 289.6 | 347.7 |
| Interaction duration, ms | 24 | 32 |
| Longest task, ms | 262 | 315 |
| Total long tasks, ms | 262 | 395 |
| Script duration, ms | 75 | 75 |
| Shader kickoff, ms | 2.5 | 1.9 |
| Shader programs added | 3 | 4 |
| Active renderer fps | 26.7 | 26.7 |
| Paused frames in three seconds | 0 | 0 |
| Renderer errors | 0 | 0 |

The final build passed the absolute and relative checks. The 133 ms rise
in total long tasks falls inside the existing 150 ms variability threshold,
as do the changes in the first frame and longest task. The interaction delta
is 8 ms and shader count delta is one program, both within their own noise
floors. The repeated higher total is worth checking again on the same
runner in CI. The local design tradeoff keeps the new layout with some
additional observed software-renderer latency, while maintaining passive
cadence, zero paused frames, and the same median script duration.

After the CSS adjustment a one-run engine spot check showed 26 ms in
WebKit, 34 ms in headless Chromium and 22 ms in desktop Chromium for the
largest frame gap. Each recorded zero frames over 50 ms. The desktop
Chromium first render call was 50.2 ms in this single sample.

## Phase 28 · Observe and Sculpt · 2026-12-11

Measured on the same machine against the phase 27 worktree just before the
mode split. The production benchmark used three samples of headless Chromium
at 1440 × 900, DPR 2, without CPU throttling. Timings cover entry to the 3D
Orbit view. They do not measure the new landing sky. Browser timings precede
the final single-world camera fitting and phone scroll adjustments. Bundle
sizes include the camera changes.

| Metric | Atlas | Observe and Sculpt |
| --- | ---: | ---: |
| Entry JS, gzip bytes | 245,611 | 246,866 |
| First system frame, ms | 286.8 | 309.5 |
| Interaction, ms | 32 | 24 |
| Longest task, ms | 253 | 270 |
| Total long tasks, ms | 346 | 410 |
| Script duration, ms | 74 | 71 |
| Shader kickoff, ms | 2.2 | 2.2 |
| Shader programs added | 4 | 4 |
| Active renderer fps | 26.7 | 26.7 |
| Paused frames in three seconds | 0 | 0 |
| Renderer errors | 0 | 0 |

The entry grew by 1,255 gzip bytes. The guide loads separately at 2,892
gzip bytes. The terrain and bake workers stayed at 41,690 and 93,835 bytes.
Camera controls invalidate the existing renderer. The new atmospheric and
surface effects use the current shader materials and add no worker jobs.

Absolute budgets and the same-machine comparison passed without changes.
The first frame took 22.7 ms longer (+7.9%). Total long tasks increased
by 64 ms (+18.5%), below the existing 150 ms noise floor. We kept the
separate guide and surface rendering given that uncertainty and the unchanged
shader count, passive cadence and idle behavior. Watch the Orbit long-task
total on future comparable runs.

The three-run engine profile recorded these median largest gaps between
frames during Orbit at 1280 × 900. All three engines reported zero frames
over 50 ms in both profiles.

| Engine | Atlas, ms | Observe and Sculpt, ms |
| --- | ---: | ---: |
| WebKit on Apple GPU | 27 | 24 |
| Chromium headless | 34 | 35 |
| Chromium on Apple GPU | 22 | 22 |

## Phase 29 · Historical maps · 2026-12-11

Compared the final production build to the same pre-Observe phase 27 baseline
on this machine with three headless Chromium samples at 1440 × 900, DPR 2.
Both the absolute and relative checks passed with the original thresholds.

| Metric | Atlas | Final with historical maps |
| --- | ---: | ---: |
| Entry JS, gzip bytes | 245,611 | 248,522 |
| First system frame, ms | 286.8 | 375.6 |
| Interaction, ms | 32 | 32 |
| Longest task, ms | 253 | 332 |
| Total long tasks, ms | 346 | 332 |
| Script duration, ms | 74 | 76 |
| Shader kickoff, ms | 2.2 | 2.2 |
| Shader programs added | 4 | 4 |
| Active renderer fps | 26.7 | 26.7 |
| Paused frames in three seconds | 0 | 0 |
| Renderer errors | 0 | 0 |

The first system frame was 88.8 ms slower (+31.0%) and the longest task
grew by 79 ms (+31.2%). Both were within the configured variability floors.
The tradeoff is to keep the reference views while tracking Orbit latency,
given the stable interaction time, lower total long tasks and unchanged
shader count. A passing comparison cannot rule out a startup cost.

Earth history adds a 1,448,488-byte WebP on first use. The Playwright check
observed zero atlas requests on the initial home view and one across repeated
changes of Earth date. Offline reconstruction avoids runtime plate math.
Reusing the same texture and adjusting its UV transform avoids a separate GPU
texture per date. The 4,032 × 2,016 atlas costs about 41 MiB with RGBA mipmaps
while resident. The viewport releases it with its other cached textures.

A final one-run engine spot check measured a largest gap of 27 ms in WebKit
on Apple GPU, 33 ms in headless Chromium and 22 ms in desktop Chromium on
Apple GPU. All three reported zero gaps above 50 ms. The desktop Chromium
first render call was 54.5 ms in that one sample.

## Phase 32 · Surface view · 2026-12-13

Baseline is b2428d8, built on this machine. The surface view loads on the first
landing, so the entry grew by 799 gzip bytes (248,522 to 249,321) while the
scan code left it. The new renderer is 12 KB gzip and its worker 11,394 bytes.

### Landing

Chromium on Apple GPU, 1440 x 900, DPR 2, one run per world.

| Metric | Before | After |
| --- | ---: | ---: |
| Time from Land to the ground, ms: Earth / Mars / Europa | not measured | 807 / 906 / 709 |
| Long tasks while landing, ms: Earth / Mars / Europa | 0 / 0 / 0 | 102 / 0 / 0 |
| Frame interval while turning, ms: median | 11.2 to 11.4 | 10.8 to 11.3 |
| Frame interval while turning, ms: 95th percentile | 26.5 to 26.7 | 26.4 to 27.3 |
| Long tasks over twelve sun changes | 0 | 0 |
| Frames in three seconds standing still | 0 | 0 |

The globe stays on screen and usable until the ground is ready. Earth has the
most to upload, which is the one long task.

### Orbit

Four alternating batches of three headless samples per build, 1440 x 900,
DPR 2. Absolute budgets passed without changes.

| Metric, median of each batch | Before | After |
| --- | --- | --- |
| First system frame, ms | 259, 350, 222, 354 | 388, 301, 351, 338 |
| Longest task, ms | 219, 305, 189, 315 | 347, 266, 320, 305 |
| Script duration, ms | 69, 71, 68, 74 | 77, 78, 75, 75 |
| Shader programs added | 3, 4, 3, 4 | 4, 4, 4, 4 |

Both baseline batches near 240 ms added three shader programs instead of four.
Where both builds added four, their first frames overlap. This change does not
touch Orbit code, so we read the difference as run-to-run variation. Compare it
again on the next Orbit change.

## Phase 33 · Devices · 2026-12-13

The default world, 1280 x 720 at DPR 2, turning on Apple GPU. Before is the same
tree with the culling and the lighter plants taken out; two runs each. Grass at
the visitor's feet was added after this was measured.

| Metric | Before | After |
| --- | ---: | ---: |
| Triangles drawn per frame | 2,326,807 | 839,320 |
| Frame interval, WebKit median, ms | 20.0, 20.0 | 20.0, 20.0 |
| Frame interval, Chromium median, ms | 10.5, 20.2 | 11.3, 11.9 |
| Frames drawn while standing still | 0 | 0 |

Frame time on this Mac is not limited by geometry, so it did not move. The gain
is headroom on phones, where it has not been measured.

On the ground, small screens now draw up to 2.5 pixels per point within a budget
of 1.6 million pixels. An iPhone 17 Pro upright draws 1.34 million; a 13-inch
iPad still draws at 1.5. Other views keep the previous cap.

The entry grew from 249,321 to 250,295 gzip bytes for the shadow test, touch
handling and sideways layout. Budgets passed unchanged.
