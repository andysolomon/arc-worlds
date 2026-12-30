---
name: design-principles
description: Durable tradeoffs, defaults, and hard invariants for Arc Worlds.
---

# Design principles

Settle tradeoffs in Arc Worlds without asking the user.

## Hard invariants

- **Performance is an acceptance criterion.** Bundle size (`bun run size:check`) and browser runtime budgets (`bun run perf:ci`) must not regress; measure with interleaved A-B-B-A runs.
- **Allow or block static checks.** `bun run lint` (oxlint) and `bun run typecheck` must pass with zero ignored warnings.
- **Real browser verification.** Rendering and interaction changes require Playwright evidence on the running app.
- **Sync plan docs.** Keep `IMPLEMENTATION_PLAN.md` and `progress.txt` in sync when scope or delivery changes.

## Ranked tradeoffs

1. **Frame rate, load latency, and bundle budget** over visual complexity.
2. **Deterministic rendering and interaction** over ad hoc animation timers.
3. **Lean Bun + Vite modules** over heavy third-party libraries.

## Defaults

- Use Bun for all commands (`bun run typecheck`, `bun run lint`, `bun run test`, `bun run test:e2e`, `bun run perf:ci`).
