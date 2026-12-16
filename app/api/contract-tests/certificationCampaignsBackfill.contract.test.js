// Contract test — migration 135 gives stored access-review decisions their
// campaign, against a real PostgreSQL schema.
//
// The migration has already run (on an empty table) when the contract database
// was built. Here decisions are stored the way they looked before campaigns
// existed, the migration's SQL is run again, and the rows it derives are read
// back. Each scenario is one way stored decisions look in the field:
//   - an Entra round (round id, name and contacted reviewers on every decision);
//   - a round whose decisions disagree on the status;
//   - a midPoint campaign (OID and name in extendedAttributes, no round id);
//   - a decision that names no round at all (a CSV import);
//   - blobs that are not what they should be, which must not stop the migration.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { bootContractApp } from '../test-utils/contractApp.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATION = readFileSync(join(__dirname, '..', 'src', 'db', 'migrations', '135_certification_campaigns_backfill.sql'), 'utf8');

let pool;
let entraSystem;
let otherSystem;
const TAG = `ccb-ct-${Date.now()}`;

const ids = {
  roundA: randomUUID(), roundB: randomUUID(), definition: randomUUID(),
  midpoint: randomUUID().toUpperCase(),          // stored in upper case, on purpose
  ann: randomUUID(), bob: randomUUID(), known: randomUUID(),
};
const decisionIds = [];

async function decision(systemId, columns) {
  const id = randomUUID();
  decisionIds.push(id);
  const row = { id, systemId, ...columns };
  if (row.extendedAttributes) row.extendedAttributes = JSON.stringify(row.extendedAttributes);
  const names = Object.keys(row);
  await pool.query(
    `INSERT INTO "CertificationDecisions" (${names.map(n => `"${n}"`).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
    names.map(n => row[n]));
  return id;
}
const rows = async (sql, params = []) => (await pool.query(sql, params)).rows;
const campaign = async id => (await rows(`SELECT * FROM "CertificationCampaigns" WHERE "id" = $1`, [id]))[0];

beforeAll(async () => {
  ({ pool } = await bootContractApp());
  const system = async type => (await pool.query(
    `INSERT INTO "Systems" ("systemType","displayName") VALUES ($1,$2) RETURNING id`, [type, `${TAG}-${type}`])).rows[0].id;
  entraSystem = await system('EntraID');
  otherSystem = await system('test');

  const contacted = [
    { id: ids.ann, displayName: 'Ann', userPrincipalName: 'ann@example.test' },
    { id: ids.bob.toUpperCase(), displayName: 'Bob' },
    { id: 'not-an-id', displayName: 'Broken' },
    { displayName: 'No id at all' },
  ];
  const roundA = {
    reviewInstanceId: ids.roundA, reviewDefinitionId: ids.definition, reviewInstanceStatus: 'Applied',
    reviewInstanceStartDateTime: '2026-03-01T00:00:00Z', reviewInstanceEndDateTime: '2026-03-15T00:00:00Z',
  };
  // Round A: two decisions that agree on everything, both carrying the same reviewers.
  await decision(entraSystem, { ...roundA, decision: 'Approve', extendedAttributes: { reviewName: 'Finance package review', contactedReviewers: contacted } });
  await decision(entraSystem, { ...roundA, decision: 'NotReviewed', extendedAttributes: { reviewName: 'Finance package review', contactedReviewers: contacted } });
  // Round B: decisions that disagree on the status, no name, and a reviewers value that is not a list.
  await decision(otherSystem, { reviewInstanceId: ids.roundB, reviewInstanceStatus: 'InProgress', decision: 'Approve', extendedAttributes: { contactedReviewers: 'nobody' } });
  await decision(otherSystem, { reviewInstanceId: ids.roundB, reviewInstanceStatus: 'Completed', decision: 'Deny' });
  // midPoint: the campaign is only named in extendedAttributes.
  await decision(otherSystem, { reviewInstanceStatus: 'closed', decision: 'Approve', extendedAttributes: { campaign: 'Q1 review', campaignOid: ids.midpoint } });
  await decision(otherSystem, { reviewInstanceStatus: 'closed', decision: 'Deny', extendedAttributes: { campaign: 'Q1 review', campaignOid: ids.midpoint } });
  // A campaign OID that is not a UUID, and a decision that names nothing.
  await decision(otherSystem, { decision: 'Approve', extendedAttributes: { campaign: 'Odd', campaignOid: 'camp-1' } });
  await decision(otherSystem, { decision: 'Approve' });
  // A decision the crawler already linked to a campaign of its own stays as it is.
  await pool.query(
    `INSERT INTO "CertificationCampaigns" ("id","systemId","displayName","campaignStatus") VALUES ($1,$2,'From the crawler','Active')`,
    [ids.known, otherSystem]);
  await decision(otherSystem, { reviewInstanceId: ids.roundB, certificationCampaignId: ids.known, decision: 'Approve' });

  await pool.query(MIGRATION);
});

afterAll(async () => {
  if (!pool) return;
  await pool.query(`DELETE FROM "CertificationDecisions" WHERE "id" = ANY($1::uuid[])`, [decisionIds]);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = ANY($1::int[])`, [[entraSystem, otherSystem]]);
});

describe('migration 135 — campaigns for stored decisions', () => {
  it('turns an Entra round into a campaign with what its decisions say about it', async () => {
    const c = await campaign(ids.roundA);
    expect(c).toMatchObject({
      systemId: entraSystem, externalId: ids.roundA, displayName: 'Finance package review',
      campaignType: 'AccessPackageAssignment', campaignStatus: 'Applied',
      seriesId: ids.definition, seriesDisplayName: 'Finance package review',
    });
    expect(c.startDateTime.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(c.endDateTime.toISOString()).toBe('2026-03-15T00:00:00.000Z');
  });

  it('leaves the status empty when the decisions of a round disagree, and names a nameless round', async () => {
    const c = await campaign(ids.roundB);
    expect(c.campaignStatus).toBeNull();
    expect(c.displayName).toBe('Access review');
    expect(c.seriesDisplayName).toBeNull();
    expect(c.seriesId).toBeNull();
    // Only an Entra system's rounds are access-package reviews.
    expect(c.campaignType).toBeNull();
    expect(c.systemId).toBe(otherSystem);
  });

  it('turns a midPoint campaign into a campaign, whatever the case of its OID', async () => {
    const c = await campaign(ids.midpoint.toLowerCase());
    expect(c).toMatchObject({
      systemId: otherSystem, externalId: ids.midpoint.toLowerCase(), displayName: 'Q1 review', campaignStatus: 'closed',
    });
  });

  it('points every decision at its campaign and leaves the others alone', async () => {
    const linked = await rows(
      `SELECT "reviewInstanceId", "extendedAttributes"->>'campaignOid' AS oid, "certificationCampaignId"
         FROM "CertificationDecisions" WHERE "id" = ANY($1::uuid[])`, [decisionIds]);
    const of = pick => linked.filter(pick).map(r => r.certificationCampaignId);
    expect(of(r => r.reviewInstanceId === ids.roundA)).toEqual([ids.roundA, ids.roundA]);
    expect(of(r => r.oid === ids.midpoint)).toEqual([ids.midpoint.toLowerCase(), ids.midpoint.toLowerCase()]);
    // Not a UUID, and nothing named: no campaign, and no campaign invented for them.
    expect(of(r => r.oid === 'camp-1')).toEqual([null]);
    expect(of(r => r.reviewInstanceId === null && r.oid === null)).toEqual([null]);
    // Round B: two get the derived campaign, the one the crawler linked keeps its own.
    expect(of(r => r.reviewInstanceId === ids.roundB).sort()).toEqual([ids.roundB, ids.roundB, ids.known].sort());
    const made = await rows(`SELECT COUNT(*)::int AS n FROM "CertificationCampaigns" WHERE "systemId" = ANY($1::int[])`, [[entraSystem, otherSystem]]);
    expect(made[0].n).toBe(4);   // round A, round B, midPoint, and the crawler's own
  });

  it('lists who was asked once each, skipping entries without a usable id', async () => {
    const asked = await rows(
      `SELECT "principalId", "principalDisplayName", "systemId", "extendedAttributes", "actingPrincipalId", "redirectReason"
         FROM "CertificationReviewers" WHERE "certificationCampaignId" = $1 ORDER BY "principalDisplayName"`, [ids.roundA]);
    expect(asked).toEqual([
      { principalId: ids.ann, principalDisplayName: 'Ann', systemId: entraSystem,
        extendedAttributes: { userPrincipalName: 'ann@example.test' }, actingPrincipalId: null, redirectReason: null },
      { principalId: ids.bob, principalDisplayName: 'Bob', systemId: entraSystem,
        extendedAttributes: null, actingPrincipalId: null, redirectReason: null },
    ]);
    // A reviewers value that is not a list yields nobody, and does not stop the migration.
    const others = await rows(
      `SELECT COUNT(*)::int AS n FROM "CertificationReviewers" WHERE "certificationCampaignId" = ANY($1::uuid[])`,
      [[ids.roundB, ids.midpoint.toLowerCase(), ids.known]]);
    expect(others[0].n).toBe(0);
  });

  it('changes nothing when it runs again, and keeps what a crawler wrote since', async () => {
    await pool.query(`UPDATE "CertificationCampaigns" SET "displayName" = 'Renamed by the crawler' WHERE "id" = $1`, [ids.roundA]);
    await pool.query(
      `UPDATE "CertificationReviewers" SET "actingPrincipalId" = $2, "redirectReason" = 'Delegated'
        WHERE "certificationCampaignId" = $1 AND "principalId" = $3`, [ids.roundA, ids.bob, ids.ann]);
    const before = await rows(`SELECT COUNT(*)::int AS n FROM "CertificationReviewers" WHERE "certificationCampaignId" = $1`, [ids.roundA]);

    await pool.query(MIGRATION);

    expect((await campaign(ids.roundA)).displayName).toBe('Renamed by the crawler');
    expect((await campaign(ids.known)).campaignStatus).toBe('Active');
    const after = await rows(
      `SELECT "redirectReason" FROM "CertificationReviewers" WHERE "certificationCampaignId" = $1 ORDER BY "principalDisplayName"`, [ids.roundA]);
    expect(after).toHaveLength(before[0].n);
    expect(after.map(r => r.redirectReason)).toEqual(['Delegated', null]);
  });
});
