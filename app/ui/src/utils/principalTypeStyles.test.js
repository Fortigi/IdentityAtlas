import { describe, it, expect } from 'vitest';
import { PRINCIPAL_TYPE_STYLES, PRINCIPAL_TYPE_UNKNOWN, principalTypeClass } from './principalTypeStyles';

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
// so an entry without a dark variant breaks that pill in dark mode.
describe('principalTypeStyles dark-mode coverage', () => {
  it('every entry, and the fallback, carries dark: variants for fill, text and border', () => {
    for (const [key, cls] of Object.entries({ ...PRINCIPAL_TYPE_STYLES, Unknown: PRINCIPAL_TYPE_UNKNOWN })) {
      expect(cls, `${key} fill`).toMatch(/dark:bg-/);
      expect(cls, `${key} text`).toMatch(/dark:text-/);
      expect(cls, `${key} border`).toMatch(/dark:border-/);
    }
  });

  it('keeps a machine account distinct from a managed identity', () => {
    expect(PRINCIPAL_TYPE_STYLES.MachineAccount).not.toEqual(PRINCIPAL_TYPE_STYLES.ManagedIdentity);
  });
});
