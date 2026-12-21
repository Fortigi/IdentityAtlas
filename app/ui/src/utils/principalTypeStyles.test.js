import { describe, it, expect } from 'vitest';
import { BADGE_CLASSES, PRINCIPAL_TYPE_UNKNOWN, principalTypeClass } from './principalTypeStyles';
import { PRINCIPAL_TYPES } from './principalTypeRegistry';
import { catTokens, colourTokenOf, unthemedColours } from '../../e2e/designTokens.js';

const ALL = { ...BADGE_CLASSES, Unknown: PRINCIPAL_TYPE_UNKNOWN };

describe('principalTypeClass', () => {
  // The map is keyed by colour family now (#1887); which family a type pills in
  // is the `badge` key on its vocabulary entry. So this is the whole mapping
  // from type to pill, written out rather than derived from the entries — the
  // claim is "these three keep the colour they had, the rest are grey".
  it.each([
    ['ServicePrincipal', BADGE_CLASSES.service],
    ['ManagedIdentity', BADGE_CLASSES.managed],
    ['MachineAccount', BADGE_CLASSES.machine],
    ['User', PRINCIPAL_TYPE_UNKNOWN],
    ['WorkloadIdentity', PRINCIPAL_TYPE_UNKNOWN],
    ['AIAgent', PRINCIPAL_TYPE_UNKNOWN],
    ['ExternalUser', PRINCIPAL_TYPE_UNKNOWN],
    ['SharedMailbox', PRINCIPAL_TYPE_UNKNOWN],
  ])('%s', (type, expected) => {
    expect(principalTypeClass(type)).toBe(expected);
  });

  it('covers every principal type the vocabulary holds', () => {
    for (const type of PRINCIPAL_TYPES) {
      expect(typeof principalTypeClass(type), type).toBe('string');
    }
  });

  it('falls back to the grey pill for a type the UI has no colour for', () => {
    expect(principalTypeClass('Computer')).toBe(PRINCIPAL_TYPE_UNKNOWN);
    expect(principalTypeClass(undefined)).toBe(PRINCIPAL_TYPE_UNKNOWN);
    expect(principalTypeClass('')).toBe(PRINCIPAL_TYPE_UNKNOWN);
    // The legacy spellings #1887 dropped — a row still stored as `Guest` or
    // `Deleted` renders the grey pill and nothing throws.
    expect(principalTypeClass('Guest')).toBe(PRINCIPAL_TYPE_UNKNOWN);
    expect(principalTypeClass('Deleted')).toBe(PRINCIPAL_TYPE_UNKNOWN);
  });

  it('keeps the fallback visually distinct from every colour family', () => {
    for (const [key, cls] of Object.entries(BADGE_CLASSES)) {
      expect(cls, `BADGE_CLASSES.${key}`).not.toEqual(PRINCIPAL_TYPE_UNKNOWN);
    }
  });
});

// The map is applied raw — the caller adds no `dark:` overrides of its own —
// so an entry that does not follow the theme breaks that pill in dark mode.
// Since #1906 that means "names a theme-aware token", not "has a dark: twin":
// index.css re-points each `principal-*` entry under `.dark`, so one class
// covers both themes and a `dark:` twin would be the regression.
describe('principalTypeStyles theme coverage', () => {
  it('every family, and the fallback, paints a fill, a label and an outline', () => {
    for (const [key, cls] of Object.entries(ALL)) {
      expect(cls, `${key} fill`).toMatch(/(^|\s)bg-principal-/);
      expect(cls, `${key} text`).toMatch(/(^|\s)text-principal-/);
      expect(cls, `${key} border`).toMatch(/(^|\s)border-principal-/);
    }
  });

  it('paints every family from tokens index.css declares in both themes', () => {
    // A class naming a token index.css does not declare compiles to nothing —
    // the pill loses that colour silently. `unthemedColours` returns both that
    // and any leftover `dark:` twin.
    for (const [key, cls] of Object.entries(ALL)) {
      expect(unthemedColours(cls), key).toEqual([]);
    }
  });

  it('keeps a machine account distinct from a managed identity', () => {
    expect(BADGE_CLASSES.machine).not.toEqual(BADGE_CLASSES.managed);
    expect(principalTypeClass('MachineAccount')).not.toEqual(principalTypeClass('ManagedIdentity'));
  });

  it('gives each hue a visibly different light and dark step', () => {
    // The whole reason the tokens are theme-aware: a 100-tier fill is unreadable
    // as a dark-mode surface. A pair that resolved to the same value in both
    // themes would pass every assertion above and still be the old bug.
    const light = catTokens('light');
    const dark = catTokens('dark');
    const names = new Set(Object.values(ALL)
      .flatMap(cls => cls.split(/\s+/)).map(colourTokenOf).filter(Boolean));
    // Four families × fill/label/outline — the three colours plus the grey.
    expect(names.size).toBe(12);
    for (const name of names) {
      expect(light[name], `${name} light step`).toBeTruthy();
      expect(dark[name], `${name} dark step`).toBeTruthy();
      expect(dark[name], `${name} must differ between themes`).not.toBe(light[name]);
    }
  });
});
