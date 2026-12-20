import { describe, it, expect } from 'vitest';
import { PRINCIPAL_TYPE_STYLES, PRINCIPAL_TYPE_UNKNOWN, principalTypeClass } from './principalTypeStyles';
import { catTokens, colourTokenOf, unthemedColours } from '../../e2e/designTokens.js';

describe('principalTypeClass', () => {
  it('gives each known principal type its own badge classes', () => {
    expect(principalTypeClass('MachineAccount')).toBe(PRINCIPAL_TYPE_STYLES.MachineAccount);
    expect(principalTypeClass('ServicePrincipal')).toBe(PRINCIPAL_TYPE_STYLES.ServicePrincipal);
    expect(principalTypeClass('Guest')).toBe(PRINCIPAL_TYPE_STYLES.Guest);
  });

  it('falls back to the grey pill for a type the UI has no colour for', () => {
    expect(principalTypeClass('Computer')).toBe(PRINCIPAL_TYPE_UNKNOWN);
    expect(principalTypeClass(undefined)).toBe(PRINCIPAL_TYPE_UNKNOWN);
    expect(principalTypeClass('')).toBe(PRINCIPAL_TYPE_UNKNOWN);
  });

  it('keeps the fallback visually distinct from every named type', () => {
    for (const [key, cls] of Object.entries(PRINCIPAL_TYPE_STYLES)) {
      expect(cls, `PRINCIPAL_TYPE_STYLES.${key}`).not.toEqual(PRINCIPAL_TYPE_UNKNOWN);
    }
  });
});

// The map is applied raw — the caller adds no `dark:` overrides of its own —
// so an entry that does not follow the theme breaks that pill in dark mode.
// Since #1906 that means "names a theme-aware token", not "has a dark: twin":
// index.css re-points each `principal-*` entry under `.dark`, so one class
// covers both themes and a `dark:` twin would be the regression.
describe('principalTypeStyles theme coverage', () => {
  it('every entry, and the fallback, paints a fill, a label and an outline', () => {
    for (const [key, cls] of Object.entries({ ...PRINCIPAL_TYPE_STYLES, Unknown: PRINCIPAL_TYPE_UNKNOWN })) {
      expect(cls, `${key} fill`).toMatch(/(^|\s)bg-principal-/);
      expect(cls, `${key} text`).toMatch(/(^|\s)text-principal-/);
      expect(cls, `${key} border`).toMatch(/(^|\s)border-principal-/);
    }
  });

  it('paints every entry from tokens index.css declares in both themes', () => {
    // A class naming a token index.css does not declare compiles to nothing —
    // the pill loses that colour silently. `unthemedColours` returns both that
    // and any leftover `dark:` twin.
    for (const [key, cls] of Object.entries({ ...PRINCIPAL_TYPE_STYLES, Unknown: PRINCIPAL_TYPE_UNKNOWN })) {
      expect(unthemedColours(cls), key).toEqual([]);
    }
  });

  it('keeps a machine account distinct from a managed identity', () => {
    expect(PRINCIPAL_TYPE_STYLES.MachineAccount).not.toEqual(PRINCIPAL_TYPE_STYLES.ManagedIdentity);
  });

  it('gives each hue a visibly different light and dark step', () => {
    // The whole reason the tokens are theme-aware: a 100-tier fill is unreadable
    // as a dark-mode surface. A pair that resolved to the same value in both
    // themes would pass every assertion above and still be the old bug.
    const light = catTokens('light');
    const dark = catTokens('dark');
    const names = new Set(Object.values({ ...PRINCIPAL_TYPE_STYLES, Unknown: PRINCIPAL_TYPE_UNKNOWN })
      .flatMap(cls => cls.split(/\s+/)).map(colourTokenOf).filter(Boolean));
    expect(names.size).toBe(21);
    for (const name of names) {
      expect(light[name], `${name} light step`).toBeTruthy();
      expect(dark[name], `${name} dark step`).toBeTruthy();
      expect(dark[name], `${name} must differ between themes`).not.toBe(light[name]);
    }
  });
});
