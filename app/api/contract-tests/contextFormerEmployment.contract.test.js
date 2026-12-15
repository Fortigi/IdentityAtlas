// Contract test — former members from an HR source's employment history
// (EmploymentPeriods, migration 131), over the real app and PostgreSQL:
// GET /api/contexts/:id/people lists as "left" everyone whose stints in the unit
// have all ended and whom the unit does not list now, with the last stint, how
// many there were and where the record takes them next. Periods that touch are
// one stint; a reporting-lines node goes by the period's manager, within its own
// HR system. Organisation knowledge is off (the default): no claim is involved.
//
// Invented people only. Everything hangs off its own systems and is deleted in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent;
let pool;
let hr;
let otherHr;
const u = () => randomUUID();
const ctx = { dept: u(), other: u(), node: u(), accountNode: u(), accounts: u() };
const p = { ann: u(), ben: u(), cas: u(), dee: u(), eli: u(), fay: u(), gus: u(), mia: u(), noa: u(), ole: u(), pia: u() };
const q = (sql, params) => pool.query(sql, params);

const person = (id, name) => q(`INSERT INTO "Identities" (id, "displayName", "systemId") VALUES ($1, $2, $3)`, [id, name, hr]);
const listed = (contextId, id) => q(
  `INSERT INTO "ContextMembers" ("contextId", "memberId", "memberType", "addedBy") VALUES ($1, $2, 'Identity', 'sync')`, [contextId, id]);
const period = (identityId, from, to, o = {}) => q(
  `INSERT INTO "EmploymentPeriods" ("systemId", "identityId", "validFrom", "validTo", department, "contextId", "jobTitle", "managerIdentityId")
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
  [o.systemId ?? hr, identityId, from, to, o.department ?? 'Contract Support', o.contextId === undefined ? ctx.dept : o.contextId, o.jobTitle ?? null, o.manager ?? null]);
const unit = (id, name, o = {}) => q(
  `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "contextCategory", "displayName", "scopeSystemId", "externalId", "sourceAlgorithmId")
   VALUES ($1, $2, $3, $4, 'OrganizationalUnit', $5, $6, $7, $8)`,
  [id, o.variant ?? 'synced', o.targetType ?? 'Identity', o.contextType ?? 'Department', name, hr, o.externalId ?? `contract-${id}`, o.algorithmId ?? null]);
// The plugin's own row when the database has one (seeded at startup), else one made here and removed again.
const madeAlgorithms = [];
async function algorithmId(name, targetType) {
  const found = (await q(`SELECT id FROM "ContextAlgorithms" WHERE name = $1`, [name])).rows[0];
  if (found) return found.id;
  const id = u();
  await q(`INSERT INTO "ContextAlgorithms" (id, name, "displayName", "targetType") VALUES ($1, $2, $2, $3)`, [id, name, targetType]);
  madeAlgorithms.push(id);
  return id;
}

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  const system = async (name) => (await q(`INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING id`, [name])).rows[0].id;
  hr = await system('Former employment contract HR');
  otherHr = await system('Former employment contract other HR');
  await unit(ctx.dept, 'Contract Support');
  await unit(ctx.other, 'Contract Sales');
  await unit(ctx.node, 'Team lead (Mia Manager)', { variant: 'generated', contextType: 'ManagerHierarchy', externalId: p.mia, algorithmId: await algorithmId('person-manager-hierarchy', 'Identity') });
  // The same shape built by the ACCOUNTS plugin: its node id is an account, never a person's manager.
  await unit(ctx.accountNode, 'Accounts team lead (Mia Manager)', { variant: 'generated', contextType: 'ManagerHierarchy', externalId: p.pia, algorithmId: await algorithmId('manager-hierarchy', 'Principal') });
  await unit(ctx.accounts, 'Contract accounts unit', { targetType: 'Principal' });
  for (const [id, name] of [[p.ann, 'Ann Moved'], [p.ben, 'Ben Twice'], [p.cas, 'Cas Current'], [p.dee, 'Dee Back'], [p.eli, 'Eli Open'],
    [p.fay, 'Fay Listed'], [p.gus, 'Gus Elsewhere'], [p.mia, 'Mia Manager'], [p.noa, 'Noa Next'], [p.ole, 'Ole Other'], [p.pia, 'Pia Other']]) await person(id, name);

  // Ann: two periods that touch (one stint, the title changed), then Sales under Noa.
  await period(p.ann, '2020-01-01', '2022-01-01', { jobTitle: 'Support Agent', manager: p.mia });
  await period(p.ann, '2022-01-01', '2024-01-01', { jobTitle: 'Support Engineer', manager: p.noa });
  await period(p.ann, '2024-01-01', null, { department: 'Contract Sales', contextId: ctx.other, jobTitle: 'Account Manager', manager: p.noa });
  // Ben: in it, away, in it again, and then the record ends.
  await period(p.ben, '2018-01-01', '2019-01-01', { jobTitle: 'Intern' });
  await period(p.ben, '2019-01-01', '2021-01-01', { department: 'Contract Sales', contextId: ctx.other });
  await period(p.ben, '2021-01-01', '2023-01-01', { jobTitle: 'Support Lead' });
  // Cas: in it now. Dee: left once and is back. Eli: the period ends in the future.
  await period(p.cas, '2020-01-01', null); await listed(ctx.dept, p.cas);
  await period(p.dee, '2020-01-01', '2021-01-01'); await period(p.dee, '2023-01-01', null); await listed(ctx.dept, p.dee);
  await period(p.eli, '2020-01-01', '2999-01-01');
  // Fay: every period ended, but the unit still lists her — the list is not overruled.
  await period(p.fay, '2020-01-01', '2021-01-01'); await listed(ctx.dept, p.fay);
  // Gus reported to Mia in ANOTHER HR system, in no unit of this one.
  await period(p.gus, '2020-01-01', '2021-01-01', { systemId: otherHr, contextId: null, manager: p.mia });
  // Ole reported to Pia until the record ended; the only node named after Pia was built by the ACCOUNTS plugin.
  await period(p.ole, '2020-01-01', '2021-01-01', { contextId: null, manager: p.pia });
  // An account-based unit that a period points at has no sourced former members.
  await period(p.gus, '2019-01-01', '2020-01-01', { contextId: ctx.accounts });
});

afterAll(async () => {
  await q(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [Object.values(ctx)]);
  await q(`DELETE FROM "Identities" WHERE id = ANY($1::uuid[])`, [Object.values(p)]);
  await q(`DELETE FROM "ContextAlgorithms" WHERE id = ANY($1::uuid[])`, [madeAlgorithms]);
  await q(`DELETE FROM "Systems" WHERE id = ANY($1::int[])`, [[hr, otherHr]]);
  await pool.end();
  delete process.env.USE_SQL;
});

const people = async (contextId, query = '') => (await agent.get(`/api/contexts/${contextId}/people${query}`)).body;

describe('former members from the employment history', () => {
  it('a department: those whose stints all ended and whom the unit does not list', async () => {
    const r = await people(ctx.dept, '?filter=former');
    expect(r.data.map(x => [x.displayName, x.status])).toEqual([['Ann Moved', 'left'], ['Ben Twice', 'left']]);
    expect(r.counts).toMatchObject({ current: 3, former: 2, all: 5 });
    const [ann, ben] = r.data;
    expect(ann).toMatchObject({ identityId: p.ann, former: true, sources: ['hr'], claims: [] });
    expect(ann.employment).toEqual({
      from: '2020-01-01', to: '2024-01-01', stints: 1, jobTitle: 'Support Engineer', by: 'unit',
      next: { department: 'Contract Sales', contextId: ctx.other, managerIdentityId: p.noa, managerName: 'Noa Next' },
    });
    expect(ben.employment).toEqual({ from: '2021-01-01', to: '2023-01-01', stints: 2, jobTitle: 'Support Lead', by: 'unit', next: null });
  });

  it('the current filter lists nobody former, and the search narrows the former', async () => {
    const current = await people(ctx.dept);
    expect(current.data.map(x => x.displayName)).toEqual(['Cas Current', 'Dee Back', 'Fay Listed']);
    expect(current.data.every(x => x.employment === null && x.status === 'current')).toBe(true);
    const found = await people(ctx.dept, '?filter=former&search=twice');
    expect(found.data.map(x => x.displayName)).toEqual(['Ben Twice']);
    expect(found.counts.former).toBe(1);
  });

  it('a reporting-lines node: those who reported to its manager, in its own HR system', async () => {
    const r = await people(ctx.node, '?filter=former');
    expect(r.data.map(x => x.displayName)).toEqual(['Ann Moved']);
    expect(r.data[0].employment).toMatchObject({ from: '2020-01-01', to: '2022-01-01', stints: 1, jobTitle: 'Support Agent', by: 'manager' });
    expect(r.data[0].employment.next).toMatchObject({ managerName: 'Noa Next', department: 'Contract Support' });
  });

  it('a node the accounts plugin built is not read by its manager, whatever its type says', async () => {
    // Read by its type alone, Ole (who reported to Pia, and whose record ended) would be former here.
    const r = await people(ctx.accountNode, '?filter=former');
    expect(r.data).toEqual([]);
  });

  it('a unit of accounts has no sourced former members', async () => {
    const r = await people(ctx.accounts, '?filter=former');
    expect(r.data).toEqual([]);
    expect(r.counts.former).toBe(0);
  });
});
