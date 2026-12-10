// Contract test — the ad-ou-from-dn plugin's DN query against real PostgreSQL.
//
// The unit tests mock db/connection.js, so they say nothing about whether the
// generated DN expression is valid SQL. This seeds accounts the way the two
// crawlers store a DN — the Active Directory / LDAP crawler in
// extendedAttributes.distinguishedName, Entra ID in
// extendedAttributes.onPremisesDistinguishedName — and runs the plugin with
// dnField left empty (it must read both), a bare attribute name and an
// "extendedAttributes.<key>" path.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import pg from 'pg';

let pool;
let systemId;
let plugin;

const ids = { ad: randomUUID(), entra: randomUUID(), none: randomUUID(), gone: randomUUID() };

beforeAll(async () => {
  process.env.DATABASE_URL = process.env.CONTRACT_DB_URL;
  ({ default: plugin } = await import('../src/contexts/plugins/ad-ou-from-dn.js'));
  pool = new pg.Pool({ connectionString: process.env.CONTRACT_DB_URL });
  const sys = await pool.query(
    `INSERT INTO "Systems" ("systemType","displayName") VALUES ('test','contract-ad-ou-from-dn') RETURNING id`,
  );
  systemId = sys.rows[0].id;
  const seed = (id, name, ext, deleted = false) => pool.query(
    `INSERT INTO "Principals" ("id","systemId","displayName","principalType","extendedAttributes","deletedAt")
     VALUES ($1,$2,$3,'User',$4::jsonb, CASE WHEN $5 THEN now() END)`,
    [id, systemId, name, JSON.stringify(ext), deleted],
  );
  await seed(ids.ad, 'Ann (AD)', { distinguishedName: 'CN=Ann,OU=Staff,OU=HQ,DC=lab,DC=io' });
  await seed(ids.entra, 'Bob (Entra)', { distinguishedName: '', onPremisesDistinguishedName: 'CN=Bob,OU=Sales,OU=HQ,DC=lab,DC=io' });
  await seed(ids.none, 'Cloud only', { department: 'IT' });
  await seed(ids.gone, 'Left', { distinguishedName: 'CN=Left,OU=Gone,DC=lab,DC=io' }, true);
});

afterAll(async () => {
  await pool.query(`DELETE FROM "Principals" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "Systems" WHERE id = $1`, [systemId]);
  await pool.end();
});

const memberMap = (out) => Object.fromEntries(out.members.map(m => [m.memberId, m.contextExternalId]));

describe('ad-ou-from-dn against real PostgreSQL', () => {
  it('reads an AD DN and an Entra on-premises DN when dnField is empty', async () => {
    const out = await plugin.run({ scopeSystemId: systemId }, {});
    expect(memberMap(out)).toEqual({ [ids.ad]: 'HQ/Staff', [ids.entra]: 'HQ/Sales' });
  });

  it('reads a bare attribute name from extendedAttributes', async () => {
    const out = await plugin.run({ scopeSystemId: systemId, dnField: 'distinguishedName' }, {});
    expect(memberMap(out)).toEqual({ [ids.ad]: 'HQ/Staff' });
  });

  it('reads an extendedAttributes.<key> path', async () => {
    const out = await plugin.run({ scopeSystemId: systemId, dnField: 'extendedAttributes.onPremisesDistinguishedName' }, {});
    expect(memberMap(out)).toEqual({ [ids.entra]: 'HQ/Sales' });
  });

  it('reads a bare name that is a Principals column', async () => {
    const out = await plugin.run({ scopeSystemId: systemId, dnField: 'displayName' }, {});
    expect(out.members).toEqual([]);   // no display name holds an OU, but the query runs
  });
});
