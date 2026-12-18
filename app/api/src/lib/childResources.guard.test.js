import { describe, it, expect } from 'vitest';
import { RELATIONSHIP_TYPES } from '../ingest/validation.js';
import { CHILD_RELATIONSHIP_TYPES, NOT_CHILD_RELATIONSHIP_TYPES, CHILD_RELATIONSHIP_TYPES_SQL } from './childResources.js';

describe('child relationship types', () => {
  it('names only relationship types ingest accepts', () => {
    expect(CHILD_RELATIONSHIP_TYPES.filter((t) => !RELATIONSHIP_TYPES.includes(t))).toEqual([]);
  });

  it('decides on every relationship type: part-of, or not with a reason', () => {
    const decided = new Set([...CHILD_RELATIONSHIP_TYPES, ...Object.keys(NOT_CHILD_RELATIONSHIP_TYPES)]);
    expect(RELATIONSHIP_TYPES.filter((t) => !decided.has(t))).toEqual([]);
    expect(CHILD_RELATIONSHIP_TYPES.filter((t) => t in NOT_CHILD_RELATIONSHIP_TYPES)).toEqual([]);
  });

  it('includes both ownership edges and the three application children', () => {
    expect(CHILD_RELATIONSHIP_TYPES).toEqual(
      expect.arrayContaining(['HasAppRole', 'DelegatesScope', 'HasApplicationPermission', 'HasOwnership', 'HasAppOwnership']),
    );
  });

  it('renders an SQL IN list of exactly those values', () => {
    expect(CHILD_RELATIONSHIP_TYPES_SQL).toBe(`(${CHILD_RELATIONSHIP_TYPES.map((t) => `'${t}'`).join(',')})`);
  });
});
