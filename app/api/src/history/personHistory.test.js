// loadPersonHistory against a scripted db: which reads it makes, and how it
// turns their rows into the answer. The SQL itself runs against PostgreSQL in
// contract-tests/personHistory.contract.test.js.

import { describe, it, expect, vi } from 'vitest';
import { loadPersonHistory, resourceOf, earliestEvent, PERIOD_LIMIT } from './personHistory.js';

const PERSON = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const ACC = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const R1 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
const R2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2';
const GONE = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb3';

// Answers each read by the table it reads from.
function scripted({ accounts = [], employment = [], events = [], holdings = [], resources = [] }) {
  const calls = [];
  const query = vi.fn(async (sql, params) => {
    calls.push({ sql, params });
    if (sql.includes('FROM "IdentityMembers"')) return { rows: accounts };
    if (sql.includes('FROM "EmploymentPeriods"')) return { rows: employment };
    if (sql.includes('FROM "AssignmentEvents"')) return { rows: events };
    if (sql.includes('FROM "ResourceAssignments"')) return { rows: holdings };
    if (sql.includes('FROM "Resources"')) return { rows: resources };
    throw new Error(`unexpected read: ${sql}`);
  });
  return { db: { query }, calls };
}
const account = { id: ACC, displayName: 'ann@example.com', system: 'Entra ID' };
const event = (eventType, occurredAt, resourceId = R1, over = {}) =>
  ({ principalId: ACC, resourceId, assignmentType: 'Direct', eventType, occurredAt, actorName: 'MS-PIM', resourceName: null, ...over });

describe('resourceOf', () => {
  const known = new Map([[R1, { id: R1, displayName: 'SG-Finance', resourceType: 'Group', deleted: false }]]);
  it('gives the record we hold', () => {
    expect(resourceOf(R1, known, new Map())).toEqual({ id: R1, displayName: 'SG-Finance', resourceType: 'Group', deleted: false, known: true });
  });
  it('falls back to the name the log gave, for a resource we never held', () => {
    expect(resourceOf(GONE, known, new Map([[GONE, 'Old project group']])))
      .toEqual({ id: GONE, displayName: 'Old project group', resourceType: null, deleted: true, known: false });
  });
  it('falls back to the id when the log gave no name either', () => {
    expect(resourceOf(GONE, known, new Map()).displayName).toBe(GONE);
  });
});

describe('earliestEvent', () => {
  it('is the first moment among the events, whatever their order', () => {
    expect(earliestEvent([{ occurredAt: '2026-12-10T00:00:00Z' }, { occurredAt: new Date('2026-12-09T08:00:00Z') }, { occurredAt: '2026-12-13T00:00:00Z' }]))
      .toBe('2026-12-09T08:00:00.000Z');
  });
  it('is empty without events', () => {
    expect(earliestEvent([])).toBeNull();
  });
});

describe('loadPersonHistory', () => {
  it('gives the employment periods with their manager, newest first as read', async () => {
    const { db, calls } = scripted({ employment: [
      { validFrom: '2026-01-01', validTo: null, department: 'Marketing', contextId: 'ctx-m', jobTitle: 'Lead', employeeType: 'Employee', companyName: 'Contoso', managerIdentityId: 'mgr-1', managerName: 'Bo Boss', system: 'Odoo' },
      { validFrom: '2024-03-01', validTo: '2026-01-01', department: 'Development', contextId: null, jobTitle: 'Engineer', employeeType: 'Employee', companyName: 'Contoso', managerIdentityId: null, managerName: null, system: 'Odoo' },
    ] });
    const out = await loadPersonHistory(db, PERSON);
    expect(out.employment).toEqual([
      { validFrom: '2026-01-01', validTo: null, department: 'Marketing', contextId: 'ctx-m', jobTitle: 'Lead', employeeType: 'Employee', companyName: 'Contoso', system: 'Odoo', manager: { id: 'mgr-1', displayName: 'Bo Boss' } },
      { validFrom: '2024-03-01', validTo: '2026-01-01', department: 'Development', contextId: null, jobTitle: 'Engineer', employeeType: 'Employee', companyName: 'Contoso', system: 'Odoo', manager: null },
    ]);
    expect(calls.find(c => c.sql.includes('FROM "EmploymentPeriods"')).params).toEqual([PERSON]);
  });

  it('reads no events or holdings for a person without accounts', async () => {
    const { db, calls } = scripted({});
    const out = await loadPersonHistory(db, PERSON);
    expect(out).toEqual({ accounts: [], employment: [], access: [], counts: { current: 0, ended: 0, startKnown: 0 }, sourcedSince: null, truncated: false });
    expect(calls).toHaveLength(2);
  });

  it('derives the access periods of the accounts and names their resources', async () => {
    const { db, calls } = scripted({
      accounts: [account],
      events: [event('Added', '2026-12-09T08:00:00Z'), event('Removed', '2026-12-13T09:00:00Z', GONE, { resourceName: 'Old project group' })],
      holdings: [{ principalId: ACC, resourceId: R1, assignmentType: 'Direct' }, { principalId: ACC, resourceId: R2, assignmentType: 'Eligible' }],
      resources: [
        { id: R1, displayName: 'SG-Finance', resourceType: 'Group', deleted: false },
        { id: R2, displayName: 'PIM-Admins', resourceType: 'Group', deleted: false },
      ],
    });
    const out = await loadPersonHistory(db, PERSON);
    expect(out.accounts).toEqual([account]);
    expect(out.access.map(p => [p.resource.displayName, p.assignmentType, p.from, p.to, p.current, p.startKnown])).toEqual([
      ['Old project group', 'Direct', null, '2026-12-13T09:00:00.000Z', false, false],
      ['SG-Finance', 'Direct', '2026-12-09T08:00:00.000Z', null, true, true],
      ['PIM-Admins', 'Eligible', null, null, true, false],
    ]);
    expect(out.access[0].resource).toMatchObject({ id: GONE, known: false, deleted: true });
    expect(out.access[1]).not.toHaveProperty('resourceId');
    expect(out.access[1].principalId).toBe(ACC);
    expect(out.counts).toEqual({ current: 2, ended: 1, startKnown: 1 });
    expect(out.sourcedSince).toBe('2026-12-09T08:00:00.000Z');
    expect(out.truncated).toBe(false);
    // Events and holdings are read for the person's accounts; resources for what the periods name.
    expect(calls.find(c => c.sql.includes('FROM "AssignmentEvents"')).params).toEqual([[ACC]]);
    expect(calls.find(c => c.sql.includes('FROM "ResourceAssignments"')).params).toEqual([[ACC]]);
    expect([...calls.find(c => c.sql.includes('FROM "Resources"')).params[0]].sort()).toEqual([R1, R2, GONE].sort());
  });

  it('reads only what the accounts hold themselves, and only what they still hold', async () => {
    const { db, calls } = scripted({ accounts: [account] });
    await loadPersonHistory(db, PERSON);
    const sql = calls.find(c => c.sql.includes('FROM "ResourceAssignments"')).sql;
    expect(sql).toContain(`"assignmentType" IN ('Direct','Eligible')`);
    expect(sql).toContain('"deletedAt" IS NULL');
  });

  it('cuts a very long history off and says so, while the counts cover all of it', async () => {
    const holdings = Array.from({ length: PERIOD_LIMIT + 5 }, (_, i) =>
      ({ principalId: ACC, resourceId: `r-${String(i).padStart(5, '0')}`, assignmentType: 'Direct' }));
    const { db } = scripted({ accounts: [account], holdings });
    const out = await loadPersonHistory(db, PERSON);
    expect(out.access).toHaveLength(PERIOD_LIMIT);
    expect(out.truncated).toBe(true);
    expect(out.counts.current).toBe(PERIOD_LIMIT + 5);
  });

  it('is not cut off at exactly the limit', async () => {
    const holdings = Array.from({ length: PERIOD_LIMIT }, (_, i) => ({ principalId: ACC, resourceId: `r-${i}`, assignmentType: 'Direct' }));
    const { db } = scripted({ accounts: [account], holdings });
    expect((await loadPersonHistory(db, PERSON)).truncated).toBe(false);
  });
});
