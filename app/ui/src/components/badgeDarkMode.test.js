import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ASSIGNMENT_TYPE_STYLES, COMPLIANCE_STYLES } from '@ui/utils/accessPackageStyles';
import { unthemedColours } from '../../e2e/designTokens.js';

// The compliance + account-type badge maps are applied raw (no per-call dark:
// override), so each colour entry must carry a dark: variant or the badge is
// a bright pastel block on a dark surface. Guard the dark coverage.
const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, f), 'utf8');

describe('status/account badge dark-mode coverage', () => {
  // Per ENTRY rather than against a hand-kept list of class names: the maps now
  // paint from the categorical palette (#1904), and a list of the new names
  // would go stale exactly the way the list of `dark:bg-green-900/30` tokens it
  // replaced did. A policy or compliance state added later is covered with no
  // edit here. (The same reasoning as utils/principalTypeStyles.test.js below.)
  it.each([
    ['ASSIGNMENT_TYPE_STYLES', ASSIGNMENT_TYPE_STYLES],
    ['COMPLIANCE_STYLES', COMPLIANCE_STYLES],
  ])('every %s entry paints a fill, a label and an outline in both themes', (_name, map) => {
    expect(Object.keys(map).length).toBeGreaterThan(0);
    for (const [key, classes] of Object.entries(map)) {
      for (const prefix of ['bg', 'text', 'border']) {
        expect(classes, `${key} ${prefix}`).toMatch(new RegExp(`(^|\\s)${prefix}-[a-z]`));
      }
      // Each is a theme-aware token (index.css re-points it under .dark), so
      // one class covers both themes and none may be a dark: twin.
      expect(unthemedColours(classes), `${key}`).toEqual([]);
    }
  });

  // The principal-type badge map moved to utils/principalTypeStyles.js (#1899),
  // where utils/principalTypeStyles.test.js asserts the same rule per ENTRY —
  // fill, text and border — instead of against a hand-kept list of tokens, so a
  // type added later is covered without an edit there. Nothing to guard here.

  // The contexts tree panel used to be guarded the same way, against a list of
  // `dark:bg-gray-700` / `dark:bg-blue-900/30` tokens. Slice 4f (#1901) repainted
  // it from the design tokens, which are theme-aware through `@theme inline`:
  // `bg-surface` and `bg-info/10` re-resolve when the `dark` class flips, so
  // there is no `dark:` counterpart left to guard. Asserted as the property that
  // replaced it — the file names no palette tier needing one — rather than as a
  // hand-kept list of the new class names, which would go stale the same way.
  it.each([
    ['the tree panel and its filter selects', 'contexts/ContextTreeSelector.jsx'],
    ['the tree row chip and its selected state', 'contexts/ContextTreeParts.jsx'],
  ])('%s is painted from theme-aware tokens, so it needs no dark: variant', (_label, file) => {
    const src = read(file);
    expect(
      src.match(/\b(?:bg|text|border|ring|divide)-(?:gray|slate|blue|green|red|amber)-\d{2,3}\b/g) ?? [],
      `${file} is clean in the raw-palette baseline, so local/no-raw-palette owns it from here`,
    ).toEqual([]);
    expect(src, `${file} must not need a dark: override`).not.toMatch(/\bdark:/);
  });

  it('keeps the selected tree row readable in both themes, from the info token', () => {
    // Selection is the one colour ContextTreeParts carries, and the only one a
    // regression here would show: blue is "selected" (and a drop target while
    // dragging), everything else in the row is neutral.
    const src = read('contexts/ContextTreeParts.jsx');
    for (const cls of ['bg-info/10', 'border-info', 'ring-info']) {
      expect(src, cls).toContain(cls);
    }
  });
});
