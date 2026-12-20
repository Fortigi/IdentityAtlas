# UI Style Guide

The single source of truth for how the Identity Atlas UI looks and behaves. Every UI PR should follow it; parts of it are enforced in CI (see [Enforcement](#enforcement)). It exists because an audit found the UI had a healthy *token* layer but no shared *component* layer or written conventions, so the same control drifted across colours, confirmations, and dark-mode coverage.

---

## 1. Colour system — two roles

Identity Atlas uses **two** accent colours with distinct, non-overlapping jobs. Don't mix them, and don't introduce a third (no indigo / emerald / teal for primary actions).

| Role | Colour | Use for | Light | Dark |
|---|---|---|---|---|
| **Brand / identity** | Green | Logo, active nav tab, section/heading accents, the docs site | brand `#65b425`; text/links `lime-700` (`#4d7c0f`) for contrast | `lime-400` |
| **Interactive** | Blue | Primary buttons, links, toggles, selected controls, focus ring | `blue-600` (hover `blue-700`) | `blue-700` (hover `blue-600`) |

Rationale: green is who we *are* (it echoes the logo); blue is what you *click*. The brand green is bright, so use the darker `lime-700` for any green **text** on white to meet contrast — reserve `#65b425` for the logo and large/bold accents.

### Design tokens — the source of truth

Those roles are encoded as **design tokens** in [`app/ui/src/index.css`](https://github.com/Fortigi/IdentityAtlas/blob/main/app/ui/src/index.css). That file is where a colour or a type step is changed; both themes follow from it, and no component repeats a value. Each token is declared once per theme as a raw `--ia-*` custom property (`:root` = light, `.dark` = dark) and handed to Tailwind through `@theme inline`, which is what makes `bg-surface` / `text-text-muted` theme-aware without a `dark:` counterpart.

| Token | Light | Dark | Replaces |
|---|---|---|---|
| `primary` | `#2563eb` (blue-600) | `#1d4ed8` (blue-700) | `bg-blue-600 dark:bg-blue-700` |
| `primary-hover` | `#1d4ed8` (blue-700) | `#2563eb` (blue-600) | `hover:bg-blue-700 dark:hover:bg-blue-600` |
| `surface` | `#ffffff` (white) | `#1f2937` (gray-800) | `bg-white dark:bg-gray-800` |
| `surface-raised` | `#f9fafb` (gray-50) | `#374151` (gray-700) | `bg-gray-50 dark:bg-gray-700` |
| `border` | `#e5e7eb` (gray-200) | `#4b5563` (gray-600) | `border-gray-200 dark:border-gray-600` |
| `text` | `#111827` (gray-900) | `#ffffff` (white) | `text-gray-900 dark:text-white` |
| `text-muted` | `#6b7280` (gray-500) | `#9ca3af` (gray-400) | `text-gray-500 dark:text-gray-400` |
| `brand` | `#65b425` | `#a3e635` (lime-400) | the hardcoded brand green / `dark:text-lime-400` |
| `success` | `#166534` (green-800) | `#86efac` (green-300) | `text-green-700 dark:text-green-300` |
| `warning` | `#92400e` (amber-800) | `#fcd34d` (amber-300) | `text-amber-700 dark:text-amber-300` |
| `danger` | `#b91c1c` (red-700) | `#fca5a5` (red-300) | `text-red-700 dark:text-red-300` |
| `info` | `#1d4ed8` (blue-700) | `#93c5fd` (blue-300) | `text-blue-700 dark:text-blue-300` |
| `canvas` | `#f9fafb` (gray-50) | `#111827` (gray-900) | `bg-gray-50 dark:bg-gray-900` — the page behind the panels |
| `on-accent` | `#ffffff` (white) | `#ffffff` (white) | `text-white` on a filled accent (primary button, avatar initial) |
| `terminal` | `#111827` (gray-900) | `#000000` (black) | `bg-gray-900 dark:bg-black` — console output, dark in both themes |
| `terminal-text` | `#f3f4f6` (gray-100) | `#f3f4f6` (gray-100) | `text-gray-100` on a terminal pane |
| `focus-ring` | *derived from* `primary` | `#60a5fa` (blue-400) | the two `:focus-visible` hexes |

`focus-ring` is the one derived token: in light mode it is `var(--ia-primary)`, so recolouring the primary moves the focus ring with it. Dark mode deliberately does **not** derive — the dark primary (blue-700) on the dark surface measures ~2.2:1, below the 3:1 WCAG non-text minimum, where blue-400 clears it at ~5.8:1.

**Type scale.** The same block declares the font-size steps, including a `text-2xs` (11px) step for dense table and badge text that used to reach for an arbitrary `text-[11px]`. Prefer a named step over `text-[Npx]`. The **base** step is the one written as `--text-base: var(--type-base)`, with `--type-base` declared in `:root`: `@theme inline` substitutes a *value*, so a step written as a literal there compiles to a frozen number that nothing can re-point at runtime. Routing the base step through a source variable is what lets the standing proof below change the body-text size on a running app, the same way it changes a colour.

### The categorical palette — badge hues

A second family in the same file (`@theme`, below the two theme blocks) holds the hues that **identify** rather than state: risk tiers, context variant / target type / template, member kind, the analyst-curated marker, assignment-policy and review-compliance badges, the in-tab toggle pill. They cannot collapse onto `success` / `warning` / `danger` / `info` — six context templates all reading as "info" is exactly the distinction a badge hue exists to draw.

| | |
|---|---|
| Naming | `<family>-<entry>-<role>`, where role is `soft` (the tinted fill), `ink` (the label), `edge` (the outline) or `mark` (a dot / 2px rule) — the Style Guide's saturation roles |
| Both themes | each entry is **one name that follows the theme**, like the status tokens: its light step is declared in `:root` and its dark step in `.dark` (as `--cat-<name>`), so a map names `bg-tier-low-soft` once with no `dark:` twin. A tint drawn at an opacity in dark mode carries that opacity in its dark value. Only the thin `mark` colours, the same in both themes, are constants |
| Who applies it | the four maps in `app/ui/src/utils/` listed under *Domain palettes* below, plus the ten files #1906 retokenized (the `tab-*`, `principal-*`, `claim-*`, `node-*`, `restype-*`, `synclog-*`, `op-*`, `diff-*`, `how-*`, `rollup-*`, `grid-*`, `overlay-*` families). A feature file uses one of those, never a palette token straight out of `index.css` |

Guarded by `app/ui/src/__tests__/badgePalette.guard.test.js`: a class naming a token `index.css` does not declare (which Tailwind compiles to **no colour at all** — an unpainted badge and a green unit test), a declared entry nothing uses, and any raw palette tier or `dark:` twin coming back into one of the files that paint from the palette. The browser half — that Tailwind really generated those utilities, and that moving a token repaints the badge — is `app/ui/e2e/badge-palette.spec.js`.

**Guarded by `app/ui/src/__tests__/designTokens.guard.test.js`:** every token exists in both themes and resolves to a literal colour, every token is exposed through `@theme inline`, the light focus ring still *references* `primary` instead of repeating its hex, the dark focus ring still clears 3:1, and every status token clears 4.5:1 on its own 10% tint over `surface` and `surface-raised` in both themes — the `<Badge>` / status-pill recipe (`bg-success/10 text-success`). That last rule is why light `success` and `warning` are the 800 step: at 700 they measure 4.38:1 on the tint.

### The painted-in-code palette — colours set as values

A third family, `--viz-*`, in the same `:root` / `.dark` blocks. Most of the UI paints from a class, and a class resolves its token by itself. These places cannot: a chart line, a graph edge, a matrix swatch or an Excel fill is set as a **value** — an SVG `stroke=` / `fill=` / `stopColor=` presentation attribute, a `style={{ … }}` colour, a series handed to `TimeSeriesChart`. A presentation attribute does not resolve `var()` (that syntax is only valid in a CSS property value) and an `.xlsx` has no CSS at all, so those need the token's literal value.

| | |
|---|---|
| What is in it | the matrix cell badges, the access-package column colours, the tag picker swatches, the chart grid / axis / series colours, the access graph's relation lines, the dashboard brain graph and the entity relationship graph |
| Both themes | an entry with a dark step declares it in `.dark` like any other token; an entry absent from `.dark` is the same colour in both themes (the brain graph's node body, the matrix badges) |
| How to read it | `useThemeTokens()` in a component, `readThemeTokens(isDark)` / `themeToken(isDark, name)` outside one (the Excel export, `getAccessPackageColor`) — both in `app/ui/src/utils/themeTokens.js`. Never write a hex |
| Why a read and not a `var()` | see above. Where the colour genuinely goes into a CSS property (a risk bar's `backgroundColor`), referencing `var(--cat-tier-…-bar)` is still the lighter answer |

That module needs `index.css`'s values even where the cascade cannot be read, because jsdom resolves no custom properties and every component test would otherwise paint `undefined`. It gets them by **parsing `index.css` itself** (`import … from '../index.css?raw'`, through `utils/cssTokens.js`, the same parser the guards use), so there is no second copy: changing a chart colour is one edit to `index.css`. The parsed map includes the `surface` token the tag-pill tints are mixed against — which is what retired the slice-1 `_DARK_SURFACE` guard: `utils/colors.js` no longer keeps a copy of the dark surface, it reads the token.

A **hex colour literal** anywhere under `app/ui/src/**` (outside that module and the test tree) fails the raw-palette ratchet — its `hexFiles` baseline is empty. See § The raw-palette gate.

### The proof — a style change really is one file

The tokens are only worth having if a change to one of them reaches the screen.
`app/ui/e2e/design-token-proof.spec.js` (#1906, closing #1882) asserts that on
the **running app**, on every PR that touches `app/ui/**`, and it is the
standing answer to "is this still true?" rather than a one-off check.

How it works. `@theme inline` substitutes a *value*, so `bg-primary` compiles to
`background-color: var(--ia-primary)` — the per-theme source property `index.css`
declares under `:root` / `.dark`. The proof re-points that source property as an
inline style on `<html>`, which outranks both selectors, so one mechanism serves
light and dark. It uses sentinel values no real step resolves to
(`rgb(1, 2, 3)`, `17.5px`), so a pass cannot be a coincidence, and each flip runs
in its own browser context, so no assertion can inherit a previous one.

| What it flips | What must follow |
|---|---|
| `--ia-primary` | the primary button on every covered screen, light and dark |
| `--ia-surface` (dark) | the surface panel on every covered screen |
| `--type-base` | body text on every covered screen, light and dark |
| `--ia-info` | the sorted-column arrow of every sortable table header |

It also asserts the single-renderer property behind the table header: on a
covered screen, **every** `<th aria-sort>` carries `data-ui="table-header"`, the
marker `components/ui/TableHeader.jsx` emits. A page that drew its own sortable
header shows up as the difference between those two counts — which is what makes
"editing `TableHeader.jsx` changes every header" a measured claim.

**Which screens, and how to add one.** The covered set is pinned in
[`app/ui/e2e/tokenProof.screens.js`](https://github.com/Fortigi/IdentityAtlas/blob/main/app/ui/e2e/tokenProof.screens.js):
one entry per page, each naming — per criterion — either the element to measure
or `exempt: '<reason>'`. A screen that genuinely has no primary button (a
populated dashboard does not) is listed with its reason and reported in the test
output, rather than failing. `app/ui/src/__tests__/tokenProof.screens.guard.test.js`
asserts the registry holds exactly the keys of `src/pageRegistry.jsx` plus the
two screens `App.jsx` owns (`matrix`, `user-detail`), so **adding a page fails CI
until it is classified**. Add the key, name its locators or say why it has none.

**The one-time demonstration.** Recolouring the primary — the change #1857 made
to the crawler wizards — is one declaration in `index.css`:

```
- --ia-primary: #2563eb;          /* blue-600 */
+ --ia-primary: #7c3aed;          /* violet-600 */
```

`git diff --stat` reports `app/ui/src/index.css | 1 file changed`, and the only
line that moves in the built stylesheet is that declaration: every rule that
paints a primary — the wizards' `buttonClass('primary', 'lg')` among them — reads
`var(--ia-primary)` rather than a copy of the value.

### Visual baselines

`app/ui/e2e/screenshots/` holds 14 `toHaveScreenshot` baselines — 7 pages × light/dark — that prove a refactor changed nothing visible. They are rendered in the official Playwright image, tagged after the lockfile's `@playwright/test` version, which is also the **only** place they may be regenerated:

```bash
cd app/ui
npm run test:screenshots              # compare
npm run test:screenshots -- --runs 2  # two consecutive runs: the stability proof
npm run test:screenshots:update       # regenerate
```

Regenerate only when a change is *meant* to be visible, and review the PNG diff. A baseline is only evidence about a refactor if it predates it: `__screenshots__/provenance.json` records which build each set was captured from, and the design-token set was captured from `main` before the tokens landed. See [`app/ui/e2e/screenshots/README.md`](https://github.com/Fortigi/IdentityAtlas/blob/main/app/ui/e2e/screenshots/README.md) for what else is pinned and why, and [Design Tokens Slice 1: Acceptance Evidence](../ux/design-tokens-slice-1-acceptance.md) for the measured result.

### Status colours (semantic — keep consistent)
| Meaning | Classes |
|---|---|
| Success | `bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300` |
| Warning | `bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300` |
| Danger | `bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300` |
| Info | `bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300` |

### Domain palettes (don't re-invent — import these)
The four class-string maps paint from the categorical palette above; the colour itself is changed in `index.css`.
- `utils/tierStyles.js` — risk-tier styles (the reference for a complete light+dark entry).
- `utils/accessPackageStyles.js` — assignment-policy and review-compliance badges.
- `utils/contextStyles.js` — context variant / target / template / member-kind badges.
- `utils/pillStyles.js` — the in-tab toggle pill.
- `utils/colors.js` — the inline hexes: `TYPE_COLORS` (membership-type badges D/I/E), `AP_COLORS`/`AP_COLORS_DARK` + `getAccessPackageColor`, `TAG_COLORS`. Colours set in code rather than in a class string; they move onto tokens in #1905.

Ten more files hold colour without being style maps — the detail-tab glyphs (`App.helpers.js`), the resource-type and sync-log pills, the timeline operation badges, the snapshot-diff tints, the access-graph node and holdings chips, the roll-up grid, the timeline moment dots and the page dim (`components/ui/overlayStyles.js`). #1906 moved all of them onto the `--cat-*` families too; `badgePalette.guard.test.js` holds every one of them to the same two rules as the four maps.
- `utils/claimKindStyles.js` — the interview-claim marks; `utils/principalTypeStyles.js` — the principal-type pills. Both moved onto the categorical palette in #1906, so they carry no raw tier and no `dark:` twin either.

### Saturation: match the fill to the shape
The app reads as *soft* — badges are `bg-{color}-50/100`, the data-viz pastels in `AP_COLORS` sit around the 200 tier. Pick saturation by **how much area the colour covers**, not by hue:
- **Solid fills** — progress/ratio bars, chips, swatches, graph nodes, large blocks → **soft pastel tier (200–300)**. A saturated 500/600-tier block reads as "hard" next to everything else.
- **Thin marks** — chart lines, 1–2px borders, small icons, coloured **text** → keep the **saturated tier (500+ / 700 for text)**; they're too small to register otherwise.

The same hue therefore often needs *two* tokens — don't reuse a chart-line colour as a bar fill. (This was the "hard governed/non-governed bar" and "bright entity-graph nodes" bug: `MatrixScopePanel` now splits `GOV_LINE` from `GOV_BAR`, and the `EntityGraph` node gradients end soft.)

---

## 2. Dark mode (hard rule)

**Every component ships dark mode from the start** — no cleanup pass later.

- Every colour utility needs a `dark:` counterpart: `bg-white dark:bg-gray-800`, `text-gray-900 dark:text-white`, `border-gray-200 dark:border-gray-700`.
- Style **maps/constants** (badge colour objects) paint from theme-aware tokens, so an entry is one class per property and never needs a `dark:` twin. A new badge colour is a `--cat-*` pair in `index.css` (`:root` and `.dark`); `unthemedColours()` in `e2e/designTokens.js` is the check the map tests use (see `contextStyles.test.js`).
- **Inline hex** (`style={{ color: '#…' }}`) is not theme-aware — avoid it for text; if unavoidable, switch on `useIsDark()`.

## 3. Accessibility (WCAG 2.1 AA)

- **Contrast:** coloured text on white uses the **700–800** tier (mid-tone 300–500 fail). Enforced by `local/no-low-contrast-text`.
- **Real controls:** anything clickable is a `<button>`/`<a>` — never `<div onClick>` (no keyboard/role). Icon-only buttons need `aria-label`.
- **Forms:** associate every `<label>` with its input (`htmlFor` + `id`), ideally via the shared `Field`.
- **Focus & motion:** a global `:focus-visible` ring (painted from the `focus-ring` token) and `prefers-reduced-motion` support live in `index.css`; don't strip focus outlines. A skip-to-content link is in `App.jsx`.

## 4. Components & interaction patterns

- **Reuse before creating** (repo rule): search for an existing component/util first; 3+ copies of the same markup is a mandatory extraction. The shared set lives in **`app/ui/src/components/ui/`** — `Button`, `TableHeader`, `Badge`, `Card`, `Chip`, `Notice`, `Modal`, `Field`, `Checkbox`, `Radio`, `ErrorBox`, all built on the tokens above. `DetailSection.jsx` and `EmptyState.jsx` still live beside their features.
- **`className` on a shared component is layout only** — margin, width, alignment. A colour passed in reopens the sprawl `components/ui/` closes; `src/__tests__/uiComponentTokens.test.js` fails on a raw palette class in that folder, and the ESLint rule follows in #1895.
- **No native dialogs.** Never use `window.confirm` / `alert` / `prompt` — they're unstyled, not dark-mode aware, and untestable. Use an in-app confirm/toast. Enforced by `local/no-native-dialogs`.
- **Feedback:** prefer inline messages / a toast over blocking dialogs. Loading/empty/error states should be explicit and, for empty states, offer a next step (`EmptyState` with a CTA).
- **Buttons:** `components/ui/Button.jsx`, with the recipe in `components/ui/buttonStyles.js` — **that file is the list of variants and sizes**, each with a comment saying which role it is for; read it rather than reproducing the set here. One primary style (blue); don't hand-roll new colour/size combos. A role the scale genuinely does not cover is a new entry there, documented, never a class string in a feature file.
- **Delete buttons:** `<Button variant="danger">` from `components/ui/Button.jsx` — the word "Delete" (not an icon) in red on a red outline, `ariaLabel` naming what it deletes; `size="md"` beside toolbar buttons. It always opens the in-app `dialog.confirm({ danger: true })` before anything is deleted. (A tag pill's × and a red item in a ⋯ menu are the two established exceptions.)
- **Sortable table headers:** `components/ui/TableHeader.jsx` — a `<button>` inside the `<th>` (Tab + Enter/Space), `aria-sort` on the `<th>`, an `info`-token ▲/▼ on the sorted column and a muted ▲ on the others. Never put `onClick` on the `<th>` itself.
- **Checkboxes and radios:** `components/ui/Checkbox.jsx` and `Radio.jsx` — a `<label>` wrapping the **native** input, so the control keeps its semantics and keyboard behaviour and always has an accessible name. The glyph is themed with `accent-primary` (`accent-color` paints the native tick in both themes from the one token), so there is no custom-drawn SVG control. Both are thin wrappers over `components/ui/ToggleControl.jsx`, which holds that markup and the size steps once; call the two by name, not it.
- **Don't hand-roll a control.** A native `<button>` / `<input>` / `<select>` / `<textarea>` that carries its own skin in `className` is a fork of the recipe, and `local/no-handrolled-controls` fails it — see § The controls gate. When a control genuinely needs a `ref` or ARIA props the component does not take, keep the native element and apply `buttonClass()` / `inputClass()` to it.

## 5. Terminology (glossary)

Use the left column in all user-facing text. Banned terms are enforced by `local/no-legacy-jargon`.

| Use this | Not this | Notes |
|---|---|---|
| **Business Role** | "Access Package" (as a separate thing) | Same concept; "Access Package" is the Entra source name — gloss once if needed |
| **Governed / Non-governed** | **SOLL / IST** | German governance jargon — never in the UI |
| **Context** | "OU" / "Org Unit" | Contexts replaced OrgUnits in v6 |
| **Users** | bare "Principal" in UI chrome | "Principal" is the data-model term; gloss it when shown |
| **Resource** | "Group" (in icons/types) | Groups are one kind of resource |
| Membership types | unlabelled letters | D Direct · I Indirect · E Eligible — the only three (always provide the matrix legend). Ownership is a D on its own ownership row; governed access shows as the business role's colour, not a letter |

## 6. Typography & spacing

- Prefer the type scale declared in `index.css` (`text-2xs/xs/sm/base/lg`) over arbitrary `text-[Npx]` values — `text-2xs` is the named 11px step.
- Buttons: don't write the padding — pick the size step that names the role (`toolbar` is the `px-3 py-1.5` page/panel action, `lg` the `px-4 py-2` wizard step; see `buttonStyles.js`). Cards: `<Card>`, which is `rounded-lg p-4` on the surface/border tokens above.

---

## Enforcement

CI runs these on every PR (the `Lint: ESLint` + `PR Hygiene` checks in [the PR pipeline](../architecture/branching-strategy.md)):

| Rule | Level | Catches |
|---|---|---|
| `local/no-low-contrast-text` | error | bare light-mode `text-{color}-300/400` |
| `local/no-native-dialogs` | error | `confirm()` / `alert()` / `prompt()` |
| `local/no-legacy-jargon` | error | "SOLL", "IST", "Org Unit", "Start-FGSync" in UI strings |
| `local/no-raw-palette` | error | a raw Tailwind palette class (`bg-blue-600`, `dark:text-gray-400`, and the literal `bg-white` / `text-black`) or a one-off arbitrary value for colour, font size or spacing (`bg-[#333]`, `text-[11px]`, `p-[3px]`) in any class string under `app/ui/src/`. It replaced `local/no-off-palette-action`, which only caught off-palette action buttons |
| **Raw-palette ratchet** | error | the same two things, counted per file across **both** `app/ui/src/**` and `tools/crawlers/**`, against the baseline in `.ci/ui-palette-baseline.json`, which is now **empty** — see below |
| **Hex-literal check** | error | a hex colour written into a value (`stroke="#65a30d"`, `{ color: '#fff' }`) anywhere under `app/ui/src/**`. Part of the same ratchet, baseline **zero** — declare it in the `--viz-*` block and read it through `utils/themeTokens.js` |
| `paletteBaseline.guard.test.js` | error | a file put back into `.ci/ui-palette-baseline.json`. The baseline is empty since #1906, and an entry would both re-open the debt and switch `local/no-raw-palette` off for that file |
| `tokenProof.screens.guard.test.js` | error | a page added to `pageRegistry.jsx` that `e2e/tokenProof.screens.js` does not classify, or an exemption with no reason — what keeps the token proof below from going stale |
| `designTokens.guard.test.js` | error | a design token missing from a theme, not exposed to Tailwind, or a light focus ring that stopped deriving from `primary` |
| `themeTokens.guard.test.js` | error | `utils/themeTokens.js` resolving a `--viz-*` token differently from `index.css` (per theme, per token), handing out a `var()` an SVG attribute cannot resolve, or reading the live cascade for the wrong theme mid-toggle |
| `badgePalette.guard.test.js` | error | a file naming a categorical-palette token `index.css` does not declare, a declared entry nothing uses, or a raw palette tier / `dark:` twin back in one of the files that paint from the palette |
| `local/no-handrolled-controls` | error | a native `<button>` / `<input>` / `<select>` / `<textarea>` under `app/ui/src/` carrying its own **skin** in `className` — a token paint, a font-size step, padding, a corner, a shadow, a `font-*` weight or a bare border/ring width. Points at `<Button>` / `<Checkbox>` / `<Radio>` / `<Select>` / `<Field>`, or at `buttonClass()` / `inputClass()` on the native element — see below |
| **Controls ratchet** | error | the same thing, counted per file across **both** `app/ui/src/**` and `tools/crawlers/**`, against `.ci/ui-controls-baseline.json` — the existing controls, recorded rather than migrated |
| `uiComponentTokens.test.js` | error | a palette tier anywhere in `components/ui/` — one step stricter than the lint rule, which allowlists that folder |
| **PR Hygiene** | error | a UI/source change with no test, or no `changes/` changelog fragment |

### The raw-palette gate — two mechanisms, one matcher

New code must paint from the tokens. Existing debt (≈12k class occurrences across
385 files when the gate landed) was tolerated per file and could only shrink. It
is **gone**: #1906 migrated the last 316 classes in 14 files, so
`.ci/ui-palette-baseline.json` holds `"files": {}` and grandfathers nothing.
`app/ui/src/__tests__/paletteBaseline.guard.test.js` fails CI if an entry comes
back — the fix for a violation is the file, not the baseline.

**The lint rule** (`app/ui/eslint-rules/no-raw-palette.js`) checks every string
literal and template part, not only `className` attributes — class strings are
routinely held in a constant or a style map, and checking only the attribute
would leave "move the string into a constant" as a free dodge. It is **off** for
two sets of files:

- the **allowlist**, the files whose job is to hold colour — `components/ui/**`,
  `index.css`, `utils/colors.js`, `tierStyles.js`, `contextStyles.js`,
  `accessPackageStyles.js`, `pillStyles.js`, and any `*.styles.js` / `*Styles.js`.
  The four badge maps left the baseline in #1904 and are token-only now, so what
  keeps a tier from coming back into them is `badgePalette.guard.test.js`, not
  this rule;
- every file listed in **`.ci/ui-palette-baseline.json`** — today, none. The
  exemption is *derived* from that baseline in `eslint.config.js` rather than
  hand-kept, so there is one list of grandfathered files, and when a file
  reaches 0 it leaves the baseline and the rule starts enforcing it
  automatically. That is how the 14 files #1906 migrated came under the rule.

**The ratchet** (`tools/palette/ratchet.py`) is the enforcement for
`tools/crawlers/**`, which lies outside app/ui's ESLint base path, and for the
grandfathered files. It belongs in the `static-gates` job of the PR pipeline,
next to the file-length ratchet (run its pytest suite first, then the gate, the
way that step does). Unlike the file-length ratchet it matches **exactly**, so
the baseline cannot go stale:

| Measured vs. baseline | Result |
|---|---|
| more | fail, naming the file — new violations |
| fewer | fail as stale — lower the baseline in the same PR |
| equal | pass |
| 0 | the file leaves the baseline; the lint rule takes over |

It counts a **third** thing under the same rule: hex colour literals, in the `hexFiles` section of the same baseline, over `app/ui/src/**` only. That baseline is **empty** — #1905 moved every one of them into the `--viz-*` block — so any hex literal in a component fails, naming the file. It has no ESLint half on purpose: the lint rule is allowlisted in exactly the files that most need the check (holding colour is their job) and it lints the test tree, where a hex is legitimate fixture data. `app/ui/src/utils/themeTokens.js`, which commits `index.css`'s values for jsdom, is the one exemption.

```bash
python3 tools/palette/ratchet.py            # check (what CI runs)
python3 tools/palette/ratchet.py --update   # after a cleanup: lower / drop entries
```

`--update` only ever improves an entry. Raising one, or grandfathering a file
that had none, needs `--update --allow-increase` and prints every file accepted.

The rule is JS and the ratchet is pinned Python, so neither can import the
other's matcher. **`tools/palette/matcher-cases.json`** is the shared fixture
both are tested against (`app/ui/eslint-rules/no-raw-palette.test.js` and
`tools/palette/test_ratchet.py`), so a matcher that drifts fails CI naming that
fixture. Change what counts there first, then make both sides agree.

Layout brackets — `grid-cols-[auto_1fr]`, `w-[320px]`, `max-h-[40vh]`,
`inset-[2px]`, `z-[60]`, `calc(…)` — deliberately do **not** count: they mostly
have no token equivalent.

### The controls gate — two mechanisms, one matcher

The palette gate stops a raw tier coming back; it does not stop a control
rebuilt *from the tokens*. `<button className="bg-primary text-on-accent px-3
py-1 rounded">` passes every colour check and still forks the button recipe, so
the next design change has to find every copy. #2016 closes that, in the same
shape as the palette gate.

**What counts as a skin.** A `className` is a skin as soon as one class paints
or sizes the control itself: a **design-token paint** (`bg-primary`,
`text-text-muted`, `border-border`, `accent-primary`), a **font-size step**
(`text-sm`, `text-2xs`), **padding**, a **corner**, a **shadow**, a `font-*`
weight or family, a bare **border / ring width** — plus everything
`local/no-raw-palette` counts (a raw tier is a skin too). The token names and
size steps are *derived* from `index.css` through `utils/cssTokens.js`, so
adding a token never needs a rule edit.

**What deliberately does not.** Margin, width/height, flex/grid/position,
`gap-*`, text alignment, `truncate`, `outline-none`, `sr-only` and the layout
brackets. A menu row (`<button className="flex w-full items-center gap-2">`), a
`<input className="w-full" />` and a bare `<input type="checkbox" />` are forks
of nothing, and a rule that flagged them would only teach people to silence it.

**The sanctioned route passes by construction.** Only the *static* parts of
`className` are read, so `className={buttonClass('secondary', 'sm')}` — a call
— contributes nothing and the element is clean. That is how a control that needs
a `ref` or ARIA props `<Button>` does not take stays legal. The accepted blind
spot is the mirror image: a token-built class string held in a constant
(`<button className={CLS}>`) is invisible to the rule, and reviewer judgement
covers it.

| | |
|---|---|
| The rule | `app/ui/eslint-rules/no-handrolled-controls.js`, on for `src/**`. **Off** for `components/ui/**` and `components/inputs/**` (`Select` / `Combobox` *are* the shared recipe for a native select / input) and for every file in the baseline, derived the same way the palette debt is |
| The ratchet | `tools/palette/controls_ratchet.py`, the only gate for `tools/crawlers/**` and the gate for the grandfathered files. It skips the same two recipe folders (its own test is the guard that the two lists stay in step). Same exact-match table as the palette ratchet above: more fails, fewer fails as stale, 0 leaves the baseline |
| Checkbox and radio | in scope, and pointed at the shared `<Checkbox>` / `<Radio>` — a `<label>` wrapping the native input, themed with `accent-primary`. `range`, `file` and `color` inputs are exempt in v1: no shared component covers them yet |
| Both sides | the rule reads the JSX AST, the ratchet walks the source text (regex alone cannot find the end of a tag — `onClick={() => a > b}` contains the `>`). **`tools/palette/control-cases.json`** is the shared fixture both are tested against, so a divergence fails CI naming it |

```bash
python3 tools/palette/controls_ratchet.py            # check (what CI runs)
python3 tools/palette/controls_ratchet.py --update   # after a cleanup: lower / drop entries
```

Raising an entry needs `--update --allow-increase`, and #2017's baseline-loosening
check reports it on the PR (`.ci/ui-controls-baseline.json` is registered there as
a ceiling).

**CI wiring — one step, added by a maintainer.** The ESLint half needs no
workflow change (the `lint-js` job already runs `npm run lint` for `app/ui`, and
the path filter already watches `app/ui/eslint-rules/**`). The ratchet half is a
step in the `static-gates` job of `.github/workflows/pr.yml`, after the
`Raw-palette ratchet` step and shaped exactly like it — the build that added this
gate had no `workflows` permission, so it ships everything else and a maintainer
commits the step to the PR branch before merge:

```yaml
      # ── Hand-rolled controls ratchet (scope: code) ─────────────────────────
      # Shrink-only baseline of skin-classed native controls
      # (.ci/ui-controls-baseline.json). The only CI guard for the crawler
      # wizards and for the app/ui files ESLint's
      # local/no-handrolled-controls exempts as debt.
      - name: 'Controls ratchet'
        id: controls
        if: always() && (env.ALL == 'true' || needs.filter.outputs.code == 'true')
        continue-on-error: true
        run: |
          python3 -m pytest tools/palette/test_controls_ratchet.py -q
          python3 tools/palette/controls_ratchet.py
```

plus `Controls=${{ steps.controls.outcome }}` in the Verdict step's `OUTCOMES`
block, after the Raw-palette line, and the header comment's step count bumped by
one. Delete this note once the step is on `main`.

**Warnings fail CI too.** Both `npm run lint` scripts (UI and API) run with `--max-warnings 0`, so a rule set to `warn` blocks a PR exactly like an `error` does — there is no "yellow but green" state. A warning gets fixed, or — where a human has checked that the rule is wrong for that line — suppressed with `// eslint-disable-next-line <rule> -- <why it is safe>`. A suppression that stops matching anything is itself reported, so it can't outlive the code it was written for.
