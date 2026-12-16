// Contract test — GET /api/identities/:id/history over the real app and
// PostgreSQL: a person's employment periods and the access periods of their
// accounts (history/personHistory.js, history/accessPeriods.js).
//
//   History ann   two accounts (work + admin), two employment periods
//     work   finance      Added 1 Dec, still held          → current, start known
//            project      Added 2 Dec, Removed 5 Dec        → closed
//            old share    Removed 3 Dec, group not known    → ended, start before the log
//            everyone     held, no event                    → current, start unknown
//            via group    held Indirect                     → not listed (follows from a group)
//            removed      removed assignment row, no event  → not listed
//     admin  admins       Eligible: Added 4 Dec, held       → current, Eligible
//   History bob   no accounts, no employment
//   History cas   one account whose events must not leak into ann's history
//
// Invented people only. Everything hangs off its own system and is deleted in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { bootContractApp } from '../test-utils/contractApp.js';

let agent;
let pool;
let systemId;
const u = () => randomUUID();
const q = (sql, params) => pool.query(sql, params);
const person = { ann: u(), bob: u(), cas: u(), boss: u() };
const account = { work: u(), admin: u(), cas: u() };
const res = { finance: u(), project: u(), everyone: u(), viaGroup: u(), removed: u(), admins: u() };
const oldShare = u(); // only the log knows it
const ctxMarketing = u();

const principal = (id, name) => q(
  `INSERT INTO "Principals" (id, "systemId", "externalId", "displayName", "principalType") VALUES ($1, $2, $3, $4, 'User')`, [id, systemId, `hist-${id}`, name]);
const resource = (id, name) => q(
  `INSERT INTO "Resources" (id, "systemId", "externalId", "displayName", "resourceType") VALUES ($1, $2, $3, $4, 'Group')`, [id, systemId, `hist-${id}`, name]);
const grant = (resourceId, principalId, type = 'Direct', removed = false) => q(
  `INSERT INTO "ResourceAssignments" ("systemId", "resourceId", "principalId", "assignmentType", "deletedAt") VALUES ($1, $2, $3, $4, $5)`,
  [systemId, resourceId, principalId, type, removed ? new Date() : null]);
const event = (resourceId, principalId, eventType, occurredAt, o = {}) => q(
  `INSERT INTO "AssignmentEvents" ("systemId", "externalId", "resourceId", "resourceName", "principalId", "eventType", "assignmentType", "occurredAt", "actorName")
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
  [systemId, `hist-${u()}`, resourceId, o.name ?? null, principalId, eventType, o.type ?? 'Direct', occurredAt, o.actor ?? 'History service']);

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  systemId = (await q(`INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', 'Person history contract') RETURNING id`)).rows[0].id;
  for (const [n, id] of Object.entries(person)) {
    await q(`INSERT INTO "Identities" (id, "displayName", "systemId") VALUES ($1, $2, $3)`, [id, `History ${n}`, systemId]);
  }
  await principal(account.work, 'History ann work'); await principal(account.admin, 'History ann admin'); await principal(account.cas, 'History cas work');
  await q(`INSERT INTO "IdentityMembers" ("identityId", "principalId") VALUES ($1, $2), ($1, $3), ($4, $5)`,
    [person.ann, account.work, account.admin, person.cas, account.cas]);
  for (const [n, id] of Object.entries(res)) await resource(id, `History ${n}`);

  await grant(res.finance, account.work);
  await grant(res.everyone, account.work);
  await grant(res.viaGroup, account.work, 'Indirect');
  await grant(res.removed, account.work, 'Direct', true);
  await grant(res.admins, account.admin, 'Eligible');
  await grant(res.finance, account.cas);

  await event(res.finance, account.work, 'Added', '2026-12-01T08:00:00Z', { actor: 'ann.admin@example.com' });
  await event(res.project, account.work, 'Added', '2026-12-02T08:00:00Z');
  await event(res.project, account.work, 'Removed', '2026-12-05T08:00:00Z', { actor: 'Cleanup job' });
  await event(oldShare, account.work, 'Removed', '2026-12-03T08:00:00Z', { name: 'History old share' });
  await event(res.admins, account.admin, 'Added', '2026-12-04T08:00:00Z', { type: 'Eligible' });
  await event(res.finance, account.cas, 'Added', '2026-11-20T08:00:00Z');

  await q(`INSERT INTO "Contexts" (id, variant, "targetType", "contextType", "contextCategory", "displayName", "scopeSystemId", "externalId")
           VALUES ($1, 'synced', 'Identity', 'Department', 'OrganizationalUnit', 'History marketing', $2, $3)`, [ctxMarketing, systemId, `hist-${ctxMarketing}`]);
  await q(`INSERT INTO "EmploymentPeriods" ("systemId", "identityId", "validFrom", "validTo", department, "jobTitle", "managerIdentityId", "contextId")
           VALUES ($1, $2, '2024-03-01', '2026-01-01', 'History development', 'Engineer', NULL, NULL),
                  ($1, $2, '2026-01-01', NULL, 'History marketing', 'Lead', $3, $4)`, [systemId, person.ann, person.boss, ctxMarketing]);
});

afterAll(async () => {
  await q(`DELETE FROM "AssignmentEvents" WHERE "systemId" = $1`, [systemId]);
  await q(`DELETE FROM "ResourceAssignments" WHERE "resourceId" = ANY($1::uuid[])`, [Object.values(res)]);
  await q(`DELETE FROM "EmploymentPeriods" WHERE "systemId" = $1`, [systemId]);
  await q(`DELETE FROM "Contexts" WHERE id = $1`, [ctxMarketing]);
  await q(`DELETE FROM "IdentityMembers" WHERE "identityId" = ANY($1::uuid[])`, [Object.values(person)]);
  await q(`DELETE FROM "Identities" WHERE id = ANY($1::uuid[])`, [Object.values(person)]);
  await q(`DELETE FROM "Principals" WHERE id = ANY($1::uuid[])`, [Object.values(account)]);
  await q(`DELETE FROM "Resources" WHERE id = ANY($1::uuid[])`, [Object.values(res)]);
  await q(`DELETE FROM "Systems" WHERE id = $1`, [systemId]);
  await pool.end();
  delete process.env.USE_SQL;
});

describe('GET /api/identities/:id/history', () => {
  it('gives the employment periods, newest first, with the manager and the department context', async () => {
    const { status, body } = await agent.get(`/api/identities/${person.ann}/history`);
    expect(status).toBe(200);
    expect(body.person).toEqual({ id: person.ann, displayName: 'History ann' });
    expect(body.employment.map(p => [p.validFrom, p.validTo, p.department, p.jobTitle])).toEqual([
      ['2026-01-01', null, 'History marketing', 'Lead'],
      ['2024-03-01', '2026-01-01', 'History development', 'Engineer'],
    ]);
    expect(body.employment[0].manager).toEqual({ id: person.boss, displayName: 'History boss' });
    expect(body.employment[0].contextId).toBe(ctxMarketing);
    expect(body.employment[0].system).toBe('Person history contract');
    expect(body.employment[1].manager).toBeNull();
  });

  it('derives the access periods of both accounts, the latest change first', async () => {
    const { body } = await agent.get(`/api/identities/${person.ann}/history`);
    expect(body.accounts.map(a => a.displayName)).toEqual(['History ann admin', 'History ann work']);
    expect(body.access.map(p => [p.resource.displayName, p.assignmentType, p.from, p.to, p.current, p.startKnown, p.endKnown])).toEqual([
      ['History project', 'Direct', '2026-12-02T08:00:00.000Z', '2026-12-05T08:00:00.000Z', false, true, true],
      ['History admins', 'Eligible', '2026-12-04T08:00:00.000Z', null, true, true, false],
      ['History old share', 'Direct', null, '2026-12-03T08:00:00.000Z', false, false, true],
      ['History finance', 'Direct', '2026-12-01T08:00:00.000Z', null, true, true, false],
      ['History everyone', 'Direct', null, null, true, false, false],
    ]);
    expect(body.counts).toEqual({ current: 3, ended: 2, startKnown: 3 });
    expect(body.sourcedSince).toBe('2026-12-01T08:00:00.000Z');
    expect(body.truncated).toBe(false);
  });

  it('names who made each change, and marks a resource only the log knows', async () => {
    const { body } = await agent.get(`/api/identities/${person.ann}/history`);
    const by = name => body.access.find(p => p.resource.displayName === name);
    expect(by('History finance')).toMatchObject({ startedBy: 'ann.admin@example.com', endedBy: null, principalId: account.work });
    expect(by('History project')).toMatchObject({ startedBy: 'History service', endedBy: 'Cleanup job' });
    expect(by('History old share').resource).toEqual({ id: oldShare, displayName: 'History old share', resourceType: null, deleted: true, known: false });
    expect(by('History finance').resource).toEqual({ id: res.finance, displayName: 'History finance', resourceType: 'Group', deleted: false, known: true });
    expect(by('History admins').principalId).toBe(account.admin);
  });

  it('leaves out what follows from a group and what was removed without an event', async () => {
    const { body } = await agent.get(`/api/identities/${person.ann}/history`);
    const names = body.access.map(p => p.resource.displayName);
    expect(names).not.toContain('History viaGroup');
    expect(names).not.toContain('History removed');
  });

  it('keeps another person\'s events out', async () => {
    const { body } = await agent.get(`/api/identities/${person.cas}/history`);
    expect(body.access).toHaveLength(1);
    expect(body.access[0]).toMatchObject({ from: '2026-11-20T08:00:00.000Z', current: true, principalId: account.cas });
    expect(body.sourcedSince).toBe('2026-11-20T08:00:00.000Z');
    expect(body.employment).toEqual([]);
  });

  it('answers for a person without accounts or employment', async () => {
    const { status, body } = await agent.get(`/api/identities/${person.bob}/history`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ accounts: [], employment: [], access: [], counts: { current: 0, ended: 0, startKnown: 0 }, sourcedSince: null });
  });

  it('404 for a person who does not exist, 400 for an id that is not one', async () => {
    expect((await agent.get(`/api/identities/${randomUUID()}/history`)).status).toBe(404);
    expect((await agent.get('/api/identities/not-an-id/history')).status).toBe(400);
  });
});
