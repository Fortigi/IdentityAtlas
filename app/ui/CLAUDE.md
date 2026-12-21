# React UI — Coding Guide

## Dark Mode

The UI supports a light/dark theme toggle via Tailwind v4's class-based dark mode.

**How it works:**
- `index.css` declares `@custom-variant dark (&:is(.dark, .dark *))` — the `dark` class on `<html>` activates all `dark:` variants.
- `src/hooks/useTheme.js` — three-state machine (`'light' | 'auto' | 'dark'`); `'auto'` follows the OS via `matchMedia('(prefers-color-scheme: dark)')`; persists to `localStorage.themeMode`.
- `src/contexts/ThemeContext.jsx` — `ThemeContext` / `useIsDark()` / `useThemeMode()` / `useThemeTokens()` hooks for components that need the theme at runtime (a colour set as a value rather than a class).
- The three-button segmented control (Light / Auto / Dark) lives in `App.jsx`'s top-right settings dropdown.

**Rule: every new UI component must include dark mode from the start.** No cleanup pass — new code ships complete.

**Rule: all light-theme colors must meet WCAG 2.0 AA contrast.** Any hardcoded color used as text, icon, or border on a light background must achieve ≥4.5:1 contrast ratio against that background (≥3:1 for large text ≥18pt / bold ≥14pt). Use Tailwind 700–800 tier values for colored text on white — mid-tone 400–500 values consistently fail. Check new color constants with a contrast tool before committing. The `TAG_COLORS` array in `src/utils/colors.js` is the reference example of compliant values. For a pill/chip whose colour comes from **data** (a tag or category hex you don't control), don't hand-roll `{ backgroundColor: color + '20', color }` — that draws the raw colour as text and fails contrast (badly in dark mode). Use `tagPillStyle(hex, useIsDark())` from `utils/colors.js`, which tints the background and nudges the text to clear AA for the active theme.

**Enforced by lint:** The ESLint rule `local/no-low-contrast-text` (defined in `eslint-rules/no-low-contrast-text.js`) flags any bare (light-mode) Tailwind `text-{color}-300` or `text-{color}-400` class in JSX `className` attributes and blocks the build. Fix by raising to `-600` and pairing with a `dark:` override:
``jsx
// ✗ FAILS lint (and WCAG)
className="text-gray-400 dark:text-gray-500"

// ✓ Passes lint
className="text-gray-600 dark:text-gray-400"
``
Exception: shades 100–200 are not flagged because they are routinely used as near-white text on dark/colored button backgrounds (`bg-gray-900 text-gray-100`). Use them only in that context.

**Rule: a colour set in CODE names a token too — never a hex.** A chart line, a graph edge, a matrix swatch or an Excel fill is set as a *value*, so no class resolves it: an SVG `stroke=` / `fill=` / `stopColor=` is a presentation attribute and does not resolve `var()`, and an `.xlsx` has no CSS. Those colours are declared in `index.css` as `--viz-*` and read back through `src/utils/themeTokens.js` — `useThemeTokens()` in a component, `readThemeTokens(isDark)` / `themeToken(isDark, name)` outside one (the Excel export, `getAccessPackageColor`). An entry with a dark step declares it in `.dark`; one without is the same colour in both themes. The module also commits `index.css`'s values, because jsdom resolves no custom property — `src/__tests__/themeTokens.guard.test.js` fails when the two drift, per theme and per token. Where the colour genuinely lands in a CSS property (a risk bar's `backgroundColor`) a plain `var(--cat-tier-…-bar)` is still lighter; see `utils/tierStyles.js`. **Enforced:** the raw-palette ratchet counts hex colour literals under `app/ui/src/**` with a baseline of **zero**, so a new one fails CI naming the file (#1905).

**Rule: new code paints from the design tokens, not from the palette.** The ESLint rule `local/no-raw-palette` (in `eslint-rules/no-raw-palette.js`) blocks any raw Tailwind palette class (`bg-blue-600`, `dark:text-gray-400`, and the literal `bg-white` / `text-black`) and any one-off arbitrary value for colour, font size or spacing (`bg-[#333]`, `text-[11px]`, `p-[3px]`) in a class string under `src/`. Use `bg-surface` / `bg-surface-raised` / `border-border` / `text-text` / `text-text-muted` / `bg-primary` / `text-danger` / `text-2xs` — the full list is in `src/index.css` — or build the screen from `components/ui/`. Layout brackets (`grid-cols-[auto_1fr]`, `w-[320px]`, `max-h-[40vh]`) are fine.

The rule is **off** for the files whose job is to hold colour (`components/ui/**`, `index.css`, `utils/colors.js`, the `*Styles.js` / `*.styles.js` style maps) and for every file listed in `.ci/ui-palette-baseline.json` — **which is now empty.** #1906 migrated the last 316 raw classes (14 files) onto the design tokens, so nothing is grandfathered and `src/__tests__/paletteBaseline.guard.test.js` fails CI if an entry comes back: fix the file, don't re-add it to the baseline. `tools/palette/ratchet.py` still gates `app/ui/src/**` **and** `tools/crawlers/**` (the wizards are outside this package's ESLint base path, so the ratchet is their only gate) and matches exactly, so a stale baseline fails too (`python3 tools/palette/ratchet.py --update` after a cleanup). See [`docs/contributing/style-guide.md`](../../docs/contributing/style-guide.md) § Enforcement. The "Common patterns" below are the pre-token recipes those tokens replace; prefer the token.

**Rule: a button, a field, a checkbox or a radio comes from `components/ui/`, not from a native element you style yourself.** The ESLint rule `local/no-handrolled-controls` (in `eslint-rules/no-handrolled-controls.js`) blocks a native `<button>` / `<input>` / `<select>` / `<textarea>` under `src/` that carries its own **skin** in `className` — a design-token paint (`bg-primary`, `text-text-muted`, `accent-primary`), a font-size step, padding, a corner, a shadow, a `font-*` weight or a bare border/ring width, plus anything `local/no-raw-palette` already counts. Use `<Button>`, `<Checkbox>`, `<Radio>`, `<Select>` / `<Field>`, or — when the call site needs a `ref` or ARIA props those don't take — apply `buttonClass()` / `inputClass()` to the native element, which is the sanctioned route and passes. **Layout-only is never flagged**: a menu row (`className="flex w-full items-center gap-2"`), `className="w-full"`, margins, `gap-*`, `truncate` and `outline-none` all pass, and so does a bare `<input type="checkbox" />`. `range` / `file` / `color` inputs are exempt in v1 (no shared component covers them yet).

The rule is **off** for the two folders that *are* the recipe (`components/ui/**`, `components/inputs/**`) and for every file listed in `.ci/ui-controls-baseline.json` — the existing controls, recorded rather than migrated. `tools/palette/controls_ratchet.py` gates `app/ui/src/**` **and** `tools/crawlers/**` (the wizards are outside this package's ESLint base path, so the ratchet is their only gate) and matches exactly, so cleaning a file up means lowering its entry in the same PR (`python3 tools/palette/controls_ratchet.py --update`); a file that reaches 0 leaves the baseline and the lint rule takes over. `tools/palette/control-cases.json` is the fixture both sides are tested against. See [`docs/contributing/style-guide.md`](../../docs/contributing/style-guide.md) § The controls gate.

**Rule: every interactive control needs an accessible name — a placeholder is not a label.** Search/filter boxes and other inputs must carry a real `<label>` (associated via `htmlFor`/`id`) or an `aria-label`; `placeholder=` alone leaves the field unlabelled for screen readers (and disappears once the user types). Test by querying the field by role + name — `getByRole('textbox', { name: /…/ })` — not by placeholder, so a dropped label fails the test.

**Common patterns:**
``jsx
// Container cards
className="bg-white border border-gray-200 dark:bg-gray-800 dark:border-gray-700"

// Body text
className="text-gray-900 dark:text-white"          // headings
className="text-gray-500 dark:text-gray-400"       // secondary text

// Form inputs
className="border border-gray-200 bg-white dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-500"

// Table headers / dividers
className="bg-gray-50 dark:bg-gray-700/50"
className="divide-y dark:divide-gray-700"

// Status badges
className="bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300"
className="bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300"
className="bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
className="bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300"

// Secondary buttons
className="bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300"

// A colour set as a VALUE (SVG stroke=/fill=, style={{…}}, a chart series) —
// name a --viz-* token and read it through useThemeTokens(). Never a hex.
const tokens = useThemeTokens();
<path stroke={tokens['--viz-brain-edge']} />
``

## Icons

Use **inline SVG** for UI icons (heroicons-outline geometry, drawn with `currentColor` so they follow the surrounding text colour in both themes), not emoji or unicode pictographs. Emoji render inconsistently across platforms/fonts and ignore the theme colour. The Admin section headers use the shared set in `components/admin/adminIcons.jsx` as the reference — extend or mirror that pattern rather than dropping an emoji into a label. Semantic status glyphs already established in the Style Guide (e.g. the Stepper `✓`, a close `✕`) are the deliberate exception.

## Import path aliases

All cross-directory imports inside `src/` **must** use the `@ui/` alias rather than relative `'../'` traversal. Same-folder imports (`'./'`) are fine.

| Alias | Resolves to | Use for |
|-------|------------|---------|
| `@ui/X` | `app/ui/src/X` | Anything in `src/` referenced from within `src/` or from `tools/crawlers/` |
| `@crawlers/X` | `tools/crawlers/X` | Crawler plugins referenced from within `tools/crawlers/` |

``js
// ✓ Correct — use @ui/ alias
import { useAuth } from '@ui/auth/AuthGate';
import { formatDate } from '@ui/utils/formatters';
import Stepper from '@ui/components/Stepper';

// ✗ Wrong — relative traversal
import { useAuth } from '../../auth/AuthGate';
import { formatDate } from '../../../app/ui/src/utils/formatters';
``

**Enforcement:** The ESLint rule `local/no-relative-package-imports` (in `eslint-rules/no-relative-package-imports.js`) blocks `'../'` imports in `src/**` at lint time. The Vitest test `src/__tests__/import-conventions.test.js` enforces the same at test time — it also covers crawler wizard files under `tools/crawlers/`.

**Editor support:** `jsconfig.json` at the repo root maps both aliases so VS Code / WebStorm resolve them without errors.

**`import.meta.glob` exception:** Vite's `import.meta.glob()` calls in `CrawlersPage.jsx` still use relative paths (`../../../../tools/crawlers/*/...`) because glob key lookup depends on the literal string matching. Do not change these.

**Testability note:** because `CrawlersPage.jsx` *eagerly* imports every crawler's `Summary.jsx` via that glob, importing anything from `CrawlersPage.jsx` into a jsdom test fails (`react/jsx-dev-runtime` won't resolve for the `tools/crawlers/` files under vitest). So a component that lives inside `CrawlersPage.jsx` **can't be `renderWithProviders`-mounted** — extract it to its own file first (as `JobPhasesModal.jsx` was), then import that file in the test.

## No Duplicate Code

Before writing any utility function, helper, constant, or component — **search first**. If equivalent logic already exists, use or extend it. Only create something new when nothing suitable exists.

**Known shared utilities in `src/utils/` and `src/hooks/`:**
- `utils/formatters.js` — `formatDate`, `formatDateOnly`, `formatDurationSeconds`, `formatDurationMs`, `formatRelativeTime`, `formatCompactNumber`, `formatBytes` (B…TB — the one byte-size formatter), `formatValue`, `computeHistoryDiffs`, `friendlyLabel`
- `utils/colors.js` — `TAG_COLORS`, `NEW_TAG_COLOR`, AP color palettes, `getAccessPackageColor`, `TYPE_COLORS`, `MANAGED_BG_FALLBACK`, `SERIES_TOKENS` (the trend-chart series palette the Dashboard and the matrix Scope panel share), `tagPillStyle(hex, isDark)` (contrast-safe inline styles for a tag pill built from arbitrary hex — use this instead of `color + '20'`), `contrastRatio(a, b)` (WCAG ratio between two `{r,g,b}` colors). Every value in it names a `--viz-*` token in `index.css`; nothing here is a hex
- `utils/themeTokens.js` — the painted-in-code palette (#1905): `readThemeTokens(isDark)`, `themeToken(isDark, name)`, `refreshThemeTokens(isDark)` and the `THEME_TOKENS` fallback, parsed from `index.css` itself (`?raw`, via `utils/cssTokens.js`) so the colours are written once. The one place `index.css`'s `--viz-*` colours are read back as literals, for the places `var()` cannot reach. Components use `useThemeTokens()` from `contexts/ThemeContext.jsx` instead, which takes the already-resolved map off the context
- `utils/accessPackageStyles.js` — `ASSIGNMENT_TYPE_STYLES` and `COMPLIANCE_STYLES` badge classes
- `utils/attributeEntries.js` — `buildAttributeEntries` (merges core + extendedAttributes)
- `utils/tierStyles.js` — `TIER_STYLES` (risk tier colors) and `tierClass(tier)` helper
- **The badge maps hold class strings, not colours.** `tierStyles.js`, `contextStyles.js`, `accessPackageStyles.js` and `pillStyles.js` name entries of the **categorical palette** declared in `src/index.css` (#1904) — the badge hues that identify rather than state (risk tiers, context variant/target/template, member kind, assignment policy, review compliance, the toggle pill). Recolour a badge THERE. Each entry is one theme-aware name: `index.css` declares its light step in `:root` and its dark step in `.dark` as `--cat-<name>`, so a map writes `bg-tier-low-soft` once and never a `dark:` twin. `src/__tests__/badgePalette.guard.test.js` fails when a class names a token `index.css` does not declare (which compiles to no colour at all), when a declared entry is used by nothing, or when a raw palette tier comes back
- `utils/exportToExcel.js` / `utils/exportAccessPackagesToExcel.js` — Excel export logic
- `auth/AuthGate.js` — `useAuth()` hook and `AuthContext` (component provider is `auth/AuthGateProvider.jsx`)
- `hooks/useEntityPage.js` — search, filter, tags, and pagination for list pages
- `hooks/useDebouncedValue.js` — `useDebouncedValue(value, delay)` hook
- `hooks/useDialogFocus.js` — `useDialogFocus(ref, onClose) → onKeyDown`: modal-dialog keyboard behaviour (focus moves in on open, Tab/Shift+Tab wrap inside, Escape → `onClose` unless a child called `preventDefault`, focus returns to the opener on close). `Modal` in `components/ui/Modal.jsx` already uses it (plus `role="dialog"`, `aria-modal`, `aria-labelledby` on its title) — prefer `Modal`; use the hook directly only for a dialog with a different shape (drawer, side panel)
- `hooks/useFetch.js` — `useFetch(url, { authFetch, enabled?, transform?, initialData?, onError? }) → { data, loading, error, reload }`. The shared GET-fetch lifecycle (loading/error/abort-on-unmount-or-dep-change). **Prefer this over hand-rolling a `useState`+`useEffect` fetch** — it uses `useReducer` internally so it doesn't trip `react-hooks/set-state-in-effect` (a synchronous `setLoading(true)` at the top of an effect does). Use it for a single GET → single data shape; bespoke cases (multiple `Promise.all` fetches, polling, locally-mutated results) still hand-roll. `error` is an `Error` (render `error.message`).
- `components/dialogContext.js` + `components/DialogProvider.jsx` — the in-app replacement for the browser's native `alert`/`confirm`/`prompt` (which are blocked by the `local/no-native-dialogs` ESLint rule — they don't theme/dark-mode and block the thread). `DialogProvider` is mounted once at the app root (`main.jsx`); call `const dialog = useDialog()` and use its **async** API. **Never call `window.alert/confirm/prompt`.** See "In-app dialogs" below.
- **`components/ui/` — the shared component set. Build a screen from these; they already follow the design tokens.** One file per component, each with a `*.mount.test.jsx`:
  - `Button.jsx` — the one button. `variant` `primary`|`secondary`|`danger`|`link`, `size` `md` (default)|`sm`, plus `type` (`button` by default), `onClick`, `disabled`, `children`, `ariaLabel?`, `title?`. An unknown variant or size falls back to `primary`/`md`. Pair a `danger` button with `dialog.confirm({ danger: true })`
  - `TableHeader.jsx` — the one sortable column header (`label`, `active`, `dir`, `onSort`, `align?`, `className` = the table's own `<th>` classes): a button inside the `<th>` with `aria-sort`. Use it for every sortable table
  - `Badge.jsx` — the status pill. `variant` `neutral` (default)|`info`|`success`|`warning`|`danger`; an absent or empty label renders nothing. A pill coloured from **data** (a tag/category hex) is not this — use `tagPillStyle()`
  - `Card.jsx` — the container card (surface + border + rounded), with an optional `title` that renders a heading only when given
  - `Modal.jsx` — the modal dialog (`title`, `subtitle?`, `onClose`, `width?`, `dismissOnBackdrop?`); real dialog semantics via `useDialogFocus`
  - `Field.jsx` — one labelled form row (`label`, `help?`)
  - `Checkbox.jsx` / `Radio.jsx` — the one checkbox and the one radio (#2016): a `<label>` wrapping the **native** input, so the control keeps its own semantics and keyboard behaviour and cannot lose its accessible name. Props `label`, `checked`, `onChange`, `size?` (`md` default | `sm`), `disabled?`, `title?`, `id?`, `className?` (layout only); `Radio` adds `name` and `value`. The glyph is themed with `accent-primary`, so one token recolours both in both themes. Both delegate to `ToggleControl.jsx`, the shared label-wraps-the-native-input markup — it is not a control to call directly, it is where that markup and the size steps are declared once
  - `ErrorBox.jsx` — the inline failure message (`message`); no message renders nothing
  - **Rule: `className` on these is for LAYOUT ONLY** (margin, width, alignment — and `TableHeader`'s `<th>` classes). Colours come from the tokens in `index.css`, never from a class passed in; `src/__tests__/uiComponentTokens.test.js` fails on a raw Tailwind palette class anywhere in `components/ui/`
- `components/ConfidenceBar.jsx` — correlation confidence bar
- `components/DetailSection.jsx` — `Section` and `CollapsibleSection` for detail pages
- `components/ScheduleEditor.jsx` — one schedule-entry editor (frequency/intervalMinutes/hour/minute/day/syncMode), used by every crawler wizard's Schedule step; props: `schedule: {frequency, intervalMinutes?, hour?, minute?, day?, syncMode}`, `onChange(updated)`, `onRemove()` — the component is uncontrolled-by-index, so the caller owns the schedules array and supplies one `schedule`/`onChange`/`onRemove` per entry (see `tools/crawlers/omada/ConfigWizard.jsx`'s Schedule step for the list-of-entries pattern)
- `utils/schedules.js` — `INTERVAL_MINUTES` (mirrors the API scheduler), `withFrequency(schedule, frequency)` (switching to `interval` fills in a valid interval), `formatSchedule(s)` (the one-line label on the crawler card)
- `components/inputs/Combobox.jsx` — free-text input with live-discovery dropdown; props: `value`, `onChange`, `options: string[]`, `defaultOption: {value,label}`, `placeholder`, `className`, `wrapperClassName`
- `components/inputs/Select.jsx` — styled native `<select>` with `ChevronDown` overlay; props: `value`, `onChange`, `id`, `wrapperClassName`, children as `<option>` elements
- `components/inputs/ChevronDown.jsx` — shared SVG chevron icon; used by both `Select` and `Combobox`
- `components/reports/formRenderers.js` — `resolveFormRenderer(form)`, the report form → renderer map behind `ReportsPage.jsx`. Reports are self-describing (the API sends `form` + `columns`), so a new report needs **no UI change at all** and nothing here may key off a report *name* — a new presentation form is one entry in this map plus its renderer. See [`docs/architecture/reports.md`](../../docs/architecture/reports.md)
- `components/EntityListPage.jsx` — full list-page scaffold (header, tag bar, filter bar, action bar, table, pagination) backed by `useEntityPage`; props: `title`, `entityType`, `listEndpoint`, `columnsEndpoint`, `tagFilterKey`, `tableColumns` (`[{key, label, renderCell(item)?, filterKey?}]` — the first is the always-shown entity column), `fieldLabels`, `renderEntityCell(item, onOpenDetail)`, `searchPlaceholder`, `showIncludeDeleted`, `subTabBar`, `baseFilters`, `customizeFilterFields`, `onOpenDetail`. Its "Columns" button (`components/ColumnPicker.jsx`, catalog logic in `components/listColumns.helpers.js`) lets the user hide default columns and add any filter field as a column; the list endpoints return those values under `row.columns[key]` for `?columns=["key",…]` (`app/api/src/lib/listColumns.js`). Used by GroupsPage/UsersPage/IdentitiesPage — do not re-implement list-page boilerplate.
- `components/EntityDetailPage.jsx` — full detail-page scaffold (data fetch, loading/error guards, TabBar, Attributes/Relationships/Timeline/Risk tabs, graph via `useExpandableGraph`, timeline via `useTimeline`); extend via render props: `renderHeader(data)`, `renderAttributesBefore(data)`, `renderAttributesExtra(data)`, `renderRelationshipsExtra(data, graph)`, `renderRisk(data)`, `getTabs(data, entries)`, `getAttributeEntries(data)`. Used by ResourceDetailPage/UserDetailPage/AccessPackageDetailPage/IdentityDetailPage — do not re-implement detail-page boilerplate.
- `components/LinkedAccountsPanel.jsx` — linked accounts list with confidence bar, analyst override badges and Confirm/Remove/Undo buttons; props: `members`, `busyMember`, `onOverride(principalId, action)`, `onOpenDetail`
- `components/WizardShell.jsx` — shared outer card/header/stepper/error wrapper for all crawler ConfigWizard components; props: `title`, `onCancel`, `steps`, `currentStep`, `onStepClick`, `allowAllSteps`, `error`, `children`
- `components/MappingRows.jsx` — generic add/remove/update mapping-row grid for ConfigWizard components; props: `rows`, `onAdd`, `onRemove(i)`, `onUpdate(i,key,val)`, `columns: [{key, render(value,onChange)}]`, `headers?`, `addLabel?`, `minRows?`
- `utils/crawlerCredentials.js` — `canSubmitCredentials(authMethod, fields, isEdit)`, `buildCredentialFields(authMethod, fields)`, `SECRET_PLACEHOLDER`; covers all auth methods used by crawlers

**Shared e2e helpers in `e2e/`** — a module here is a plain `.js` (never `*.spec.js`, so Playwright's `testMatch` doesn't collect it as an empty suite):
- `e2e/matrixWizard.js` — `BASE` / `API` (the `E2E_BASE_URL` base URLs), `resourceValue(column, dir)` (one stored resource value, read from the deployment so a spec stays dataset-independent), `matrixColumn(column, entity?)` (an entry of `GET /api/matrix/columns`), and `openAttributePicker(page, 'subjects' | 'resources')` — drives Matrix → Adjust matrix → Next… → "+ Attribute" and returns the picker's Field dropdown. Any spec that reaches the attribute picker uses this rather than re-inlining the click path.
- `e2e/designTokens.js` — the design tokens read out of `src/index.css` (`tokenNames()`, `lightTokens()`/`darkTokens()`, `resolvedTokens(theme)` with `var()` references followed, `fontSizeSteps()`, `typeTokens()` for the `--type-*` scale sources, `focusVisibleRule()`, `darkSurfaceFromColorsJs()`, `hexToRgb()`, `pinTheme()`/`htmlThemeClass()`, and `paletteTokens()`/`catTokens()` for the categorical badge palette, plus `colourTokenOf()` / `themedColours()` / `unthemedColours()`, the one parse of "which token does this class name"). `index.css` is the single declaration of the token set, so `e2e/design-tokens.spec.js`, `e2e/badge-palette.spec.js` and the Vitest guards `src/__tests__/designTokens.guard.test.js` / `badgePalette.guard.test.js` derive names and values from here instead of keeping a second copy — adding a token automatically brings it under them.
- `e2e/tokenProof.screens.js` — the screens `e2e/design-token-proof.spec.js` measures and, per criterion (primary button / page surface / body text / sortable table header), either the element to measure or `exempt: '<reason>'`. The covered set is the pinned D9 one (Dashboard, Matrix, Users list, one detail page, Contexts, Reports, Admin → Crawlers), each in light and dark. `src/__tests__/tokenProof.screens.guard.test.js` asserts it classifies every `pageRegistry.jsx` key plus the two screens `App.jsx` owns (`matrix`, `user-detail`), so **a new page fails CI until it is covered or exempted with a reason**. Add the key here, don't widen the spec.
- `e2e/screenshots/pageShots.js` — the visual-baseline setup: `PAGES` (the 7 screenshotted pages), `THEMES`, `openForScreenshot(page, pageDef, theme)` (fixed clock, theme pinned via `localStorage.themeMode`, ready-wait, SMIL frozen) and `volatileMasks(page)`. Run only by `playwright.screenshots.config.js` inside the pinned Playwright image; the other two configs `testIgnore` the folder. Never invoke that config by hand — `npm run test:screenshots` (compare), `-- --runs 2` (the stability proof) and `npm run test:screenshots:update` (regenerate + record provenance) go through `scripts/screenshots.sh`, which is what pins the image tag to the lockfile and keeps a laptop run and a CI run identical. `PAGES`/`THEMES` are also what `src/__tests__/screenshotBaselines.guard.test.js` derives the expected baseline set from, so adding a page there brings it under the guard. See `e2e/screenshots/README.md`.

If the same logic already exists in one file and you're about to write it in a second, stop and extract it instead. Three or more files with the same code is a mandatory extraction — don't leave it for later.

## In-app dialogs (no native `alert`/`confirm`/`prompt`)

The browser's native dialogs are **banned** — the `local/no-native-dialogs` ESLint rule fails the build on `alert()`, `confirm()`, or `prompt()`. They block the main thread and can't be themed (no dark mode). Use the shared `useDialog()` hook instead; its provider is mounted once at the app root in `main.jsx` (and in the mount-test harness `renderWithProviders`, so component tests get it for free).

```jsx
import { useDialog } from '@ui/components/dialogContext';

function MyThing() {
  const dialog = useDialog();

  async function onDelete() {
    // confirm/prompt are ASYNC — they resolve when the user acts.
    if (!(await dialog.confirm({ message: 'Delete this?', confirmLabel: 'Delete', danger: true }))) return;
    await authFetch(url, { method: 'DELETE' });
  }

  async function onRename() {
    const name = await dialog.prompt({ title: 'Rename', message: 'New name?', defaultValue: cur });
    if (!name) return;           // null = cancelled
    // ...
  }

  function onSaved() {
    dialog.toast('Saved', { variant: 'success' });   // non-blocking, auto-dismiss top-right
    dialog.alert('Something went wrong');             // alert() → an error-variant toast
  }
}
```

- `confirm(opts) → Promise<boolean>` and `prompt(opts) → Promise<string|null>` render as modals (reusing the shared `Modal`/`Button`). Always `await` them; converting a handler that called `confirm()` means making it `async`.
- `toast(message, opts)` / `alert(message, opts)` are fire-and-forget toasts (`variant`: `info`/`success`/`error`/`warning`). `action: { label, onClick }` adds one button (e.g. Undo) that runs once and closes the toast.
- `opts`: `message`, `title?`, `confirmLabel?`, `cancelLabel?`, `danger?` (red confirm button), `defaultValue?`/`placeholder?` (prompt), `width?`.
- **Testing**: drive the dialog like a real user — click the confirm button by its `confirmLabel`, or type into the prompt's textbox then click confirm. See `components/DialogProvider.mount.test.jsx`.

## Key UI Behaviors

**Matrix view:**
- Staircase sort: rows grouped by leftmost AP bucket; unmanaged groups at bottom. Custom drag order persists via versioned localStorage. Bump `ROW_ORDER_VERSION` in `useMatrixRowOrder.js` when changing default sort logic.
- Owner rows: `(Owner)` rows are separate from D/I/E rows. Synthetic rows use `id: groupId__owner` with `realGroupId` pointing to the original group.
- AP column order: by assignment count (most first), then name; the proposed roles added by "+ Proposed roles" come after every real one.

**Entity detail pages:**
- Three-region layout: Attributes table (left) + radial relationship graph (right).
- Hash-based routing: `#user:id`, `#group:id`, `#access-package:id`, `#identity:id`.
- Recent changes panel backed by `_history` audit table; endpoint: `GET /api/<kind>/:id/recent-changes?sinceDays=30`.

**Contexts tab (v6):** Replaces the former Org Chart tab. Manager-hierarchy trees now come from the `manager-hierarchy` context-algorithm plugin.

**Dashboard Trends tab:** Daily snapshots written by the scheduler to `DashboardSnapshots`. Charts are hand-rolled SVG via `components/TimeSeriesChart.jsx` — no chart library dependency. See [`docs/architecture/dashboard-trends.md`](../../docs/architecture/dashboard-trends.md).

## Admin sub-tabs come from per-feature halves

`components/admin/adminTabs.js` **collects** the Admin sub-tabs with `import.meta.glob('./features/*.js', { eager: true })` — it holds no tab list of its own, and neither does `AdminPage.jsx` (which looks the page up with `adminTabPage(key)` and hands every page the same context: `{ onNavigate, onRefresh, onRiskScoresRefresh, features, version }`). To add a sub-tab, write `components/admin/features/<key>.js`:

```js
export default Object.freeze({
  key: 'audit-log',                       // must equal the file name
  order: 110,                             // the sub-tab bar's visual order
  tab: { label: 'Audit Log', description: '…', requires: ['admin.audit-log'] },
  page: lazy(() => import('@ui/components/admin/AuditLogPage')),
});
```

- `page` is a **renderable component** either way: `lazy(() => import('…'))` to code-split it, or a static import to mount it synchronously (Data, Risk Scoring and Risk Scoring LLM do). Not a bare `() => import('…')` — at runtime that is indistinguishable from a function component.
- `tab` carries no `key` of its own; optional `feature` (a flag the tab also needs) and `leaveTo` (where a deep link lands when the tab is hidden) work as before.
- The feature's API half — its permission, routes, router and tables — lives at `app/api/src/features/<key>/manifest.js` and must exist with the same key. `adminFeatures.guard.test.js` here and `features.guard.test.js` there fail when the halves disagree, when the tab order drifts, or when a tab literal reappears in `adminTabs.js` / `AdminPage.jsx`.
- `useCanSeeAdminTab(features)` derives the top-nav Admin entry from `visibleAdminTabs(...)`, so a new gated sub-tab brings the nav entry with it automatically.

## Crawler Wizard Plugin System

Crawler configuration wizards are loaded from `tools/crawlers/*/ConfigWizard.jsx` via `import.meta.glob` — `CrawlersPage.jsx` contains no crawler-specific code. To add a wizard for a new crawler type, drop a `ConfigWizard.jsx` and `CrawlerMeta.js` in its folder. No changes to `CrawlersPage.jsx` are needed.

**How it works (in `CrawlersPage.jsx`):**

``js
// Eager-load all CrawlerMeta.js files for the type picker
const _crawlerMetaModules = import.meta.glob('../../../../tools/crawlers/*/CrawlerMeta.js', { eager: true });
const _discoveredCrawlerTypes = Object.values(_crawlerMetaModules).map(m => ({ ...m.default, available: true }));

// Lazy-load ConfigWizard.jsx on demand (code-split per crawler)
const _wizardModules = import.meta.glob('../../../../tools/crawlers/*/ConfigWizard.jsx');
function getCrawlerWizard(crawlerType) {
  const loader = _wizardModules[`../../../../tools/crawlers/${crawlerType}/ConfigWizard.jsx`];
  return loader ? lazy(loader) : null;
}

// Eager-load optional Summary.jsx panels for the configured-crawlers card
const _summaryModules = import.meta.glob('../../../../tools/crawlers/*/Summary.jsx', { eager: true });
function getCrawlerSummary(crawlerType) {
  return _summaryModules[`../../../../tools/crawlers/${crawlerType}/Summary.jsx`]?.default || null;
}
``

**Vite dev server:** `vite.config.js` sets `server.fs.allow` to include the repo root so wizard components under `tools/crawlers/` are served correctly during development. This is already configured — don't remove it.

**Production builds:** this glob is resolved against the literal filesystem at build time, so any pipeline that bundles the UI for production (Docker, the portable node-launcher build, ...) must stage `tools/crawlers/` as a true sibling of `app/ui/` with a shared `node_modules` — not just copy `app/ui/`. See `docs/architecture/crawler-architecture.md` → "UI Wizard Plugins and Production Build Pipelines" for why, and for the list of pipelines that already do this correctly.

**Wizard component contract:** see `tools/crawlers/CLAUDE.md` → UI Integration for the props interface.

**Rule: nothing crawler-specific lives in `app/ui/`.** Not just the wizard/discover/summary files — a new crawler's tests (unit, render-smoke, e2e) and any helper belong in its `tools/crawlers/<type>/` folder too, even a test file that would otherwise naturally land in `app/ui/e2e/`. See `tools/crawlers/CLAUDE.md` → Rules and → JS/UI Testing. CI partially enforces this (`crawler-manifest` job flags stray filenames/hardcoded type strings) but don't rely on it — get it right the first time.

## Component Structure

| Component | Purpose |
|-----------|---------|
| `App.jsx` | Root component, tab navigation, userLimit state |
| `auth/AuthGate.jsx` | MSAL authentication gate |
| `components/MatrixView.jsx` | Main matrix orchestrator |
| `components/matrix/SortableMatrixBody.jsx` | Lazy-loaded DnD + virtual scrolling wrapper |
| `components/matrix/MatrixCell.jsx` | Individual cell (AP-colored bg, multi-type badges) |
| `components/DashboardPage.jsx` | Landing page — Overview / Trends tabs |
| `components/DashboardTrendsTab.jsx` | Lazy-loaded; renders the time-series charts |
| `components/TimeSeriesChart.jsx` | Reusable hand-rolled SVG line chart (no chart lib dep) |
| `hooks/useMatrixRowOrder.js` | Row order persistence (versioned localStorage) |
| `hooks/useEntityPage.js` | Shared hook for Users/Resources pages |

## App-shell routing & the JSX coverage blind spot

`App.jsx` dispatches the top nav to page components through `src/pageRegistry.jsx` — a `{ pageKey: (ctx) => <Page … /> }` map resolved by `resolvePageRoute(page)`. **Add, rename, or reorder a static page there** (a one-line data edit), not in a JSX conditional in `App.jsx`. `ctx` carries the shared handlers (`navigate`, `openDetailTab`, `forceRefresh`, `riskScoresRefreshKey`, `onRiskScoresRefresh`); cover new entries in `pageRegistry.test.jsx`.

Why a map and not the old inline `page === 'x' ? <X/> : …` chain: **v8 does not line-instrument the arms of a JSX ternary**, so those lines carried no coverage record and every routing edit tripped the `Diff coverage: UI` gate on an un-coverable line ([#669](https://github.com/Fortigi/IdentityAtlas/issues/669)). Map entries + render-function statements are ordinary instrumented code the registry test covers.

**A page shell that is "mostly JSX" is still coverable — mount it.** It was previously assumed that any component built around one big JSX `return` was un-instrumentable, and that a `Diff coverage: UI` red on such a file was expected and unfixable. That is not what v8 does ([#725](https://github.com/Fortigi/IdentityAtlas/issues/725)).

v8 emits line records for the **statements** in a file — the top-level constants, the hooks, and the bodies of the callbacks embedded in the JSX (a `renderEntityCell`, an `onClick`). It emits none for the surrounding markup lines. Those markup lines are invisible to `diff_cover` in both directions: they never count as covered and never count as missing. The lines it *does* flag are precisely the instrumented ones — and those run as soon as something renders the component.

So a shell reading 0% means **nothing mounts it**, not that it cannot be measured. `DepartmentDetailPage.jsx` (97%) and `RotatedMatrixView.jsx` (93%) are the same shape and are covered, by `*.mount.test.jsx` files. Write one — see the harness under "UI mount tests" and the existing 35 examples. Beware the trap that hid this: a `*.test.js` that `readFileSync`s the component and asserts on the source *text* looks like a test, executes nothing, and leaves the file at 0.

**The single accepted exception is `App.jsx`**, which `diff_cover` excludes by name. It is the 679-line app shell — the detail-tab dispatch and matrix fallback that need surrounding app state deliberately stayed there when the routing switch moved to `pageRegistry.jsx`. Everything else gets a mount test.
