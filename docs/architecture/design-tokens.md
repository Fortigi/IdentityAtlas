# Design tokens

The goal of the design-token work ([#1882](https://github.com/Fortigi/IdentityAtlas/issues/1882)) is
simple to state and hard to keep: **a style change is one file.** Changing the primary colour, the
dark page surface, the base font size or the look of a table header should be one edit in
`app/ui/src/index.css` (or, for the table header, in `app/ui/src/components/ui/TableHeader.jsx`) and
apply everywhere, in both themes.

The token layer itself — the `:root` / `.dark` source variables, the Tailwind `@theme inline`
entries built from them, the shared `components/ui/` primitives and the palette baseline — is
delivered by the earlier slices of that epic. This page documents **the proof**: the part that keeps
the guarantee true after those slices land.

## The proof

Two committed checks, both running on every pull request:

| Check | Where | Runs in |
|---|---|---|
| The token flips, the page surface, body text and the table header, on each pinned screen | `app/ui/e2e/design-token-proof.spec.js` | the `e2e` job of PR Integration Tests (Chromium, the demo dataset) |
| Every routable page is classified, and the token names still match `index.css` | `app/ui/src/__tests__/tokenProof.screens.guard.test.js` | the Vitest UI suite — on every PR, no path filter |

### What the Playwright proof asserts

For each pinned screen, **in light and dark**, it flips exactly one token at a time by setting that
token's source custom property on `document.documentElement`, then reads the computed style of the
element the registry names:

- **Primary colour** — the screen's primary action button must compute to the sentinel colour.
- **Dark surface** — with `themeMode='dark'` persisted before load (and the `dark` class on `<html>`
  asserted present), the element that paints the page surface must compute to the sentinel colour.
- **Base font size** — the screen's body text must follow the base size. Text is sized in `rem`, so
  the assertion is the *ratio*: text at `0.875rem` has to land on 0.875 × 17.5px. Text pinned in
  pixels keeps its old size and fails, which is the regression this criterion exists to catch.
- **Table header** — every header cell on the screen must carry the marker
  `components/ui/TableHeader.jsx` emits, and must compute to the same style as every other header in
  the app. A table header that isn't rendered through that component **fails**: editing the one file
  would not have changed it.

Two details make this harder to fool than it looks:

- **It flips the source variable, not the `@theme` name.** `index.css` declares the tokens with
  `@theme inline`, so a utility carries the *value* rather than a `var()` reference — overriding
  `--color-primary` would change nothing. The proof overrides `--ia-color-primary`, the per-theme
  variable the theme entry points at, which is what every utility built from it resolves through.
- **The sentinels cannot occur in the real palette** (`#010203`, a 17.5px base). A passing assertion
  can't be a coincidence, and an element painted from a hard-coded value fails rather than quietly
  matching.

Each test gets its own browser context and flips one token, so no assertion can ride on another's
flip; `token flips do not survive a reload` asserts that isolation directly.

### The screen registry

Which screen is checked for what lives in **`app/ui/e2e/tokenProof.screens.js`**, never in the spec.
It classifies **every** key in `pageRegistry.jsx`'s `PAGE_ROUTES`, plus the two D9 surfaces that live
in `App.jsx` rather than the registry (`matrix`, `user-detail`). Each entry either names the locators
for each criterion, or carries an `exempt` reason.

The pinned screen set (the "D9" set of #1906) is: Dashboard · Matrix · Users list · one entity detail
page · Contexts · Reports · Admin → Crawlers.

**Adding a page to the app fails CI until you classify it.** That is the mechanism that stops this
from decaying into a one-off check: the guard asserts set equality between the registry and the
routable pages, so a new page is a failing test with a message telling you to give it locators or a
reason, and a deleted page is a failing test telling you to remove its entry.

#### Exempting a screen, or one criterion of it

A reason, not a deletion. Both of these pass the guard, and the Playwright run reports them as
skipped tests whose titles carry the reason:

```js
// the whole screen is out of scope
'systems': { exempt: 'outside the pinned D9 set' },

// the screen is checked, but one criterion does not apply to it
'dashboard': {
  label: 'Dashboard',
  hash: 'dashboard',
  bodyText: '#main-content :is(h3, p):visible',
  primaryButton: { exempt: 'Overview is read-only tiles — it has no primary action button' },
  table: { exempt: 'the Overview tiles are cards and counts, not a table' },
},
```

An empty or missing reason fails: `exempt: ''` is not an exemption, it is an unanswered question.

#### Classifying a new page

Add an entry keyed by its `PAGE_ROUTES` key. If it belongs to the pinned set, give it:

- `hash` — the hash route that opens it (or `open`, a named navigation step, for a surface with no
  direct route; the user detail page uses one so it never depends on a demo-data id).
- `bodyText` — a selector for text that must follow the base-font-size token.
- `primaryButton` — `{ name }`, the accessible name of its primary action button, plus `reveal` if
  the button only exists in a transient state (the Users list reveals it by selecting a row).
- `table` — `{ selector }` of a table whose header must come from `TableHeader`; add
  `optional: true` where whether a table renders depends on the dataset.

Otherwise, one line with an `exempt` reason.

### Keeping the token names honest

CSS can't be imported into JavaScript, so the token names exist in two places: `TOKEN_SOURCE_VARS` in
the registry, and the `:root` / `.dark` declarations in `index.css`. The guard reconciles them — once
`index.css` declares any custom properties, the proof's source variables must be among them. Without
that, renaming a token in `index.css` would leave the Playwright proof reporting "token not declared"
and asserting nothing, forever.

### The palette baseline

`.ci/palette-baseline.json` lists the hard-coded colour values still allowed outside the token layer.
It is shrink-only, so the list can never grow — but a bare list of values doesn't say *why* each
survivor is there, and an unexplained survivor is indistinguishable from one nobody got round to
fixing. So **every remaining entry must carry a `reason`**, enforced by
`tools/palette/baselineReasons.js` via `app/ui/src/__tests__/paletteBaselineReasons.guard.test.js`.
A reason-less entry fails CI, which makes the baseline the written answer to "what is still
off-token, and why".
