// The in-tab toggle pill (#1904). One function, two states, applied raw on the
// detail pages — so what has to hold is that the two states are told apart by
// colour only (the layout classes are identical), that each state covers both
// themes, and that a falsy flag is the OFF pill rather than no pill at all.

import { describe, it, expect } from 'vitest';
import { pillClass } from './pillStyles';

const LAYOUT = 'px-2 py-0.5 rounded text-xs font-medium transition-colors';

/** The colour half of the class string: everything the layout half does not say. */
const colours = (active) => pillClass(active).replace(`${LAYOUT} `, '').split(/\s+/);

describe('pillClass', () => {
  it('draws the active pill as a filled accent with the shared on-accent ink', () => {
    expect(pillClass(true)).toBe(`${LAYOUT} bg-pill-on text-on-accent dark:bg-pill-on-dark`);
  });

  it('draws the inactive pill as a subtle fill that reacts to hover, in both themes', () => {
    expect(pillClass(false)).toBe(
      `${LAYOUT} bg-pill-off text-pill-off-ink hover:bg-pill-off-hover`
      + ' dark:bg-pill-off-dark dark:text-pill-off-ink-dark dark:hover:bg-pill-off-hover-dark',
    );
  });

  it('gives both states the same geometry, so only the colour changes', () => {
    expect(pillClass(true).startsWith(`${LAYOUT} `)).toBe(true);
    expect(pillClass(false).startsWith(`${LAYOUT} `)).toBe(true);
  });

  it('treats every falsy flag as "off" — a pill is always painted', () => {
    for (const off of [false, undefined, null, 0, '']) {
      expect(pillClass(off), String(off)).toBe(pillClass(false));
    }
  });

  it('paints from the pill tokens, never a palette tier', () => {
    for (const active of [true, false]) {
      for (const cls of colours(active)) {
        expect(cls, cls).toMatch(/^(?:dark:)?(?:hover:|dark:hover:)?(?:bg|text)-(?:pill-|on-accent)/);
      }
    }
  });

  it('covers both themes in each state', () => {
    for (const active of [true, false]) {
      const [light, dark] = [colours(active).filter(c => !c.startsWith('dark:')), colours(active).filter(c => c.startsWith('dark:'))];
      // The fill is the one colour a pill cannot do without; `text-on-accent`
      // is white in both themes and needs no dark companion of its own.
      expect(light.some(c => c.startsWith('bg-')), `light fill (active=${active})`).toBe(true);
      expect(dark.some(c => c.startsWith('dark:bg-')), `dark fill (active=${active})`).toBe(true);
    }
  });
});
