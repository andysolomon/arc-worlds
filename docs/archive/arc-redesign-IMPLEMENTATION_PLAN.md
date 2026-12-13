# Arc Worlds redesign

## Product goal and scope

Turn the nine canvas-mcp artboards into a playable browser experience. Keep the
existing React, Three.js, Vite and Bun stack, measured data, share routes and
the procedural worker. The design reference is the arc-worlds project in
canvas-mcp on Omarchy. Delivery is local to this checkout.

## Baseline and gaps

The builder already had global sliders, a rotating globe, a catalog,
individual reconstructions, profile text and a 3D orbit viewer. It lacked
direct surface editing, a ground camera, a connected history, a spectrum
plot, orbit dragging, objectives and an offline return path. The default
terrain color ramp obscured differences between worlds. Pausing rotation
could also stall requested terrain changes.

## Phases and acceptance

| Phase and goal | Deliverable and dependency | Risk and acceptance check |
| --- | --- | --- |
| 1. Preserve distinct worlds | Use the existing palettes unless the user customizes the ramp. Keep focused worker requests active while paused. | A reference can show stale terrain. Visit another body and verify a paused edit appears. |
| 2. Build the workspace | Home, tool navigation, a responsive panel and local saves on the existing catalog and API. | Reloading immediately can miss autosave. Save with an unavailable API, reload and recover edits. |
| 3. Edit surfaces and inspect the sky | Raycast brush paths onto the globe. Apply geodesic edits in the terrain worker. Land at a fixed site with a movable view and sunlight. | Bound the stroke history, verify deterministic undo and check Jupiter's apparent diameter on Europa. |
| 4. Connect discovery tools | Use the existing profiles for Earth and Mars history, branching and spectral lines. Use the period solver for dragging and snapping. Track four expeditions locally. | Keep estimates distinct from measured profiles. Verify a scanned epoch earns progress and moving a planet preserves the reference system. |
| 5. Verify and archive | Run production browser tests, unit checks, bundle checks and same-machine Orbit comparisons. Record the results. | Confirm the new controls fit at 390 px, rendering settles when paused and the budgets stay unchanged. |

## Deferred work

Additional reconstructed histories need atmosphere and terrain anchors. Free
walking, simulation of atmospheric changes from local biology, calibrated
spectral strengths and incremental terrain tiles remain outside this version.
The worker recomputes downstream hydrology after a stroke. No Paper import,
database migration or deployment is part of this checkout.

## Next steps

Review the local build using the four expeditions. If more historical worlds
are added, supply reviewed reference profiles before enabling their scans.
