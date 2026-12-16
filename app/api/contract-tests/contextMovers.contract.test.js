// Contract test — GET /api/contexts/:id/movers over the real app and PostgreSQL:
// who joined and left a unit (EmploymentPeriods), what they gained and lost
// shortly after (AssignmentEvents), against the rest of the tree
// (contexts/movers.js, contexts/moverSignals.js).
//
//   Movers company
//   ├─ dev     joined 20 days ago from sales: j1 j2 j3 · hired 19 days ago: hire · long there: stay
//   └─ sales   left 20 days ago for dev: j1 j2 j3 · left 300 days ago: gone · long there: o1 o2 o3 o4
//
//   dev group     added to j1 j2 on their day 5, to hire on their day 6, and to j3 after a rebuild;
//                 j3 does not hold it today                       → 4 of 4 gained, exception j3
//   all staff     added to j1 j2 and to everybody else the same day → no pattern
//   sales group   removed from j1 (day 3) and j2 (day 10); j3 still holds it through a group
//                                                                  → 2 of 3 lost, exception j3
//
// Days are counted from today, as the endpoint does. The people are invented;
// every row belongs to this file's own system and afterAll removes it.

import { randomUUID as uuid } from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent, pool, systemId;
const run = (sql, params) => pool.query(sql, params);
const NAMES = ['j1', 'j2', 'j3', 'hire', 'stay', 'gone', 'o1', 'o2', 'o3', 'o4'];
const person = Object.fromEntries(NAMES.map(n => [n, uuid()]));
const account = Object.fromEntries(NAMES.map(n => [n, uuid()]));
const ctx = { root: uuid(), dev: uuid(), sales: uuid(), accounts: uuid() };
const res = { dev: uuid(), all: uuid(), sales: uuid() };

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const MOVED = day(-20);

const unit = (id, name, parent = null, targetType = 'Identity') => run(
  `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "contextCategory", "displayName", "scopeSystemId", "externalId", "parentContextId")
   VALUES ($1, 'synced', $2, 'Department', 'OrganizationalUnit', $3, $4, $5, $6)`, [id, targetType, name, systemId, `movers-${id}`, parent]);
const employed = (who, contextId, department, from, to = null) => run(
  `INSERT INTO "EmploymentPeriods" ("systemId", "identityId", "validFrom", "validTo", department, "contextId") VALUES ($1, $2, $3, $4, $5, $6)`,
  [systemId, person[who], from, to, department, contextId]);
const changed = (who, resourceId, eventType, daysAfterMove, time = '12:00:00') => run(
  `INSERT INTO "AssignmentEvents" ("systemId", "externalId", "resourceId", "principalId", "eventType", "occurredAt") VALUES ($1, $2, $3, $4, $5, $6)`,
  [systemId, `movers-${uuid()}`, resourceId, account[who], eventType, `${day(-20 + daysAfterMove)}T${time}Z`]);
const holds = (who, resourceId, assignmentType = 'Direct') => run(
  `INSERT INTO "ResourceAssignments" ("systemId", "resourceId", "principalId", "assignmentType") VALUES ($1, $2, $3, $4)`,
  [systemId, resourceId, account[who], assignmentType]);

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  systemId = (await run(`INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'Movers contract') RETURNING id`)).rows[0].id;
  for (const n of NAMES) {
    await run(`INSERT INTO "Identities" (id, "displayName", "systemId") VALUES ($1, $2, $3)`, [person[n], `Movers ${n}`, systemId]);
    await run(`INSERT INTO "Principals" (id, "systemId", "externalId", "displayName", "principalType") VALUES ($1, $2, $3, $4, 'User')`,
      [account[n], systemId, `movers-${account[n]}`, `Movers ${n} account`]);
    await run(`INSERT INTO "IdentityMembers" ("identityId", "principalId") VALUES ($1, $2)`, [person[n], account[n]]);
  }
  await unit(ctx.root, 'Movers company');
  await unit(ctx.dev, 'Movers dev', ctx.root);
  await unit(ctx.sales, 'Movers sales', ctx.root);
  await unit(ctx.accounts, 'Movers accounts', null, 'Principal');
  const member = (contextId, who) => run(
    `INSERT INTO "ContextMembers" ("contextId", "memberId", "memberType", "addedBy") VALUES ($1, $2, 'Identity', 'sync')`, [contextId, person[who]]);
  for (const n of ['j1', 'j2', 'j3', 'hire', 'stay']) await member(ctx.dev, n);
  for (const n of ['o1', 'o2', 'o3', 'o4']) await member(ctx.sales, n);

  for (const n of ['j1', 'j2', 'j3']) {
    await employed(n, ctx.sales, 'Movers sales', '2020-01-01', MOVED);
    await employed(n, ctx.dev, 'Movers dev', MOVED);
  }
  await employed('hire', ctx.dev, 'Movers dev', day(-19));
  await employed('stay', ctx.dev, 'Movers dev', '2020-01-01');
  await employed('gone', ctx.sales, 'Movers sales', '2020-01-01', day(-300));
  for (const n of ['o1', 'o2', 'o3', 'o4']) await employed(n, ctx.sales, 'Movers sales', '2020-01-01');

  for (const [id, name] of [[res.dev, 'Movers dev group'], [res.all, 'Movers all staff'], [res.sales, 'Movers sales group']]) {
    await run(`INSERT INTO "Resources" (id, "systemId", "externalId", "displayName", "resourceType") VALUES ($1, $2, $3, $4, 'Group')`, [id, systemId, `movers-${id}`, name]);
  }
  // A change the day before the move: outside every window, and it makes the log start early enough.
  await changed('stay', res.sales, 'Added', -1);
  await changed('j1', res.dev, 'Added', 5); await changed('j2', res.dev, 'Added', 5); await changed('hire', res.dev, 'Added', 7);
  await changed('j3', res.dev, 'Removed', 5, '12:00:00'); await changed('j3', res.dev, 'Added', 5, '12:00:09');
  for (const n of ['j1', 'j2', 'stay', 'o1', 'o2', 'o3', 'o4']) await changed(n, res.all, 'Added', 5);
  await changed('j1', res.sales, 'Removed', 3); await changed('j2', res.sales, 'Removed', 10);

  for (const n of ['j1', 'j2', 'hire']) await holds(n, res.dev);
  for (const n of ['j1', 'j2', 'stay', 'o1', 'o2', 'o3', 'o4']) await holds(n, res.all);
  await holds('j3', res.sales, 'Indirect');
});

afterAll(async () => {
  await run(`DELETE FROM "AssignmentEvents" WHERE "systemId" = $1`, [systemId]);
  await run(`DELETE FROM "ResourceAssignments" WHERE "systemId" = $1`, [systemId]);
  await run(`DELETE FROM "EmploymentPeriods" WHERE "systemId" = $1`, [systemId]);
  await run(`DELETE FROM "ContextMembers" WHERE "contextId" = ANY($1::uuid[])`, [Object.values(ctx)]);
  await run(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [[ctx.dev, ctx.sales, ctx.accounts, ctx.root]]);
  await run(`DELETE FROM "IdentityMembers" WHERE "identityId" = ANY($1::uuid[])`, [Object.values(person)]);
  await run(`DELETE FROM "Identities" WHERE id = ANY($1::uuid[])`, [Object.values(person)]);
  await run(`DELETE FROM "Principals" WHERE id = ANY($1::uuid[])`, [Object.values(account)]);
  await run(`DELETE FROM "Resources" WHERE id = ANY($1::uuid[])`, [Object.values(res)]);
  await run(`DELETE FROM "Systems" WHERE id = $1`, [systemId]);
  await pool.end();
  delete process.env.USE_SQL;
});

const movers = (id, query = '') => agent.get(`/api/contexts/${id}/movers${query}`);
const pattern = (side, resourceId) => side.patterns.find(p => p.resourceId === resourceId);
const ids = (people) => people.map(p => p.identityId).sort();
const of = (...names) => names.map(n => person[n]).sort();

describe('GET /api/contexts/:id/movers', () => {
  it('lists who joined, with the day and where the record had them before', async () => {
    const { status, body } = await movers(ctx.dev);
    expect(status).toBe(200);
    expect(body.context).toEqual({ id: ctx.dev, displayName: 'Movers dev' });
    expect(body.tree).toEqual({ id: ctx.root, displayName: 'Movers company' });
    expect(body.joiners).toMatchObject({ total: 4, measured: 4, truncated: false });
    expect(body.joiners.people[0]).toEqual({ identityId: person.hire, displayName: 'Movers hire', date: day(-19), from: null });
    expect(ids(body.joiners.people)).toEqual(of('j1', 'j2', 'j3', 'hire'));
    expect(body.joiners.people.find(p => p.identityId === person.j1)).toMatchObject({
      date: MOVED, from: { department: 'Movers sales', contextId: ctx.sales, managerIdentityId: null, managerName: null },
    });
    expect(body.leavers).toMatchObject({ total: 0, measured: 0, people: [] });
    expect(body.window).toMatchObject({ days: 90, since: 365 });
    expect(new Date(body.window.logSince).getTime()).toBeLessThanOrEqual(new Date(`${day(-21)}T12:00:00Z`).getTime());
  });

  it('what the joiners gained: all four the dev group (a rebuild counts as gained), against nobody else', async () => {
    const { body } = await movers(ctx.dev);
    // The others: stay and o1–o4. "gone" is in no unit any more.
    expect(body.gained.others).toBe(5);
    expect(pattern(body.gained, res.dev)).toMatchObject({
      displayName: 'Movers dev group', resourceType: 'Group', system: 'Movers contract', deleted: false,
      changed: 4, of: 4, otherChanged: 0, others: 5, share: 1, otherShare: 0, medianDays: 5,
      exceptions: [{ identityId: person.j3, displayName: 'Movers j3' }], exceptionsTotal: 1,
    });
  });

  it('what everybody got the same day is no pattern, and comes after the real one', async () => {
    const { body } = await movers(ctx.dev);
    expect(pattern(body.gained, res.all)).toMatchObject({ changed: 2, of: 4, otherChanged: 5, others: 5, share: 0.5, otherShare: 1, strength: 0, level: 'weak' });
    expect(body.gained.patterns.map(p => p.resourceId)).toEqual([res.dev, res.all]);
    expect(body.gained.total).toBe(2);
    expect(body.lost.patterns).toEqual([]);
  });

  it('who left, where to, and what they lost; who still holds it through a group is the exception', async () => {
    const { body } = await movers(ctx.sales, '?days=30');
    expect(body.leavers).toMatchObject({ total: 4, measured: 3 }); // "gone" left before the log reaches
    expect(ids(body.leavers.people)).toEqual(of('j1', 'j2', 'j3', 'gone'));
    expect(body.leavers.people.find(p => p.identityId === person.gone).to).toBeNull();
    expect(body.leavers.people.find(p => p.identityId === person.j2).to).toMatchObject({ department: 'Movers dev', contextId: ctx.dev });
    expect(body.lost.patterns).toHaveLength(1);
    expect(body.lost.patterns[0]).toMatchObject({
      resourceId: res.sales, changed: 2, of: 3, otherChanged: 0, medianDays: 6.5,
      exceptions: [{ identityId: person.j3, displayName: 'Movers j3' }], exceptionsTotal: 1,
    });
    expect(body.joiners.total).toBe(0);
  });

  it('a window that closes before the change sees nothing', async () => {
    const { body } = await movers(ctx.dev, '?days=4');
    expect(body.joiners).toMatchObject({ total: 4, measured: 4 });
    expect(body.gained.patterns).toEqual([]);
    const five = await movers(ctx.dev, '?days=5');
    expect(pattern(five.body.gained, res.dev)).toMatchObject({ changed: 3, of: 4 }); // the hire's came on their day 6
  });

  it('a look-back that ends before the move sees no movers', async () => {
    const { body } = await movers(ctx.dev, '?since=10');
    expect(body.joiners.total).toBe(0);
    expect(body.gained).toMatchObject({ total: 0, patterns: [] });
  });

  it('with a counterpart: only who came from it', async () => {
    const { body } = await movers(ctx.dev, `?other=${ctx.sales}`);
    expect(body.other).toEqual({ id: ctx.sales, displayName: 'Movers sales' });
    expect(ids(body.joiners.people)).toEqual(of('j1', 'j2', 'j3'));
    expect(pattern(body.gained, res.dev)).toMatchObject({ changed: 3, of: 3, others: 6 }); // the hire is one of the others now
    const none = await movers(ctx.dev, `?other=${ctx.root}`);
    expect(none.body.joiners.total).toBe(0);
  });

  it('refuses a unit of accounts, a counterpart that is no id, and one that does not exist', async () => {
    expect((await movers(ctx.accounts)).status).toBe(400);
    expect((await movers(ctx.dev, '?other=sales')).status).toBe(400);
    expect((await movers(ctx.dev, `?other=${uuid()}`)).status).toBe(404);
    expect((await movers(uuid())).status).toBe(404);
  });
});
