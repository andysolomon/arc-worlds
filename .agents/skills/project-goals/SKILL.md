---
name: project-goals
description: Priority order and verification bars for Arc Worlds subsystems.
---

# Project goals

How success is measured in Arc Worlds and what outranks what.

## Priority order

1. **Interactive rendering smoothness and strict bundle/perf budgets.**
2. **Zero runtime or visual regressions** across planet/world views and camera controls.
3. **Fast, verifiable delivery** backed by automated perf gates.

## Subsystem verification bars

| Subsystem | Verification bar |
|---|---|
| Build & static checks | `bun run typecheck && bun run lint && bun run test` passes. |
| Bundle & runtime perf | `bun run size:check` and interleaved A-B-B-A benchmark gate show no >10% regression. |
| Browser UX | `bun run test:e2e` passes plus before/after visual proof for rendering changes. |

## Out of scope

- Shipping heavy visual assets or dependencies that break bundle or latency budgets.
