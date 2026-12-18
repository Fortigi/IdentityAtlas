import { describe, it, expect, vi } from 'vitest';
import { RESOURCE_PARENTS_SQL, groupResourceParents, fetchResourceParents } from './resourceParents.js';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const row = (resourceId, id, displayName, relationshipType = 'HasAppRole') =>
  ({ resourceId, id, displayName, resourceType: 'Application', relationshipType });

describe('RESOURCE_PARENTS_SQL', () => {
  it('follows only the belongs-to relationships, never Contains or GrantsAccessTo', () => {
    expect(RESOURCE_PARENTS_SQL).toContain(`IN ('HasAppRole','DelegatesScope','HasApplicationPermission','HasOwnership','HasAppOwnership')`);
    expect(RESOURCE_PARENTS_SQL).not.toMatch(/Contains|GrantsAccessTo/);
  });

  it('reads the appId the Entra crawler stores on an Application', () => {
    expect(RESOURCE_PARENTS_SQL).toContain(`pr."extendedAttributes" ->> 'appId' AS "appId"`);
  });

  it('leaves soft-deleted parents out and binds the ids as one uuid array', () => {
    expect(RESOURCE_PARENTS_SQL).toMatch(/pr\."deletedAt" IS NULL/);
    expect(RESOURCE_PARENTS_SQL).toMatch(/"childResourceId" = ANY\(\$1::uuid\[\]\)/);
  });
});

describe('groupResourceParents', () => {
  it('groups per resource and keeps the server order', () => {
    expect(groupResourceParents([row(A, 'p1', 'Identity Atlas'), row(B, 'p2', 'Other'), row(A, 'p3', 'Zeta', 'HasAppOwnership')])).toEqual([
      { resourceId: A, parents: [
        { id: 'p1', displayName: 'Identity Atlas', resourceType: 'Application', relationshipType: 'HasAppRole' },
        { id: 'p3', displayName: 'Zeta', resourceType: 'Application', relationshipType: 'HasAppOwnership' },
      ] },
      { resourceId: B, parents: [{ id: 'p2', displayName: 'Other', resourceType: 'Application', relationshipType: 'HasAppRole' }] },
    ]);
  });

  it('gives two different same-named parents a short distinguisher, appId first', () => {
    const out = groupResourceParents([
      { ...row(A, 'id-prod-0000000', 'Identity Atlas'), appId: '3f2a8c1d-aaaa-4bbb-8ccc-000000000001' },
      { ...row(B, 'id-test-1111111', 'Identity Atlas') }, // no appId → falls back to the id
      { ...row(B, 'id-solo', 'Payroll') },
    ]);
    const parents = out.flatMap((e) => e.parents);
    expect(parents.map((p) => [p.displayName, p.distinguisher])).toEqual([
      ['Identity Atlas', '3f2a8c1d'],
      ['Identity Atlas', 'id-test-'],
      ['Payroll', undefined],
    ]);
    expect(parents[0].appId).toBe('3f2a8c1d-aaaa-4bbb-8ccc-000000000001');
    expect('appId' in parents[1]).toBe(false);
  });

  it('does not mark one parent that two rows share', () => {
    const out = groupResourceParents([row(A, 'same-app', 'Identity Atlas'), row(B, 'same-app', 'Identity Atlas')]);
    expect(out.flatMap((e) => e.parents).every((p) => p.distinguisher === undefined)).toBe(true);
  });

  it('skips rows without a resource or parent id', () => {
    expect(groupResourceParents([null, { id: 'p' }, { resourceId: A }, row(A, 'p1', 'X')])).toEqual([
      { resourceId: A, parents: [{ id: 'p1', displayName: 'X', resourceType: 'Application', relationshipType: 'HasAppRole' }] },
    ]);
    expect(groupResourceParents(undefined)).toEqual([]);
  });
});

describe('fetchResourceParents', () => {
  it('queries once with the distinct uuid ids only', async () => {
    const pool = { query: vi.fn(async () => ({ rows: [row(A, 'p1', 'Identity Atlas')] })) };
    const out = await fetchResourceParents(pool, null, [A, A, B, 'r-not-a-uuid', null]);
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0][1]).toEqual([[A, B]]);
    expect(out).toEqual([{ resourceId: A, parents: [{ id: 'p1', displayName: 'Identity Atlas', resourceType: 'Application', relationshipType: 'HasAppRole' }] }]);
  });

  it('does not query when no row id is a uuid', async () => {
    const pool = { query: vi.fn() };
    expect(await fetchResourceParents(pool, null, ['x', undefined])).toEqual([]);
    expect(await fetchResourceParents(pool, null, undefined)).toEqual([]);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('answers empty instead of failing the matrix', async () => {
    const pool = { query: vi.fn(async () => { throw new Error('relation missing'); }) };
    expect(await fetchResourceParents(pool, null, [A])).toEqual([]);
  });
});
