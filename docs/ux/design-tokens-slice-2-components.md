# Design Tokens Slice 2: the shared component library

Slice 2 of [#1882](https://github.com/Fortigi/IdentityAtlas/issues/1882) ([#1894](https://github.com/Fortigi/IdentityAtlas/issues/1894)) gives the UI one place to get a button, a badge, a card, a modal, a table header, a field and an error strip from — each painted from the slice-1 design tokens in `app/ui/src/index.css`, so both themes follow from that one file and no screen writes a colour class for one of them again.

Nothing in the app looks different: every component reproduces the recipe its hand-written predecessor used, restated in tokens. The migration of the screens themselves is slices 4a–4i; the lint rule that keeps colour out of a caller's `className` is [slice 3](https://github.com/Fortigi/IdentityAtlas/issues/1895).

> **Depends on [#1893](https://github.com/Fortigi/IdentityAtlas/issues/1893) (slice 1).** The components' colour classes (`bg-primary`, `text-text-muted`, `border-danger/30`, …) are the tokens slice 1 declares. This work must land **after** it; until then those utilities resolve to nothing and the components render unpainted.

## What shipped

`app/ui/src/components/ui/`, one file and one mount test per component:

| Component | API | Was |
|---|---|---|
| `Button` | `variant` `primary`\|`secondary`\|`danger`\|`link`, `size` `md`\|`sm`, `type` (default `button`), `onClick`, `disabled`, `ariaLabel`, `title`, `className` | 593 hand-styled `<button>`s, plus `PrimaryButton` / `SecondaryButton` / `DangerButton` |
| `TableHeader` | `label`, `active`, `dir`, `onSort`, `align`, `className` | `components/SortableHeader.jsx` (moved) |
| `Badge` | `variant` `neutral`\|`info`\|`success`\|`warning`\|`danger`, `title`, `className` | the five status-badge recipes in `app/ui/CLAUDE.md` |
| `Card` | `title?`, `className` | the container-card recipe |
| `Modal` | `title`, `subtitle?`, `onClose`, `width`, `dismissOnBackdrop` | `contexts/ModalPrimitives.jsx` (moved) |
| `Field` | `label`, `help?` | `contexts/ModalPrimitives.jsx` (moved) |
| `ErrorBox` | `message` | `contexts/ModalPrimitives.jsx` (moved) |

Both old paths stay, as shims with no implementation of their own:

* `components/contexts/ModalPrimitives.jsx` re-exports `Modal` / `Field` / `ErrorBox` and adapts `PrimaryButton` / `SecondaryButton` / `DangerButton` onto `Button` (props only, no class strings), so its ~30 importers and `DialogProvider` compile unchanged.
* `components/SortableHeader.jsx` is a one-line default re-export of `TableHeader` for its five importers.

Both are removed in slice 4i ([#1904](https://github.com/Fortigi/IdentityAtlas/issues/1904)) with the last renamed caller.

`className` is **layout only** — margin, width, alignment, a table's own `<th>` classes. That is an API rule here (documented in `app/ui/CLAUDE.md` and the style guide, checked in review); slice 3 makes it a lint rule.

## How it is held

| Gate | What it catches |
|---|---|
| `src/__tests__/uiComponents.guard.test.js` | a raw numbered Tailwind palette class (`bg-gray-800`, `text-red-700`, …) anywhere in `components/ui/`; a shim that grows a `className`; the seven components' file set |
| the seven `*.mount.test.jsx` | each variant × size's class set, the fallbacks, `aria-sort` in all three states, keyboard activation, empty-children → nothing, dialog behaviour |
| `contexts/ModalPrimitives.shim.test.jsx` | all six names still importable from the old path, and each adapter mapping onto the right variant and size |
| `components/SortableHeader.mount.test.jsx` | the old header path still resolves to `TableHeader` and still renders |
| `tools/crawlers/shared/uiComponentLibrary.test.jsx` | the crawler wizards reach the library through the `@ui/` alias |
| `e2e/shared-ui-components.spec.js` | the live app: a list sorts from its headers (mouse and keyboard, `aria-sort` released on the other column), the Columns dialog is a real modal that Escape and Done close, and a delete button only asks |
| the slice-1 screenshot baselines | that none of this moved a pixel — `npm run test:screenshots` (see `app/ui/e2e/screenshots/README.md`) |

## Decisions, and the three places the recipe is not literal

D1–D10 of the certified spec are implemented as written. Three details are worth recording, because they are the only ways the rendered result is not byte-identical to what it replaced:

1. **Status tints come from the text token at an opacity.** Slice 1 declares one tier per status colour (the text tier). The delete button's `border-red-200` / `hover:bg-red-50` and the badges' `bg-*-50` therefore become `border-danger/30` and `bg-danger/10` — the same hue, mixed down from the token, rather than a second hardcoded tier. The *text* colours are exact: `danger` is `red-700`/`red-300`, `info` is `blue-700`/`blue-300`, as before.
2. **The inactive sort arrow follows the `text-muted` token.** It was `text-gray-500 dark:text-gray-500`; the token pair is `gray-500` / `gray-400`, so the dark theme's arrow moves one step lighter. That is the house pair for secondary text, and it lifts the glyph from ~2.9:1 to ~5.0:1 on the dark surface — above the 3:1 WCAG non-text minimum it used to miss. It is also the one change a dark screenshot baseline can see; re-approve, do not "fix", that diff.
3. **A button says `type="button"` unless asked otherwise.** `PrimaryButton` / `SecondaryButton` rendered no `type` at all, which means `submit` inside a `<form>`. None of today's callers sits in one; `Button` defaults to `button` and takes `type="submit"` explicitly.

Two existing test files changed, and both for the same reason — they had pinned something the tokens renamed, or something only the old `type` default made true:

* `contexts/DangerButton.mount.test.jsx` pinned `text-red-700` / `border-red-200` / `dark:text-red-300` by name and now pins `text-danger` / `border-danger/30`. The colours it asserted are the same; the class names are the tokens.
* `DialogProvider.mount.test.jsx` gained two tests. Its prompt previously reached `<form onSubmit>` only by accident — the Save button carried no `type`, so clicking it submitted the form *and* ran its own `onClick`. With `type="button"` only the keyboard submits, so Enter-in-the-field is now asserted directly, as is Escape on a confirm resolving `false`.

Everything else passes untouched: `ModalPrimitives.mount.test.jsx` (the full dialog-semantics, focus-trap and Escape suite, through the old import path) and the five `SortableHeader` callers' tests.

## Mutation scope

`SortableHeader.jsx` and its mount test were pinned by literal path in `app/ui/stryker.listhooks.config.json` (and its generated `vitest.stryker.listhooks.config.js`). Both now point at `src/components/ui/TableHeader.{jsx,mount.test.jsx}` — the component, not the shim — so the scope still mutates the real decisions. Regenerate the vitest config with `npm run mutation-scopes:generate` in `app/api` after any further move.
