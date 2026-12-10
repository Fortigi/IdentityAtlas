// What a unit's people hold of its own resources. The SQL runs against
// PostgreSQL in contract-tests/contextUnitAccess.contract.test.js; here a fake
// db answers each statement by name.
import { describe, it, expect, vi } from 'vitest';
import { loadUnitAccess, holdingsByMember, strongest, UNIT_ACCESS_SQL, MAX_UNIT_PEOPLE, MAX_UNIT_RESOURCES } from './unitAccess.js';

const S = UNIT_ACCESS_SQL;

function fakeDb(answers) {
  const byName = new Map(Object.entries(S).map(([name, sql]) => [sql, name]));
  return { query: vi.fn(async (sql) => ({ rows: answers[byName.get(sql)] ?? [] })) };
}

describe('strongest', () => {
  it('keeps Direct over Indirect over Eligible, and governed when either row is', () => {
    expect(strongest(undefined, { how: 'Eligible', governed: false })).toEqual({ how: 'Eligible', governed: false });
    expect(strongest({ how: 'Indirect', governed: true }, { how: 'Direct', governed: false })).toEqual({ how: 'Direct', governed: true });
    expect(strongest({ how: 'Direct', governed: false }, { how: 'Eligible', governed: false })).toEqual({ how: 'Direct', governed: false });
    expect(strongest({ how: 'Indirect', governed: false }, { how: 'Indirect', governed: true })).toEqual({ how: 'Indirect', governed: true });
  });
});

describe('holdingsByMember', () => {
  it('gives each member what any of their accounts holds, the strongest way', () => {
    const accounts = [{ memberId: 'ines', principalId: 'a1' }, { memberId: 'ines', principalId: 'a2' }, { memberId: 'acct', principalId: 'acct' }];
    const rows = [
      { principalId: 'a1', resourceId: 'g', assignmentType: 'Indirect', governed: false },
      { principalId: 'a2', resourceId: 'g', assignmentType: 'Direct', governed: null },
      { principalId: 'acct', resourceId: 'f', assignmentType: 'Eligible', governed: true },
      { principalId: 'stranger', resourceId: 'g', assignmentType: 'Direct', governed: false },
    ];
    expect(holdingsByMember(rows, accounts)).toEqual({
      ines: { g: { how: 'Direct', governed: false } },
      acct: { f: { how: 'Eligible', governed: true } },
    });
  });
});

describe('loadUnitAccess', () => {
  it('is empty for a unit without a resource half, and reads nothing more', async () => {
    const db = fakeDb({});
    expect(await loadUnitAccess(db, 'u')).toEqual({ resourceContexts: [], people: [], resources: [], holdings: {}, others: {}, unheld: 0, truncated: false });
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(db.query).toHaveBeenCalledWith(S.RESOURCE_HALVES_SQL, ['u']);
  });

  it('reads the people with their role, the resources, who holds what, and who else does', async () => {
    const db = fakeDb({
      RESOURCE_HALVES_SQL: [{ id: 'res', displayName: 'Pentest · Resources' }],
      PEOPLE_SQL: [
        { id: 'ines', memberType: 'Identity', displayName: 'Ines', roleNames: ['Project manager', 3] },
        { id: 'acct', memberType: 'Principal', displayName: 'svc-scan', roleNames: null },
      ],
      RESOURCES_SQL: [{ id: 'g', displayName: 'prj-pentest', resourceType: 'Group', system: 'Entra ID' }],
      ACCOUNTS_SQL: [{ memberId: 'ines', principalId: 'a1' }, { memberId: 'acct', principalId: 'acct' }],
      ASSIGNMENTS_SQL: [{ principalId: 'a1', resourceId: 'g', assignmentType: 'Direct', governed: false }],
      OTHERS_SQL: [{ resourceId: 'g', others: 4 }],
    });
    const out = await loadUnitAccess(db, 'u');
    expect(out).toEqual({
      resourceContexts: [{ id: 'res', displayName: 'Pentest · Resources' }],
      people: [
        { id: 'ines', kind: 'identity', displayName: 'Ines', roleNames: ['Project manager'] },
        { id: 'acct', kind: 'user', displayName: 'svc-scan', roleNames: [] },
      ],
      resources: [{ id: 'g', displayName: 'prj-pentest', resourceType: 'Group', system: 'Entra ID' }],
      holdings: { ines: { g: { how: 'Direct', governed: false } } },
      others: { g: 4 },
      unheld: 0,
      truncated: false,
    });
    expect(db.query).toHaveBeenCalledWith(S.RESOURCES_SQL, [['res']]);
    expect(db.query).toHaveBeenCalledWith(S.ACCOUNTS_SQL, [['ines', 'acct']]);
    expect(db.query).toHaveBeenCalledWith(S.ASSIGNMENTS_SQL, [['g'], ['a1', 'acct']]);
    expect(db.query).toHaveBeenCalledWith(S.OTHERS_SQL, [['g'], ['a1', 'acct'], ['ines', 'acct']]);
  });

  it('leaves out a resource nobody holds, inside or out, and counts it', async () => {
    const db = fakeDb({
      RESOURCE_HALVES_SQL: [{ id: 'res' }],
      PEOPLE_SQL: [{ id: 'ines', memberType: 'Identity', displayName: 'Ines' }],
      RESOURCES_SQL: [{ id: 'mine' }, { id: 'theirs' }, { id: 'folder' }, { id: 'zero' }],
      ACCOUNTS_SQL: [{ memberId: 'ines', principalId: 'a1' }],
      ASSIGNMENTS_SQL: [{ principalId: 'a1', resourceId: 'mine', assignmentType: 'Direct', governed: false }],
      OTHERS_SQL: [{ resourceId: 'theirs', others: 2 }, { resourceId: 'zero', others: 0 }],
    });
    const out = await loadUnitAccess(db, 'u');
    expect(out.resources.map(r => r.id)).toEqual(['mine', 'theirs']);
    expect(out.unheld).toBe(2);
  });

  it('stops before the holdings when there are no people or no resources', async () => {
    const db = fakeDb({ RESOURCE_HALVES_SQL: [{ id: 'res', displayName: 'R' }], RESOURCES_SQL: [{ id: 'g', displayName: 'G' }] });
    const out = await loadUnitAccess(db, 'u');
    expect(out).toMatchObject({ people: [], resources: [{ id: 'g' }], holdings: {}, others: {} });
    expect(db.query).toHaveBeenCalledTimes(3);
  });

  it('cuts the people and the resources at their limits and says so', async () => {
    const people = Array.from({ length: MAX_UNIT_PEOPLE + 1 }, (_, i) => ({ id: `p${i}`, memberType: 'Identity', displayName: `P${i}` }));
    const db = fakeDb({ RESOURCE_HALVES_SQL: [{ id: 'res' }], PEOPLE_SQL: people, RESOURCES_SQL: [{ id: 'g' }] });
    const out = await loadUnitAccess(db, 'u');
    expect(out.people).toHaveLength(MAX_UNIT_PEOPLE);
    expect(out.truncated).toBe(true);
    const resources = Array.from({ length: MAX_UNIT_RESOURCES + 1 }, (_, i) => ({ id: `r${i}` }));
    const db2 = fakeDb({ RESOURCE_HALVES_SQL: [{ id: 'res' }], PEOPLE_SQL: [people[0]], RESOURCES_SQL: resources });
    const out2 = await loadUnitAccess(db2, 'u');
    expect(out2.resources.length + out2.unheld).toBe(MAX_UNIT_RESOURCES);
    expect(out2.truncated).toBe(true);
  });

  it('counts the others apart from the unit\'s own accounts and persons, a person once', () => {
    expect(S.OTHERS_SQL).toContain('COUNT(DISTINCT COALESCE(im."identityId", ra."principalId"))');
    expect(S.OTHERS_SQL).toContain('NOT (ra."principalId" = ANY($2::uuid[]))');
    expect(S.ASSIGNMENTS_SQL).not.toContain('IdentityMembers');
  });
});
