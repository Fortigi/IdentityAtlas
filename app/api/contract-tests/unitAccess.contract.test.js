// Contract test — a project's people and what they hold of its resources,
// against real PostgreSQL. What only PostgreSQL can tell: an upload whose units
// are projects writes contextType 'Project' on the units (the list root stays
// OrgUnit); the unit-access queries of contexts/unitAccess.js find the
// project's resource half through the "Same unit" link, its people with their
// role, the strongest way each holds each resource, and how many people
// outside the project hold the resource too (a deleted assignment not counted).
//
// Isolation on the shared contract DB: one directory system and a list with a
// random name; everything is deleted in afterAll.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import pg from 'pg';
import { db, analyzeUpload, applyUpload, contextIdFor, deps, useUploadRoot } from './contextUploadSetup.js';
import { loadUnitAccess } from '../src/contexts/unitAccess.js';

useUploadRoot('ctx-unit-access-contract-');
const SUFFIX = randomUUID().slice(0, 8);
const LIST = `Contract work ${SUFFIX}`;
const mail = (who) => `${who}.${SUFFIX}@work.example`;
const P = {};
const R = {};
let pool;
let dirSystem;
let listId;

const file = () => Buffer.from([
  'Code;Name;Status;Start date;Lead;Team;Resources',
  `W1;Harbour move ${SUFFIX};Active;2026-01-05;${mail('ann')};${mail('bob')};ext-a-${SUFFIX}, ext-b-${SUFFIX}`,
].join('\n'));

async function principal(who) {
  return (await pool.query(
    `INSERT INTO "Principals" (id, "systemId", "externalId", "displayName", "principalType", email)
     VALUES (gen_random_uuid(), $1, $2, $3, 'User', $4) RETURNING id`,
    [dirSystem, `p-${who}-${SUFFIX}`, `${who} ${SUFFIX}`, mail(who)])).rows[0].id;
}

async function resource(key) {
  return (await pool.query(
    `INSERT INTO "Resources" (id, "systemId", "externalId", "displayName", "resourceType")
     VALUES (gen_random_uuid(), $1, $2, $3, 'Group') RETURNING id`,
    [dirSystem, `ext-${key}-${SUFFIX}`, `SG-${key} ${SUFFIX}`])).rows[0].id;
}

const assign = (resourceId, principalId, type, { governed = false, deleted = false } = {}) => pool.query(
  `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "principalType", "systemId", governed, "deletedAt")
   VALUES ($1, $2, $3, 'User', $4, $5, $6)`,
  [resourceId, principalId, type, dirSystem, governed, deleted ? new Date() : null]);

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  dirSystem = (await pool.query(`INSERT INTO "Systems" ("systemType", "displayName", "tenantId") VALUES ('EntraID', $1, $1) RETURNING id`, [`dir-${SUFFIX}`])).rows[0].id;
  for (const who of ['ann', 'bob', 'out1', 'out2', 'gone']) P[who] = await principal(who);
  R.a = await resource('a');
  R.b = await resource('b');
  await assign(R.a, P.ann, 'Direct', { governed: true });
  await assign(R.a, P.ann, 'Eligible');
  await assign(R.a, P.bob, 'Indirect');
  await assign(R.b, P.bob, 'Eligible');
  await assign(R.a, P.out1, 'Direct');
  await assign(R.a, P.out2, 'Indirect');
  await assign(R.a, P.gone, 'Direct', { deleted: true });
});

afterAll(async () => {
  const sys = (await pool.query(`SELECT id FROM "Systems" WHERE "displayName" = $1`, [`${LIST} (upload)`])).rows.map(r => r.id);
  await pool.query(`DELETE FROM "Contexts" WHERE "scopeSystemId" = ANY($1::int[])`, [sys]);
  await pool.query(`DELETE FROM "ResourceAssignments" WHERE "systemId" = $1`, [dirSystem]);
  await pool.query(`DELETE FROM "Resources" WHERE "systemId" = $1`, [dirSystem]);
  await pool.query(`DELETE FROM "Principals" WHERE "systemId" = $1`, [dirSystem]);
  await pool.query(`DELETE FROM "Systems" WHERE id = ANY($1::int[]) OR id = $2`, [sys, dirSystem]);
  await pool.end();
});

describe('a project against PostgreSQL', () => {
  it('the upload guesses projects from the status and date columns and writes them as Project', async () => {
    const a = await analyzeUpload({ buffer: file(), fileName: 'work.csv', uploadedBy: 'contract@x.nl' }, { db });
    expect(a.guess.unitKind).toBe('Project');
    const mapping = {
      template: 'OrganizationalUnit', listName: LIST, nameColumn: 'Name', keyColumn: 'Code', unitKind: a.guess.unitKind,
      memberColumns: [
        { column: 'Lead', kind: 'Principal', role: 'Project lead', responsibility: 'Accountable' },
        { column: 'Team', kind: 'Principal', role: 'Team member' },
        { column: 'Resources', kind: 'Resource', shape: 'list' },
      ],
      attributeColumns: [],
    };
    listId = (await applyUpload({ uploadDraftId: a.uploadDraftId, mapping }, 'contract@x.nl', deps)).listId;
    const types = (await pool.query(
      `SELECT "externalId", "targetType", "contextType" FROM "Contexts" WHERE "scopeSystemId" = $1 ORDER BY "targetType", "externalId"`, [listId])).rows;
    expect(types.filter(t => t.externalId === 'W1').map(t => `${t.targetType}:${t.contextType}`).sort()).toEqual(['Principal:Project', 'Resource:Project']);
    expect(types.filter(t => t.externalId !== 'W1').every(t => t.contextType === 'OrgUnit')).toBe(true);
  });

  it('a project is an organizational unit: it gets the template, and so takes its Accountable', async () => {
    const unit = contextIdFor(listId, 'Principal', 'W1');
    expect((await pool.query('SELECT "contextCategory" FROM "Contexts" WHERE id = $1', [unit])).rows[0].contextCategory).toBe('OrganizationalUnit');
    const roles = (await pool.query('SELECT role, "principalId" FROM "ContextRoles" WHERE "contextId" = $1', [unit])).rows;
    expect(roles).toEqual([{ role: 'Accountable', principalId: P.ann }]);
  });

  it('lists the people with their role, the strongest way each holds each resource, and who outside holds it', async () => {
    const unit = contextIdFor(listId, 'Principal', 'W1');
    const out = await loadUnitAccess(db, unit);
    expect(out.resourceContexts.map(c => c.id)).toEqual([contextIdFor(listId, 'Resource', 'W1')]);
    expect(Object.fromEntries(out.people.map(p => [p.displayName, [p.kind, p.roleNames]]))).toEqual({
      [`ann ${SUFFIX}`]: ['user', ['Project lead']],
      [`bob ${SUFFIX}`]: ['user', ['Team member']],
    });
    expect(out.resources.map(r => r.id).sort()).toEqual([R.a, R.b].sort());
    expect(out.holdings).toEqual({
      [P.ann]: { [R.a]: { how: 'Direct', governed: true } },
      [P.bob]: { [R.a]: { how: 'Indirect', governed: false }, [R.b]: { how: 'Eligible', governed: false } },
    });
    expect(out.others).toEqual({ [R.a]: 2 });
    expect(out.truncated).toBe(false);
  });

  it('the resource half itself has no resource half of its own to show', async () => {
    const out = await loadUnitAccess(db, contextIdFor(listId, 'Resource', 'W1'));
    expect(out.people).toEqual([]);
  });
});
