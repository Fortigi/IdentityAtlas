// Contract test — synced accounts against a real PostgreSQL schema.
//
// The unit tests prove which statement runs; here the statements run, and every
// rule is held against rows built to tell the rules apart: the anchor match, the
// SID fallback (and that the anchor wins when both point somewhere), a once-synced
// account that is cloud-only now, deleted halves, a "copy" in its own system, a
// source-stated row the job must not touch, and the attach rules (rejected,
// already linked elsewhere, a person's account count).
//
// The database is shared with the other contract files: every row here hangs off
// two systems of its own and is removed afterwards. The statements are global, so
// assertions read this file's rows, never totals.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { bootContractApp } from '../test-utils/contractApp.js';
import { deriveSyncedAccounts, attachSyncedAccounts } from '../src/syncedAccounts/derive.js';

let pool;
let ad;     // the source directory (AD)
let entra;  // the copy directory (Entra)
const db = { query: (...a) => pool.query(...a) };

const u = () => randomUUID();
const id = {
  adAnchor: u(), enAnchor: u(),         // matched on the source anchor
  adSid: u(), enSid: u(),               // matched on the SID only
  adBoth: u(), adOther: u(), enBoth: u(), // anchor → adBoth, SID → adOther: the anchor wins
  adCloud: u(), enCloud: u(),           // copy is cloud-only now (no onPremisesSyncEnabled)
  adGone: u(), enToGone: u(),           // the source is soft-deleted
  enSameSys: u(), enSameSysCopy: u(),   // both halves in the copy's own system
  adStated: u(), enStated: u(),         // a SyncedFrom row a source stated itself
  adRejected: u(), enRejected: u(),     // the copy was rejected from a person once
  adSplit: u(), enSplit: u(),           // the halves already sit under two persons
};
const person = { anchor: u(), rejected: u(), splitA: u(), splitB: u(), other: u() };
const TAG = `sa-ct-${Date.now()}`;

const principal = (pid, systemId, name, ext, { deleted = false } = {}) => pool.query(
  `INSERT INTO "Principals" ("id","systemId","displayName","principalType","accountEnabled","extendedAttributes","deletedAt")
   VALUES ($1,$2,$3,'User',true,$4::jsonb,$5)`,
  [pid, systemId, `${TAG} ${name}`, JSON.stringify(ext), deleted ? new Date() : null]);
const copy = (anchor, sid, extra = {}) => ({ onPremisesSyncEnabled: true, onPremisesImmutableId: anchor, onPremisesSecurityIdentifier: sid, ...extra });
const identity = (iid, name) => pool.query(
  `INSERT INTO "Identities" ("id","displayName","accountCount") VALUES ($1,$2,1)`, [iid, `${TAG} ${name}`]);
const member = (iid, pid, override = null) => pool.query(
  `INSERT INTO "IdentityMembers" ("identityId","principalId","isPrimary","accountType","analystOverride")
   VALUES ($1,$2,true,'Primary',$3)`, [iid, pid, override]);
const pairOf = async (copyId) => (await pool.query(
  `SELECT "relatedPrincipalId", "systemId", "extendedAttributes" FROM "PrincipalRelationships"
    WHERE "principalId" = $1 AND "relationshipType" = 'SyncedFrom'`, [copyId])).rows;
const membersOf = async (pid) => (await pool.query(
  `SELECT "identityId", "linkSignals", "linkConfidence", "accountType", "analystOverride"
     FROM "IdentityMembers" WHERE "principalId" = $1 ORDER BY "identityId"`, [pid])).rows;

beforeAll(async () => {
  ({ pool } = await bootContractApp());
  ad = (await pool.query(`INSERT INTO "Systems" ("systemType","displayName") VALUES ('ActiveDirectory',$1) RETURNING id`, [`${TAG} AD`])).rows[0].id;
  entra = (await pool.query(`INSERT INTO "Systems" ("systemType","displayName") VALUES ('EntraID',$1) RETURNING id`, [`${TAG} Entra`])).rows[0].id;

  await principal(id.adAnchor, ad, 'anchor (AD)', { sourceAnchor: `${TAG}-A1`, objectSid: `${TAG}-S1` });
  await principal(id.enAnchor, entra, 'anchor (Entra)', copy(`${TAG}-A1`, `${TAG}-S1`));
  await principal(id.adSid, ad, 'sid (AD)', { sourceAnchor: `${TAG}-A2`, objectSid: `${TAG}-S2` });
  await principal(id.enSid, entra, 'sid (Entra)', copy(`${TAG}-nomatch`, `${TAG}-S2`));
  await principal(id.adBoth, ad, 'both (AD, anchor)', { sourceAnchor: `${TAG}-A3` });
  await principal(id.adOther, ad, 'both (AD, sid)', { objectSid: `${TAG}-S3` });
  await principal(id.enBoth, entra, 'both (Entra)', copy(`${TAG}-A3`, `${TAG}-S3`));
  await principal(id.adCloud, ad, 'cloud (AD)', { sourceAnchor: `${TAG}-A4` });
  await principal(id.enCloud, entra, 'cloud (Entra)', { onPremisesImmutableId: `${TAG}-A4` });
  await principal(id.adGone, ad, 'gone (AD)', { sourceAnchor: `${TAG}-A5` }, { deleted: true });
  await principal(id.enToGone, entra, 'gone (Entra)', copy(`${TAG}-A5`));
  await principal(id.enSameSys, entra, 'same system (source)', { sourceAnchor: `${TAG}-A6` });
  await principal(id.enSameSysCopy, entra, 'same system (copy)', copy(`${TAG}-A6`));
  await principal(id.adStated, ad, 'stated (AD)', {});
  await principal(id.enStated, entra, 'stated (Entra)', {});
  await pool.query(`INSERT INTO "PrincipalRelationships" ("principalId","relatedPrincipalId","relationshipType","systemId")
                    VALUES ($1,$2,'SyncedFrom',$3)`, [id.enStated, id.adStated, entra]);
  await principal(id.adRejected, ad, 'rejected (AD)', { sourceAnchor: `${TAG}-A7` });
  await principal(id.enRejected, entra, 'rejected (Entra)', copy(`${TAG}-A7`));
  await principal(id.adSplit, ad, 'split (AD)', { sourceAnchor: `${TAG}-A8` });
  await principal(id.enSplit, entra, 'split (Entra)', copy(`${TAG}-A8`));

  await identity(person.anchor, 'Anchor Person');
  await member(person.anchor, id.adAnchor);
  await identity(person.rejected, 'Rejected Person');
  await member(person.rejected, id.adRejected);
  await identity(person.other, 'Someone Else');
  await member(person.other, id.enRejected, 'rejected'); // tombstone: an analyst said no
  await identity(person.splitA, 'Split A');
  await member(person.splitA, id.adSplit);
  await identity(person.splitB, 'Split B');
  await member(person.splitB, id.enSplit);
});

afterAll(async () => {
  const all = Object.values(id);
  await pool.query(`DELETE FROM "PrincipalRelationships" WHERE "principalId" = ANY($1::uuid[]) OR "relatedPrincipalId" = ANY($1::uuid[])`, [all]);
  await pool.query(`DELETE FROM "IdentityMembers" WHERE "principalId" = ANY($1::uuid[])`, [all]);
  await pool.query(`DELETE FROM "Identities" WHERE id = ANY($1::uuid[])`, [Object.values(person)]);
  await pool.query(`DELETE FROM "Principals" WHERE "systemId" = ANY($1::int[])`, [[ad, entra]]);
  await pool.query(`DELETE FROM "Systems" WHERE id = ANY($1::int[])`, [[ad, entra]]);
  await pool.end();
  delete process.env.USE_SQL;
});

describe('deriveSyncedAccounts', () => {
  beforeAll(async () => { await deriveSyncedAccounts(db); });

  it('ties a copy to its source on the source anchor, in the copy\'s system', async () => {
    expect(await pairOf(id.enAnchor)).toEqual([{
      relatedPrincipalId: id.adAnchor, systemId: entra,
      extendedAttributes: { derivedBy: 'synced-accounts', matchedOn: 'sourceAnchor' },
    }]);
  });

  it('falls back to the SID when no anchor matches', async () => {
    const [row] = await pairOf(id.enSid);
    expect(row.relatedPrincipalId).toBe(id.adSid);
    expect(row.extendedAttributes.matchedOn).toBe('objectSid');
  });

  it('prefers the anchor when the anchor and the SID point at different accounts', async () => {
    expect((await pairOf(id.enBoth)).map(r => r.relatedPrincipalId)).toEqual([id.adBoth]);
  });

  it('ties nothing to a once-synced account that is cloud-only now, to a deleted source, or within one system', async () => {
    expect(await pairOf(id.enCloud)).toEqual([]);
    expect(await pairOf(id.enToGone)).toEqual([]);
    expect(await pairOf(id.enSameSysCopy)).toEqual([]);
  });

  it('changes nothing on a second run', async () => {
    const before = await pairOf(id.enAnchor);
    const out = await deriveSyncedAccounts(db);
    expect(out.added).toBe(0);
    expect(out.changed).toBe(0);
    expect(await pairOf(id.enAnchor)).toEqual(before);
  });

  it('removes its own row once the copy is no longer synced, and never a row a source stated', async () => {
    await pool.query(`UPDATE "Principals" SET "extendedAttributes" = "extendedAttributes" - 'onPremisesSyncEnabled' WHERE id = $1`, [id.enSid]);
    const out = await deriveSyncedAccounts(db);
    expect(out.removed).toBeGreaterThanOrEqual(1);
    expect(await pairOf(id.enSid)).toEqual([]);
    expect((await pairOf(id.enStated)).map(r => r.relatedPrincipalId)).toEqual([id.adStated]);
  });

  it('is accepted by the type constraint, which still refuses an unknown type', async () => {
    await expect(pool.query(`INSERT INTO "PrincipalRelationships" ("principalId","relatedPrincipalId","relationshipType")
                             VALUES ($1,$2,'Bogus')`, [id.enStated, id.adAnchor])).rejects.toThrow(/PrincipalRelationships_type_check/);
  });
});

describe('attachSyncedAccounts', () => {
  beforeAll(async () => { await attachSyncedAccounts(db); });

  it('puts an unlinked copy under the person its source belongs to, as certain', async () => {
    expect(await membersOf(id.enAnchor)).toEqual([{
      identityId: person.anchor, linkSignals: 'syncedAccount', linkConfidence: 100, accountType: 'Primary', analystOverride: null,
    }]);
    const { rows: [p] } = await pool.query(`SELECT "accountCount" FROM "Identities" WHERE id = $1`, [person.anchor]);
    expect(p.accountCount).toBe(2);
  });

  it('works from the copy to the source too', async () => {
    // enStated's pair (source-stated) — put the copy under a person, run again: the source follows.
    await member(person.anchor, id.enStated);
    await attachSyncedAccounts(db);
    expect((await membersOf(id.adStated)).map(m => m.identityId)).toEqual([person.anchor]);
  });

  it('never attaches an account an analyst once rejected', async () => {
    expect(await membersOf(id.enRejected)).toEqual([expect.objectContaining({ identityId: person.other, analystOverride: 'rejected' })]);
  });

  it('leaves halves that already sit under two persons where they are', async () => {
    expect((await membersOf(id.adSplit)).map(m => m.identityId)).toEqual([person.splitA]);
    expect((await membersOf(id.enSplit)).map(m => m.identityId)).toEqual([person.splitB]);
  });

  it('attaches nothing more on a second run', async () => {
    expect((await attachSyncedAccounts(db)).attached).toBe(0);
  });
});

describe('what the pages read', () => {
  let agent;
  beforeAll(async () => { ({ agent } = await bootContractApp()); });

  it('the copy\'s page counts the account it is synced from, the source\'s page its copy', async () => {
    const [copyPage, sourcePage] = await Promise.all([agent.get(`/api/user/${id.enAnchor}`), agent.get(`/api/user/${id.adAnchor}`)]);
    expect(copyPage.status).toBe(200);
    expect(copyPage.body).toMatchObject({ syncedFromCount: 1, syncedCopyCount: 0 });
    expect(sourcePage.body).toMatchObject({ syncedFromCount: 0, syncedCopyCount: 1 });
  });

  it('lists the other half with the directory it lives in', async () => {
    const res = await agent.get(`/api/user/${id.enAnchor}/principal-relationships?type=SyncedFrom`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([expect.objectContaining({
      principalId: id.adAnchor, relationshipType: 'SyncedFrom', systemDisplayName: `${TAG} AD`, deleted: false,
    })]);
    const reverse = await agent.get(`/api/user/${id.adAnchor}/principal-relationships?type=SyncedFrom&reverse=true`);
    expect(reverse.body.map(r => r.principalId)).toEqual([id.enAnchor]);
  });

  it('the person\'s page tells each account which other account it is the same as', async () => {
    const res = await agent.get(`/api/identities/${person.anchor}`);
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.members.map(m => [m.principalId, m.syncedWith]));
    expect(byId[id.enAnchor]).toEqual([{ principalId: id.adAnchor, role: 'copyOf' }]);
    expect(byId[id.adAnchor]).toEqual([{ principalId: id.enAnchor, role: 'sourceOf' }]);
  });
});
