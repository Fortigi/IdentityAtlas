// Contract test — effectiveAccess/accessRoutes.js against real PostgreSQL 16.
//
// The unit tests mock the database and only pin the SQL text. This seeds the
// shapes the real data has and checks the routes that come back:
//   * a nested chain (user ∈ Team ∈ APP-RoleMiners, which holds the role);
//   * the derived Indirect rows the Entra crawler also stores (user → outer
//     group, user → role) — they must NOT become a route of their own;
//   * a governed membership (the route is governed though the grant is not);
//   * a soft-deleted membership that still points at a holding group;
//   * a person in no group.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { accessRoutes } from '../src/effectiveAccess/accessRoutes.js';
import { deleteSystemScopedRows } from '../test-utils/systemScopedCleanup.js';

const SYS_NAME = 'contract-access-routes';
let pool;
let systemId;
const id = {};

async function resource(name, type) {
  const r = await pool.query(
    `INSERT INTO "Resources" ("systemId", "displayName", "resourceType") VALUES ($1, $2, $3) RETURNING "id"`,
    [systemId, name, type],
  );
  return r.rows[0].id;
}

async function principal(name) {
  const r = await pool.query(
    `INSERT INTO "Principals" ("systemId", "displayName", "principalType") VALUES ($1, $2, 'User') RETURNING "id"`,
    [systemId, name],
  );
  return r.rows[0].id;
}

async function assign(resourceId, principalId, assignmentType, { governed = false, deleted = false, principalType = 'User' } = {}) {
  await pool.query(
    `INSERT INTO "ResourceAssignments"
       ("resourceId", "principalId", "assignmentType", "systemId", "principalType", "governed", "deletedAt")
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [resourceId, principalId, assignmentType, systemId, principalType, governed, deleted ? new Date() : null],
  );
}

beforeAll(async () => {
  process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  const sys = await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING "id"`,
    [SYS_NAME],
  );
  systemId = sys.rows[0].id;

  id.role = await resource('RoleMiner on Identity Atlas', 'AppRole');
  id.team = await resource('Team Enabling', 'Group');
  id.app = await resource('APP-RoleMiners', 'Group');
  id.admins = await resource('Admins', 'Group');
  id.old = await resource('Old project', 'Group');
  id.user = await principal('Mira');
  id.loner = await principal('Loner');

  const G = { principalType: 'Group' };
  // Declared memberships.
  await assign(id.team, id.user, 'Direct');
  await assign(id.app, id.team, 'Direct', G);
  await assign(id.admins, id.user, 'Direct', { governed: true });
  await assign(id.old, id.user, 'Direct', { deleted: true });
  // Derived rows a crawler stores for the matrix.
  await assign(id.app, id.user, 'Indirect');
  await assign(id.role, id.user, 'Indirect');
  // Who holds the role.
  await assign(id.role, id.app, 'Direct', G);
  await assign(id.role, id.admins, 'Direct', G);
  await assign(id.role, id.old, 'Direct', G);
});

afterAll(async () => {
  await deleteSystemScopedRows(pool, systemId);
  await pool.end();
  delete process.env.DATABASE_URL;
});

describe('accessRoutes (real Postgres)', () => {
  it('returns the shortest route first, each with its real group chain', async () => {
    const out = await accessRoutes(id.role, id.user);
    expect(out.truncated).toBe(false);
    expect(out.routes.map((r) => r.groups.map((g) => g.displayName))).toEqual([
      ['Admins'],
      ['Team Enabling', 'APP-RoleMiners'],
    ]);
  });

  it('marks a route governed by its membership, not only by its grant', async () => {
    const { routes } = await accessRoutes(id.role, id.user);
    const byFirst = Object.fromEntries(routes.map((r) => [r.groups[0].displayName, r]));
    expect(byFirst.Admins.governed).toBe(true);
    expect(byFirst.Admins.grant.governed).toBe(false);
    expect(byFirst['Team Enabling'].governed).toBe(false);
  });

  it('ignores derived Indirect rows and soft-deleted memberships', async () => {
    const { routes } = await accessRoutes(id.role, id.user);
    expect(routes.every((r) => r.kind === 'group')).toBe(true);
    const groupIds = routes.flatMap((r) => r.groups.map((g) => g.id));
    expect(groupIds).not.toContain(id.old);
    // APP-RoleMiners appears only behind Team Enabling, never as a direct membership.
    expect(routes.filter((r) => r.groups[0].id === id.app)).toHaveLength(0);
  });

  it('has no route for a person in no group', async () => {
    const out = await accessRoutes(id.role, id.loner);
    expect(out.routes).toEqual([]);
  });
});
