// Contract test — access-review campaigns, reviewers and decisions through the
// real ingest path, against a real PostgreSQL schema (migration 134).
//
// The unit tests prove which ids a record resolves to; here the three loads run
// one after the other the way a crawler sends them, by source ids only, and the
// rows have to find each other: a decision its campaign, a reviewer the account
// that was asked and the one it went on to. Then the reconcile rules: a full
// load of one campaign's reviewers leaves another campaign's alone, and a
// campaign that is removed takes its reviewers with it but not its decisions.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { bootContractApp } from '../test-utils/contractApp.js';

let pool;
let runIngest;   // imported after the app is booted, so it reads the contract database
let systemId;
const TAG = `cc-ct-${Date.now()}`;
const PREFIX = `${TAG}`;

const load = (entity, records, extra = {}) => runIngest(`governance/${entity}`, {
  systemId, records, syncMode: 'delta', idGeneration: 'deterministic',
  idPrefix: `${PREFIX}-${entity}`, ...extra,
});
const rows = async (sql, params = []) => (await pool.query(sql, params)).rows;

beforeAll(async () => {
  ({ pool } = await bootContractApp());
  ({ runIngest } = await import('../src/routes/ingest/handlers.js'));
  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType","displayName") VALUES ('test',$1) RETURNING id`, [TAG])).rows[0].id;

  const people = await runIngest('principals', {
    systemId, syncMode: 'delta', idGeneration: 'deterministic', idPrefix: `${PREFIX}-principals`,
    records: ['alice', 'bob', 'carol', 'dave'].map(externalId => ({ externalId, displayName: externalId, principalType: 'User' })),
  });
  expect(people.status).toBe(201);
  const resources = await runIngest('resources', {
    systemId, syncMode: 'delta', idGeneration: 'deterministic', idPrefix: `${PREFIX}-resources`,
    records: [{ externalId: 'ent-1', displayName: 'Finance read', resourceType: 'Entitlement' }],
  });
  expect(resources.status).toBe(201);

  const campaigns = await load('certification-campaigns', [
    { externalId: 'q3', displayName: 'Q3 manager review', campaignType: 'Manager', campaignStatus: 'Completed',
      startDateTime: '2026-07-01T00:00:00Z', endDateTime: '2026-07-31T00:00:00Z',
      seriesId: 'quarterly', seriesDisplayName: 'Quarterly manager review', phase: 'End' },
    { externalId: 'q4', displayName: 'Q4 manager review', campaignType: 'Manager', campaignStatus: 'Active',
      startDateTime: '2026-10-01T00:00:00Z', endDateTime: '2026-10-31T00:00:00Z',
      seriesId: 'quarterly', seriesDisplayName: 'Quarterly manager review' },
  ]);
  expect(campaigns.body).toMatchObject({ table: 'CertificationCampaigns', inserted: 2 });

  const reviewers = await load('certification-reviewers', [
    { certificationCampaignExternalId: 'q3', principalExternalId: 'bob' },
    { certificationCampaignExternalId: 'q4', principalExternalId: 'bob', actingPrincipalExternalId: 'carol', redirectReason: 'Forwarded' },
    { certificationCampaignExternalId: 'q4', principalExternalId: 'dave' },
  ]);
  expect(reviewers.body).toMatchObject({ table: 'CertificationReviewers', inserted: 3 });

  const decisions = await load('certifications', [
    { externalId: 'q3-item-1', certificationCampaignExternalId: 'q3', resourceExternalId: 'ent-1', principalExternalId: 'alice',
      reviewedByExternalId: 'bob', decision: 'Approve', reviewedDateTime: '2026-07-10T09:00:00Z' },
    { externalId: 'q4-item-1', certificationCampaignExternalId: 'q4', resourceExternalId: 'ent-1', principalExternalId: 'alice',
      reviewedByExternalId: 'carol', decision: 'Deny', reviewedDateTime: '2026-10-05T09:00:00Z' },
    { externalId: 'q4-item-2', certificationCampaignExternalId: 'q4', resourceExternalId: 'ent-1', principalExternalId: 'dave',
      decision: 'NotReviewed' },
  ]);
  expect(decisions.body).toMatchObject({ table: 'CertificationDecisions', inserted: 3 });
});

afterAll(async () => {
  for (const t of ['CertificationDecisions', 'CertificationCampaigns', 'ResourceAssignments', 'Resources', 'Principals']) {
    await pool?.query(`DELETE FROM "${t}" WHERE "systemId" = $1`, [systemId]);
  }
  await pool?.query(`DELETE FROM "Systems" WHERE id = $1`, [systemId]);
  await pool?.end();
  delete process.env.USE_SQL;
});

describe('access-review campaigns through the ingest', () => {
  it('stores a campaign with its series, and what the source adds as attributes', async () => {
    const [q3] = await rows(
      `SELECT "externalId","campaignType","campaignStatus","startDateTime","endDateTime","seriesId","seriesDisplayName","extendedAttributes"
         FROM "CertificationCampaigns" WHERE "systemId" = $1 AND "displayName" = 'Q3 manager review'`, [systemId]);
    expect(q3).toMatchObject({ externalId: 'q3', campaignType: 'Manager', campaignStatus: 'Completed',
      seriesId: 'quarterly', seriesDisplayName: 'Quarterly manager review', extendedAttributes: { phase: 'End' } });
    expect(q3.endDateTime.toISOString()).toBe('2026-07-31T00:00:00.000Z');
  });

  it('joins every decision to its own campaign, the reviewed access and who decided', async () => {
    const found = await rows(
      `SELECT c."displayName" AS campaign, r."displayName" AS resource, p."displayName" AS account,
              by."displayName" AS "decidedBy", d.decision
         FROM "CertificationDecisions" d
         JOIN "CertificationCampaigns" c ON c.id = d."certificationCampaignId"
         JOIN "Resources" r ON r.id = d."resourceId"
         JOIN "Principals" p ON p.id = d."principalId"
         LEFT JOIN "Principals" by ON by.id = d."reviewedByPrincipalId"
        WHERE d."systemId" = $1 ORDER BY c."displayName", p."displayName"`, [systemId]);
    expect(found).toEqual([
      { campaign: 'Q3 manager review', resource: 'Finance read', account: 'alice', decidedBy: 'bob', decision: 'Approve' },
      { campaign: 'Q4 manager review', resource: 'Finance read', account: 'alice', decidedBy: 'carol', decision: 'Deny' },
      { campaign: 'Q4 manager review', resource: 'Finance read', account: 'dave', decidedBy: null, decision: 'NotReviewed' },
    ]);
  });

  it('gives the completion of a campaign from its decisions', async () => {
    const found = await rows(
      `SELECT c."displayName" AS campaign, COUNT(*)::int AS items,
              COUNT(*) FILTER (WHERE d.decision <> 'NotReviewed')::int AS decided
         FROM "CertificationCampaigns" c JOIN "CertificationDecisions" d ON d."certificationCampaignId" = c.id
        WHERE c."systemId" = $1 GROUP BY c."displayName" ORDER BY c."displayName"`, [systemId]);
    expect(found).toEqual([
      { campaign: 'Q3 manager review', items: 1, decided: 1 },
      { campaign: 'Q4 manager review', items: 2, decided: 1 },
    ]);
  });

  it('tells who was asked from who holds the review now', async () => {
    const found = await rows(
      `SELECT c."displayName" AS campaign, asked."displayName" AS asked, acting."displayName" AS acting, rv."redirectReason"
         FROM "CertificationReviewers" rv
         JOIN "CertificationCampaigns" c ON c.id = rv."certificationCampaignId"
         JOIN "Principals" asked ON asked.id = rv."principalId"
         LEFT JOIN "Principals" acting ON acting.id = rv."actingPrincipalId"
        WHERE rv."systemId" = $1 ORDER BY c."displayName", asked."displayName"`, [systemId]);
    expect(found).toEqual([
      { campaign: 'Q3 manager review', asked: 'bob', acting: null, redirectReason: null },
      { campaign: 'Q4 manager review', asked: 'bob', acting: 'carol', redirectReason: 'Forwarded' },
      { campaign: 'Q4 manager review', asked: 'dave', acting: null, redirectReason: null },
    ]);
  });

  it('updates a reviewer in place when the same person is sent again', async () => {
    const again = await load('certification-reviewers', [
      { certificationCampaignExternalId: 'q3', principalExternalId: 'bob', actingPrincipalExternalId: 'dave', redirectReason: 'Reassigned' },
    ]);
    expect(again.body).toMatchObject({ inserted: 0, updated: 1 });
    const [{ n }] = await rows(`SELECT COUNT(*)::int AS n FROM "CertificationReviewers" WHERE "systemId" = $1`, [systemId]);
    expect(n).toBe(3);
  });

  it('refuses a redirect reason the model does not know, before the database does', async () => {
    const out = await load('certification-reviewers', [
      { certificationCampaignExternalId: 'q3', principalExternalId: 'alice', redirectReason: 'Stolen' }]);
    expect(out.status).toBe(400);
    await expect(pool.query(
      `UPDATE "CertificationReviewers" SET "redirectReason" = 'Stolen' WHERE "systemId" = $1`, [systemId]))
      .rejects.toThrow(/ck_CertificationReviewers_redirectReason/);
  });

  it('reconciles the reviewers of one campaign and leaves the other campaign alone', async () => {
    const [{ id: q4 }] = await rows(`SELECT id FROM "CertificationCampaigns" WHERE "systemId" = $1 AND "externalId" = 'q4'`, [systemId]);
    const out = await load('certification-reviewers',
      [{ certificationCampaignExternalId: 'q4', principalExternalId: 'dave' }],
      { syncMode: 'full', scope: { certificationCampaignId: q4 } });
    expect(out.body).toMatchObject({ deleted: 1 });
    const left = await rows(
      `SELECT c."externalId" AS campaign, p."displayName" AS asked FROM "CertificationReviewers" rv
         JOIN "CertificationCampaigns" c ON c.id = rv."certificationCampaignId" JOIN "Principals" p ON p.id = rv."principalId"
        WHERE rv."systemId" = $1 ORDER BY 1, 2`, [systemId]);
    expect(left).toEqual([{ campaign: 'q3', asked: 'bob' }, { campaign: 'q4', asked: 'dave' }]);
  });

  it('removes a campaign with its reviewers, and keeps the decisions taken in it', async () => {
    await pool.query(`DELETE FROM "CertificationCampaigns" WHERE "systemId" = $1 AND "externalId" = 'q3'`, [systemId]);
    const [{ reviewers }] = await rows(
      `SELECT COUNT(*)::int AS reviewers FROM "CertificationReviewers" rv
        WHERE rv."systemId" = $1 AND NOT EXISTS (SELECT 1 FROM "CertificationCampaigns" c WHERE c.id = rv."certificationCampaignId")`, [systemId]);
    expect(reviewers).toBe(0);
    const [{ q4left }] = await rows(`SELECT COUNT(*)::int AS q4left FROM "CertificationReviewers" WHERE "systemId" = $1`, [systemId]);
    expect(q4left).toBe(1);
    const [{ decisions }] = await rows(`SELECT COUNT(*)::int AS decisions FROM "CertificationDecisions" WHERE "systemId" = $1`, [systemId]);
    expect(decisions).toBe(3);
  });
});
