// Contract test — GET /api/contexts/:id/reevaluation over the real app and
// PostgreSQL: what former members of a unit still hold that belongs to it
// (contexts/reevaluation.js, on top of resourceLinks, contextLinks and
// employmentHistory).
//
//   Reeval company
//   ├─ it (10 members)          all hold "dep it" and "tool" and "vpn"
//   │   └─ it team: sub         left it for the team under it 90 days ago; holds "dep it"
//   └─ sec (40 members)         6 of them hold "tool"; all hold "vpn"
//        + moved  (left it 60 days ago)   holds "dep it", "tool", "vpn"
//        + recent (left it 10 days ago)   holds "dep it"
//        + clean  (left it 100 days ago)  holds only "vpn"
//   gone (record ended 400 days ago, in no unit)   holds "dep it" through a group, and "vpn"
//
//   dep it   11 of 11 against 2 of 43   strong    → moved and gone are flagged; sub is
//                                                   explained (still under it); recent waits
//   tool     10 of 11 against 7 of 43   moderate  → moved is flagged only with level=moderate
//   vpn      everybody                  weak      → never
//
// Days are counted from today. The people are invented; every row hangs off this
// file's own system and afterAll removes it.

import { randomUUID as newId } from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent, pool, systemId;
const sql = (text, params) => pool.query(text, params);
const names = [
  ...Array.from({ length: 10 }, (_, i) => `it${i}`), ...Array.from({ length: 40 }, (_, i) => `sec${i}`),
  'sub', 'moved', 'recent', 'clean', 'gone',
];
const person = Object.fromEntries(names.map(n => [n, newId()]));
const account = Object.fromEntries(names.map(n => [n, newId()]));
const ctx = { root: newId(), it: newId(), team: newId(), sec: newId(), accounts: newId() };
const res = { dep: newId(), tool: newId(), vpn: newId() };
const ago = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const IT = names.filter(n => n.startsWith('it'));
const SEC = names.filter(n => n.startsWith('sec'));

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  systemId = (await sql(`INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'Reeval contract') RETURNING id`)).rows[0].id;
  for (const n of names) {
    await sql(`INSERT INTO "Identities" (id, "displayName", "systemId") VALUES ($1, $2, $3)`, [person[n], `Reeval ${n}`, systemId]);
    await sql(`INSERT INTO "Principals" (id, "systemId", "externalId", "displayName", "principalType") VALUES ($1, $2, $3, $4, 'User')`,
      [account[n], systemId, `reeval-${account[n]}`, `Reeval ${n} account`]);
    await sql(`INSERT INTO "IdentityMembers" ("identityId", "principalId") VALUES ($1, $2)`, [person[n], account[n]]);
  }
  const unit = (id, name, parent, targetType = 'Identity') => sql(
    `INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "contextCategory", "displayName", "scopeSystemId", "externalId", "parentContextId")
     VALUES ($1, 'synced', $2, 'Department', 'OrganizationalUnit', $3, $4, $5, $6)`, [id, targetType, name, systemId, `reeval-${id}`, parent]);
  await unit(ctx.root, 'Reeval company', null);
  await unit(ctx.it, 'Reeval it', ctx.root);
  await unit(ctx.team, 'Reeval it team', ctx.it);
  await unit(ctx.sec, 'Reeval sec', ctx.root);
  await unit(ctx.accounts, 'Reeval accounts', null, 'Principal');
  const inUnit = (contextId, who) => sql(
    `INSERT INTO "ContextMembers" ("contextId", "memberId", "memberType", "addedBy") VALUES ($1, $2, 'Identity', 'sync')`, [contextId, person[who]]);
  for (const n of IT) await inUnit(ctx.it, n);
  for (const n of [...SEC, 'moved', 'recent', 'clean']) await inUnit(ctx.sec, n);
  await inUnit(ctx.team, 'sub');

  const worked = (who, contextId, from, to = null) => sql(
    `INSERT INTO "EmploymentPeriods" ("systemId", "identityId", "validFrom", "validTo", department, "contextId") VALUES ($1, $2, $3, $4, $5, $6)`,
    [systemId, person[who], from, to, contextId === ctx.it ? 'Reeval it' : 'Reeval other', contextId]);
  for (const [who, days, next] of [['moved', 60, ctx.sec], ['recent', 10, ctx.sec], ['clean', 100, ctx.sec], ['sub', 90, ctx.team], ['gone', 400, null]]) {
    await worked(who, ctx.it, '2020-01-01', ago(days));
    if (next) await worked(who, next, ago(days));
  }

  for (const [id, name] of [[res.dep, 'Reeval dep it'], [res.tool, 'Reeval tool'], [res.vpn, 'Reeval vpn']]) {
    await sql(`INSERT INTO "Resources" (id, "systemId", "externalId", "displayName", "resourceType") VALUES ($1, $2, $3, $4, 'Group')`, [id, systemId, `reeval-${id}`, name]);
  }
  const has = (who, resourceId, assignmentType = 'Direct') => sql(
    `INSERT INTO "ResourceAssignments" ("systemId", "resourceId", "principalId", "assignmentType") VALUES ($1, $2, $3, $4)`,
    [systemId, resourceId, account[who], assignmentType]);
  for (const n of [...IT, 'sub', 'moved', 'recent']) await has(n, res.dep);
  await has('gone', res.dep, 'Indirect');
  for (const n of [...IT, ...SEC.slice(0, 6), 'moved']) await has(n, res.tool);
  for (const n of [...IT, ...SEC, 'moved', 'clean', 'gone']) await has(n, res.vpn);
});

afterAll(async () => {
  await sql(`DELETE FROM "ResourceAssignments" WHERE "systemId" = $1`, [systemId]);
  await sql(`DELETE FROM "EmploymentPeriods" WHERE "systemId" = $1`, [systemId]);
  await sql(`DELETE FROM "ContextMembers" WHERE "contextId" = ANY($1::uuid[])`, [Object.values(ctx)]);
  await sql(`DELETE FROM "Contexts" WHERE id = ANY($1::uuid[])`, [[ctx.team, ctx.it, ctx.sec, ctx.accounts, ctx.root]]);
  await sql(`DELETE FROM "IdentityMembers" WHERE "identityId" = ANY($1::uuid[])`, [Object.values(person)]);
  await sql(`DELETE FROM "Identities" WHERE id = ANY($1::uuid[])`, [Object.values(person)]);
  await sql(`DELETE FROM "Principals" WHERE id = ANY($1::uuid[])`, [Object.values(account)]);
  await sql(`DELETE FROM "Resources" WHERE id = ANY($1::uuid[])`, [Object.values(res)]);
  await sql(`DELETE FROM "Systems" WHERE id = $1`, [systemId]);
  await pool.end();
  delete process.env.USE_SQL;
});

const flagsOf = (query = '') => agent.get(`/api/contexts/${ctx.it}/reevaluation${query}`);
const pairs = (body) => body.flags.map(f => [f.displayName, f.resource.displayName]);

describe('GET /api/contexts/:id/reevaluation', () => {
  it('flags what former members still hold of the unit\'s own, longest gone first', async () => {
    const { status, body } = await flagsOf();
    expect(status).toBe(200);
    expect(body.context).toEqual({ id: ctx.it, displayName: 'Reeval it' });
    expect(body.tree).toEqual({ id: ctx.root, displayName: 'Reeval company' });
    expect(body).toMatchObject({
      grace: 30, level: 'strong', since: ago(30), former: { total: 5, inGrace: 1, considered: 4 },
      linked: 1, resources: 1, resourcesTruncated: false, explained: 1, total: 2, truncated: false,
    });
    expect(pairs(body)).toEqual([['Reeval gone', 'Reeval dep it'], ['Reeval moved', 'Reeval dep it']]);
  });

  it('a flag carries the person, when they left and where to, the link\'s numbers and the accounts', async () => {
    const { body } = await flagsOf();
    const [gone, moved] = body.flags;
    expect(moved).toMatchObject({
      identityId: person.moved, left: ago(60), daysSince: 60, next: { department: 'Reeval other', contextId: ctx.sec },
      resource: { id: res.dep, displayName: 'Reeval dep it', resourceType: 'Group', system: 'Reeval contract' },
      link: { strength: 0.587, level: 'strong', holders: 11, members: 11, share: 1, otherShare: 0.047 },
      accounts: [{ principalId: account.moved, assignmentType: 'Direct' }],
    });
    expect(moved.explanation).toBe(`Reeval dep it is strongly linked to Reeval it: 11 of its 11 members hold it (100%), against 5% of the rest of its tree. Reeval moved left Reeval it 60 days ago (${ago(60)}) and is in no other unit whose members typically hold it.`);
    expect(gone).toMatchObject({ identityId: person.gone, daysSince: 400, next: null, accounts: [{ principalId: account.gone, assignmentType: 'Indirect' }] });
  });

  it('who moved to a team under the unit is explained, not flagged; what everybody holds is never flagged', async () => {
    const { body } = await flagsOf('?grace=0&level=moderate&limit=200');
    const flagged = pairs(body);
    expect(flagged.some(([who]) => who === 'Reeval sub')).toBe(false);
    expect(flagged.some(([who]) => who === 'Reeval clean')).toBe(false);
    expect(flagged.some(([, what]) => what === 'Reeval vpn')).toBe(false);
    expect(body.explained).toBe(1);
  });

  it('a shorter grace period brings the recent leaver in', async () => {
    const { body } = await flagsOf('?grace=5');
    expect(body.former).toEqual({ total: 5, inGrace: 0, considered: 5 });
    expect(pairs(body)).toEqual([['Reeval gone', 'Reeval dep it'], ['Reeval moved', 'Reeval dep it'], ['Reeval recent', 'Reeval dep it']]);
  });

  it('level=moderate adds the moderately linked resource, after the strong ones', async () => {
    const { body } = await flagsOf('?level=moderate');
    expect(body).toMatchObject({ level: 'moderate', linked: 2, resources: 2, total: 3 });
    expect(pairs(body)).toEqual([['Reeval gone', 'Reeval dep it'], ['Reeval moved', 'Reeval dep it'], ['Reeval moved', 'Reeval tool']]);
    expect(body.flags[2].link).toMatchObject({ level: 'moderate', strength: 0.323, holders: 10, members: 11 });
  });

  it('limit cuts the list and keeps the total', async () => {
    const { body } = await flagsOf('?limit=1');
    expect(body).toMatchObject({ total: 2, truncated: true });
    expect(pairs(body)).toEqual([['Reeval gone', 'Reeval dep it']]);
  });

  it('a unit nobody left has nothing to re-evaluate', async () => {
    const { status, body } = await agent.get(`/api/contexts/${ctx.sec}/reevaluation`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ tree: null, former: { total: 0, inGrace: 0, considered: 0 }, total: 0, flags: [] });
  });

  it('refuses a unit of accounts and a level it does not know; 404 for no context', async () => {
    expect((await agent.get(`/api/contexts/${ctx.accounts}/reevaluation`)).status).toBe(400);
    expect((await flagsOf('?level=weak')).status).toBe(400);
    expect((await agent.get(`/api/contexts/${newId()}/reevaluation`)).status).toBe(404);
  });
});
