# Test Coverage

<!-- GENERATED FILE — do not edit by hand. Produced by tools/generate-coverage-doc.py via .github/workflows/coverage.yml. -->

Test quality across the project's automated suites — line/branch/method coverage plus, where measured, code complexity and mutation score — regenerated on every merge to `main`. The figures on this page reflect the version of the docs you are viewing — **edge** tracks `main`, a released version is frozen at its release tag.

| Suite | Line | Branch | Method | Cyclomatic | Cognitive | Mutation | Lines covered |
|-------|------|--------|--------|------------|-----------|----------|---------------|
| [API (Node / Vitest — unit + contract)](../coverage/api/index.html) | 50.5% | 35.0% | 45.2% | 3.1 / 20 | 1.7 / 15 | 82.0% | 12,114 / 23,966 |
| [UI (React / Vitest)](../coverage/ui/index.html) | 92.9% | 84.8% | 81.5% | 2.6 / 28 | 0.9 / 15 | 80.2% | 13,851 / 14,905 |
| [PowerShell (Pester)](../coverage/powershell/index.html) | 92.2% | — | 97.3% | 3.8 / 15 | 3.8 / 15 | 79.5% | 8,099 / 8,782 |

**Cyclomatic** / **Cognitive** are _average / max_ per unit (each function, and for PowerShell each script/module body too): PowerShell via [PSComplexity](https://github.com/Fortigi/PSComplexity), JS/TS via ESLint's `complexity` rule + [eslint-plugin-sonarjs](https://github.com/SonarSource/eslint-plugin-sonarjs). **Mutation** is the share of injected faults the tests catch via [PSMutant](https://github.com/Fortigi/PSMutant), PowerShell-only today. A suite without a given signal shows —.

## Reading these numbers

Every figure above is scoped to what its tool actually measured. The notes below are generated from the same reports as the table, so they stay true as the numbers move. They are descriptive, not gates — no CI job fails on anything in this section.

### API (Node / Vitest — unit + contract)

- **Mutation is scoped.** Mutation testing covers 244 file(s) of 523 — 46% of the suite's coverable lines. It describes that subset — not the suite — and is not comparable with the suite-wide line figure on the same row. **The score itself is older than that scope:** it was measured over 235 file(s), before the current list was committed. Mutation runs are regenerated on their own schedule, so the percentage catches up on the next run.
- **method coverage (45.2%) sits below line coverage (50.5%)** — roughly a third of functions are never invoked, while the ones that are get exercised well. Typically components rendered but not interacted with: the untested part is event handlers, callbacks and conditional render paths.
- **The most complex code is the least branch-covered.** `app/api/src/nlreports/assistantHttp.js` (Function 'parseInterpretRequest', cyclomatic 20, 0.0% branch), `app/api/src/routes/updates.js` (Async arrow function, cyclomatic 20, 0.0% branch), `app/api/src/lib/reviewCampaigns.js` (Function 'parseCampaignBody', cyclomatic 19, 0.0% branch) — each below this suite's own branch average, so the aggregate percentage overstates how well the hard parts are tested.

### UI (React / Vitest)

- **Mutation is scoped.** Mutation testing covers 181 file(s) of 549 — 33% of the suite's coverable lines. It describes that subset — not the suite — and is not comparable with the suite-wide line figure on the same row. **The score itself is older than that scope:** it was measured over 171 file(s), before the current list was committed. Mutation runs are regenerated on their own schedule, so the percentage catches up on the next run.
- **method coverage (81.5%) sits below line coverage (92.9%)** — roughly a third of functions are never invoked, while the ones that are get exercised well. Typically components rendered but not interacted with: the untested part is event handlers, callbacks and conditional render paths.
- **The most complex code is the least branch-covered.** `app/ui/src/components/RollupMatrixView.jsx` (Function 'RollupMatrixView', cyclomatic 28, 83.9% branch), `app/ui/src/components/EntityListPage.jsx` (Function 'EntityListPage', cyclomatic 20, 70.4% branch) — each below this suite's own branch average, so the aggregate percentage overstates how well the hard parts are tested.

### PowerShell (Pester)

- **Mutation is scoped.** Mutation testing covers 152 file(s) of 169 — 94% of the suite's coverable lines, using 4 mutation operators. It describes that subset — not the suite — and is not comparable with the suite-wide line figure on the same row. **The score itself is older than that scope:** it was measured over 129 file(s), before the current list was committed. Mutation runs are regenerated on their own schedule, so the percentage catches up on the next run.
- **No branch coverage is measured.** The line figure is not comparable with the suites that report both — and for Pester it is command-based rather than true line coverage, so it is not directly comparable with the Vitest suites either.

## Browsable reports

Each suite links to a full per-file, line-by-line HTML report:

- [API (Node / Vitest — unit + contract)](../coverage/api/index.html)
- [UI (React / Vitest)](../coverage/ui/index.html)
- [PowerShell (Pester)](../coverage/powershell/index.html)

_Generated 2026-12-09 11:22 UTC from commit `c238085d`._
