// Contract test — the upgrade of stored access-review decisions to campaigns
// and to one set of outcome words (migrations 135, 136 and 137), against a real
// PostgreSQL schema.
//
// The migrations have already run (on an empty table) when the contract
// database was built. Here the decisions table is put back the way migration
// 002 made it, decisions are stored the way they looked then, and the
// migrations' SQL runs again the way an upgrade runs it: 135 gives every
// decision its campaign, 136 moves the round's settings to the campaign and
// removes the copies, 137 translates the outcome and renames who decided. In
// between, 135 runs a second time after "a crawler" changed what it derived, to
// prove it only fills what is empty. 137 runs last, in its own block, and
// leaves the table the way every other contract test expects it.
//
// Each scenario is one way stored decisions look in the field:
//   - an Entra round (round id, name, settings and contacted reviewers on every decision);
//   - a round whose decisions disagree on the status;
//   - a midPoint campaign (OID and name in extendedAttributes, no round id);
//   - a decision that names no round at all (a CSV import);
//   - blobs that are not what they should be, which must not stop the upgrade.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { bootContractApp } from '../test-utils/contractApp.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const migration = name => readFileSync(join(__dirname, '..', 'src', 'db', 'migrations', name), 'utf8');
const BACKFILL = migration('135_certification_campaigns_backfill.sql');
const CLEANUP = migration('136_certification_decisions_round_columns.sql');
const OUTCOMES = migration('137_certification_decision_outcomes.sql');

// The table as it was before migration 137: any word as a decision, who decided
// in "reviewedBy", and the two columns nothing wrote.
const BEFORE_OUTCOMES = `
  ALTER TABLE "CertificationDecisions" DROP CONSTRAINT IF EXISTS "ck_CertificationDecisions_decision";
  DROP INDEX IF EXISTS "ix_CD_reviewedByPrincipalId";
  ALTER TABLE "CertificationDecisions" RENAME COLUMN "reviewedByPrincipalId" TO "reviewedBy";
  ALTER TABLE "CertificationDecisions"
    DROP COLUMN IF EXISTS "decisionDetail",
    ADD COLUMN IF NOT EXISTS "reviewedResourceId" UUID,
    ADD COLUMN IF NOT EXISTS "reviewedResourceDisplayName" TEXT`;

// The columns migration 136 removes, as migration 002 declared them.
const OLD_COLUMNS = `
  ALTER TABLE "CertificationDecisions"
    ADD COLUMN IF NOT EXISTS "reviewDefinitionId" UUID,
    ADD COLUMN IF NOT EXISTS "reviewInstanceId" UUID,
    ADD COLUMN IF NOT EXISTS "reviewInstanceStatus" TEXT,
    ADD COLUMN IF NOT EXISTS "reviewInstanceStartDateTime" TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS "reviewInstanceEndDateTime" TIMESTAMPTZ`;

// What a source could have stored as the decision, and what migration 137 makes of it.
const WORDS = [
  { stored: 'Approve',     decision: 'Approve',     detail: null },
  { stored: 'DontKnow',    decision: 'DontKnow',    detail: null },
  { stored: 'NotReviewed', decision: 'NotReviewed', detail: null },
  { stored: 'Approved',    decision: 'Approve',     detail: 'Approved' },
  { stored: 'approve',     decision: 'Approve',     detail: 'approve' },
  { stored: 'Denied',      decision: 'Deny',        detail: 'Denied' },
  { stored: 'Reduce',      decision: 'Deny',        detail: 'reduce', ext: { caseId: '9', outcome: 'reduce' }, extAfter: { caseId: '9' } },
  { stored: 'NotNotified', decision: 'NotReviewed', detail: 'NotNotified' },
  { stored: 'NoDecision',  decision: 'NotReviewed', detail: 'notDecided', ext: { outcome: 'notDecided' }, extAfter: null },
  { stored: 'NoResponse',  decision: 'NotReviewed', detail: 'NoResponse', ext: { outcome: '' }, extAfter: { outcome: '' } },
  { stored: 'Remediated',  decision: null,          detail: 'Remediated' },
  { stored: null,          decision: null,          detail: null },
];

let pool;
let entraSystem;
let otherSystem;
const TAG = `ccu-ct-${Date.now()}`;

const ids = {
  roundA: randomUUID(), roundB: randomUUID(), definition: randomUUID(),
  midpoint: randomUUID().toUpperCase(),          // stored in upper case, on purpose
  ann: randomUUID(), bob: randomUUID(), known: randomUUID(),
};
// The stored decisions, by scenario.
const stored = { roundA: [], roundB: [], midpoint: [], oddOid: [], nothing: [], linked: [], words: [] };

async function decision(group, systemId, columns) {
  const id = randomUUID();
  stored[group].push(id);
  const row = { id, systemId, ...columns };
  if (row.extendedAttributes) row.extendedAttributes = JSON.stringify(row.extendedAttributes);
  const names = Object.keys(row);
  await pool.query(
    `INSERT INTO "CertificationDecisions" (${names.map(n => `"${n}"`).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
    names.map(n => row[n]));
}
const rows = async (sql, params = []) => (await pool.query(sql, params)).rows;
const campaign = async id => (await rows(`SELECT * FROM "CertificationCampaigns" WHERE "id" = $1`, [id]))[0];
const decisions = group => rows(
  `SELECT "certificationCampaignId", "extendedAttributes" FROM "CertificationDecisions" WHERE "id" = ANY($1::uuid[]) ORDER BY "decision"`,
  [stored[group]]);

beforeAll(async () => {
  ({ pool } = await bootContractApp());
  const system = async type => (await pool.query(
    `INSERT INTO "Systems" ("systemType","displayName") VALUES ($1,$2) RETURNING id`, [type, `${TAG}-${type}`])).rows[0].id;
  entraSystem = await system('EntraID');
  otherSystem = await system('test');
  await pool.query(BEFORE_OUTCOMES);
  await pool.query(OLD_COLUMNS);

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
  const roundAExtras = { reviewName: 'Finance package review', contactedReviewers: contacted, defaultDecision: 'Deny', autoApplyDecisions: true };
  // Round A: two decisions that agree on everything; one also has something of its own.
  await decision('roundA', entraSystem, { ...roundA, decision: 'Approve', extendedAttributes: { ...roundAExtras, appliedBy: ids.ann, applyResult: 'AppliedSuccessfully' } });
  await decision('roundA', entraSystem, { ...roundA, decision: 'NotReviewed', extendedAttributes: roundAExtras });
  // Round B: decisions that disagree on the status, no name, and a reviewers value that is not a list.
  await decision('roundB', otherSystem, { reviewInstanceId: ids.roundB, reviewInstanceStatus: 'InProgress', decision: 'Approve', extendedAttributes: { contactedReviewers: 'nobody' } });
  await decision('roundB', otherSystem, { reviewInstanceId: ids.roundB, reviewInstanceStatus: 'Completed', decision: 'Deny' });
  // midPoint: the campaign is only named in extendedAttributes.
  await decision('midpoint', otherSystem, { reviewInstanceStatus: 'closed', decision: 'Certify', extendedAttributes: { campaign: 'Q1 review', campaignOid: ids.midpoint, caseId: '1', outcome: 'accept' } });
  await decision('midpoint', otherSystem, { reviewInstanceStatus: 'closed', decision: 'Revoke', extendedAttributes: { campaign: 'Q1 review', campaignOid: ids.midpoint, caseId: '2', outcome: 'revoke' } });
  // A campaign OID that is not a UUID, and a decision that names nothing.
  await decision('oddOid', otherSystem, { decision: 'Approve', extendedAttributes: { campaign: 'Odd', campaignOid: 'camp-1' } });
  await decision('nothing', otherSystem, { decision: 'Approve' });
  // A decision the crawler already linked to a campaign of its own stays as it is.
  await pool.query(
    `INSERT INTO "CertificationCampaigns" ("id","systemId","displayName","campaignStatus","extendedAttributes")
     VALUES ($1,$2,'From the crawler','Active','{"defaultDecision":"None"}')`,
    [ids.known, otherSystem]);
  await decision('linked', otherSystem, { reviewInstanceId: ids.roundB, certificationCampaignId: ids.known, decision: 'Approve', extendedAttributes: { defaultDecision: 'Approve' } });
  // One decision per word a source could have stored (justification = the word, to find it back).
  for (const word of WORDS) {
    await decision('words', otherSystem, { decision: word.stored, justification: word.stored ?? '(none)', reviewedBy: ids.ann, ...(word.ext ? { extendedAttributes: word.ext } : {}) });
  }

  await pool.query(BACKFILL);
  // A crawler runs between two starts of the upgrade: it renames a campaign and
  // records that a review was handed on. The second run must leave both alone.
  await pool.query(`UPDATE "CertificationCampaigns" SET "displayName" = 'Renamed by the crawler' WHERE "id" = $1`, [ids.roundA]);
  await pool.query(
    `UPDATE "CertificationReviewers" SET "actingPrincipalId" = $2, "redirectReason" = 'Delegated'
      WHERE "certificationCampaignId" = $1 AND "principalId" = $3`, [ids.roundA, ids.bob, ids.ann]);
  await pool.query(BACKFILL);
  await pool.query(CLEANUP);
  await pool.query(CLEANUP);   // and the clean-up twice: nothing left to do, no error
});

afterAll(async () => {
  if (!pool) return;
  await pool.query(`DELETE FROM "CertificationDecisions" WHERE "id" = ANY($1::uuid[])`, [Object.values(stored).flat()]);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = ANY($1::int[])`, [[entraSystem, otherSystem]]);
});

describe('migration 135 — campaigns for stored decisions', () => {
  it('turns an Entra round into a campaign with what its decisions say about it', async () => {
    const c = await campaign(ids.roundA);
    expect(c).toMatchObject({
      systemId: entraSystem, externalId: ids.roundA,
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
    const of = async group => (await decisions(group)).map(r => r.certificationCampaignId);
    expect(await of('roundA')).toEqual([ids.roundA, ids.roundA]);
    expect(await of('roundB')).toEqual([ids.roundB, ids.roundB]);
    expect(await of('midpoint')).toEqual([ids.midpoint.toLowerCase(), ids.midpoint.toLowerCase()]);
    // Not a UUID, and nothing named: no campaign, and no campaign invented for them.
    expect(await of('oddOid')).toEqual([null]);
    expect(await of('nothing')).toEqual([null]);
    // The one the crawler linked keeps its own campaign, whatever round it named.
    expect(await of('linked')).toEqual([ids.known]);
    const made = await rows(`SELECT COUNT(*)::int AS n FROM "CertificationCampaigns" WHERE "systemId" = ANY($1::int[])`, [[entraSystem, otherSystem]]);
    expect(made[0].n).toBe(4);   // round A, round B, midPoint, and the crawler's own
  });

  it('lists who was asked once each, skipping entries without a usable id', async () => {
    const asked = await rows(
      `SELECT "principalId", "principalDisplayName", "systemId", "extendedAttributes"
         FROM "CertificationReviewers" WHERE "certificationCampaignId" = $1 ORDER BY "principalDisplayName"`, [ids.roundA]);
    expect(asked).toEqual([
      { principalId: ids.ann, principalDisplayName: 'Ann', systemId: entraSystem, extendedAttributes: { userPrincipalName: 'ann@example.test' } },
      { principalId: ids.bob, principalDisplayName: 'Bob', systemId: entraSystem, extendedAttributes: null },
    ]);
    // A reviewers value that is not a list yields nobody, and does not stop the upgrade.
    const others = await rows(
      `SELECT COUNT(*)::int AS n FROM "CertificationReviewers" WHERE "certificationCampaignId" = ANY($1::uuid[])`,
      [[ids.roundB, ids.midpoint.toLowerCase(), ids.known]]);
    expect(others[0].n).toBe(0);
  });

  it('keeps what a crawler wrote between two runs', async () => {
    expect((await campaign(ids.roundA)).displayName).toBe('Renamed by the crawler');
    expect((await campaign(ids.known)).campaignStatus).toBe('Active');
    const handedOn = await rows(
      `SELECT "actingPrincipalId", "redirectReason" FROM "CertificationReviewers" WHERE "certificationCampaignId" = $1 ORDER BY "principalDisplayName"`, [ids.roundA]);
    expect(handedOn).toEqual([
      { actingPrincipalId: ids.bob, redirectReason: 'Delegated' },
      { actingPrincipalId: null, redirectReason: null },
    ]);
  });
});

describe('migration 136 — a decision no longer repeats its round', () => {
  it('moves the round\'s settings to the campaign, where the campaign does not say otherwise', async () => {
    expect((await campaign(ids.roundA)).extendedAttributes).toEqual({ defaultDecision: 'Deny', autoApplyDecisions: true });
    // No settings on the decisions: the campaign's attributes stay empty.
    expect((await campaign(ids.roundB)).extendedAttributes).toBeNull();
    expect((await campaign(ids.midpoint.toLowerCase())).extendedAttributes).toBeNull();
    // The crawler's own campaign already says 'None'; the decision's 'Approve' does not replace it.
    expect((await campaign(ids.known)).extendedAttributes).toEqual({ defaultDecision: 'None' });
  });

  it('removes the copies from decisions that have a campaign, keeping what is the decision\'s own', async () => {
    const ext = async group => (await decisions(group)).map(r => r.extendedAttributes);
    expect(await ext('roundA')).toEqual([{ appliedBy: ids.ann, applyResult: 'AppliedSuccessfully' }, null]);
    expect(await ext('roundB')).toEqual([null, null]);
    expect(await ext('midpoint')).toEqual([{ caseId: '1', outcome: 'accept' }, { caseId: '2', outcome: 'revoke' }]);
    expect(await ext('linked')).toEqual([null]);
  });

  it('leaves a decision without a campaign as it was', async () => {
    expect((await decisions('oddOid'))[0].extendedAttributes).toEqual({ campaign: 'Odd', campaignOid: 'camp-1' });
    expect((await decisions('nothing'))[0].extendedAttributes).toBeNull();
  });

  it('drops the round columns', async () => {
    const left = await rows(
      `SELECT column_name FROM information_schema.columns
        WHERE table_name = 'CertificationDecisions' AND column_name LIKE 'review%' ORDER BY 1`);
    expect(left.map(r => r.column_name)).toEqual(['reviewedBy', 'reviewedByDisplayName', 'reviewedDateTime', 'reviewedResourceDisplayName', 'reviewedResourceId']);
  });
});

describe('migration 137 — one set of outcome words', () => {
  beforeAll(async () => {
    await pool.query(OUTCOMES);
    await pool.query(OUTCOMES);   // twice: nothing left to translate, no error
  });

  const word = async was => (await rows(
    `SELECT "decision", "decisionDetail", "extendedAttributes", "reviewedByPrincipalId" FROM "CertificationDecisions"
      WHERE "id" = ANY($1::uuid[]) AND "justification" = $2`, [stored.words, was ?? '(none)']))[0];

  it.each(WORDS)('stores "$stored" as $decision, with the source\'s word beside it', async ({ stored: was, decision: now, detail, ext, extAfter }) => {
    const row = await word(was);
    expect(row.decision).toBe(now);
    expect(row.decisionDetail).toBe(detail);
    // The source's word moves out of the attributes only when it became the detail.
    expect(row.extendedAttributes).toEqual(ext ? extAfter : null);
  });

  it('translates midPoint\'s stored decisions and keeps midPoint\'s own word', async () => {
    const midpoint = await rows(
      `SELECT "decision", "decisionDetail", "extendedAttributes" FROM "CertificationDecisions" WHERE "id" = ANY($1::uuid[]) ORDER BY "decisionDetail"`,
      [stored.midpoint]);
    expect(midpoint).toEqual([
      { decision: 'Approve', decisionDetail: 'accept', extendedAttributes: { caseId: '1' } },
      { decision: 'Deny', decisionDetail: 'revoke', extendedAttributes: { caseId: '2' } },
    ]);
  });

  it('keeps who decided, under the column\'s new name', async () => {
    expect((await word('Approved')).reviewedByPrincipalId).toBe(ids.ann);
    const names = (await rows(
      `SELECT column_name FROM information_schema.columns
        WHERE table_name = 'CertificationDecisions' AND column_name LIKE 'review%' ORDER BY 1`)).map(r => r.column_name);
    expect(names).toEqual(['reviewedByDisplayName', 'reviewedByPrincipalId', 'reviewedDateTime']);
  });

  it('accepts no other word from here on', async () => {
    await expect(pool.query(
      `INSERT INTO "CertificationDecisions" ("id", "systemId", "decision") VALUES (gen_random_uuid(), $1, 'Certify')`, [otherSystem]))
      .rejects.toThrow(/ck_CertificationDecisions_decision/);
    // No decision at all stays possible: a source may not say.
    const id = randomUUID();
    stored.words.push(id);
    await pool.query(`INSERT INTO "CertificationDecisions" ("id", "systemId") VALUES ($1, $2)`, [id, otherSystem]);
  });
});
