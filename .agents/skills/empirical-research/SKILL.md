---
name: empirical-research
description: Validate rendering and perf ideas empirically against budgets.
---

# Empirical research

Test rendering techniques, shader changes, and dependencies against real measurements before integrating.

## Steps

1. **Check principles and goals.** Read `.agents/skills/design-principles/SKILL.md` and `.agents/skills/project-goals/SKILL.md`. Completion: budget constraints are stated.
2. **Read primary sources.** Inspect existing shaders, bundle reports, and Playwright performance traces. Completion: baseline metrics are cited.
3. **Run a falsifying prototype.** Measure bundle delta (`bun run size:check`) and interleaved A-B-B-A runtime timings against `main` on the smallest spike. Completion: before/after metrics are recorded.
4. **Decide.** Proceed only if quality improves without regressing budgets; otherwise drop or simplify. Completion: explicit go/no-go verdict.
