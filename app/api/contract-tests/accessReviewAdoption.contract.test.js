// Contract test — the two access-review adoption reports against a real
// PostgreSQL schema.
//
// The unit tests hand the templates rows the SQL is supposed to produce; this
// file proves the SQL produces them: rounds folded per campaign, a decision the
// platform applied (all-zero reviewer) not counted as a person's, the governed
// intent+actual pair counted as one member, and who was asked read from the
// campaign's reviewers, where a review that was handed on counts for the
// person who holds it now.
//
// The database is shared with the other contract files, so every assertion is
// scoped to this file's own system (adoption) or its own reviewers (response).

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import JSZip from 'jszip';
import { bootContractApp } from '../test-utils/contractApp.js';
import { asBinary } from '../test-utils/xlsxDownload.js';

const SYSTEM_NAME = 'contract-access-review-adoption';
const SYSTEM_REVIEWER = '00000000-0000-0000-0000-000000000000';

let agent;
let pool;
let systemId;

const people = { ann: randomUUID(), bob: randomUUID(), member: randomUUID(), carl: randomUUID(), dee: randomUUID() };
const roles = { reviewed: randomUUID(), auto: randomUUID(), none: randomUUID(), fresh: randomUUID(), notRequired: randomUUID() };
const DAY = 86400000;
const ago = days => new Date(Date.now() - days * DAY).toISOString();

// One decision in a campaign. The campaign (a finished round with that deadline)
// and who it asked are stored the first time the campaign is used. `asked` is a
// list of account ids, or of { id, acting } for a review that was handed on.
const campaigns = new Set();
async function decision(roleId, campaignId, endsDaysAgo, { reviewer, name, decision = 'Approve', asked }) {
  if (!campaigns.has(campaignId)) {
    campaigns.add(campaignId);
    await pool.query(
      `INSERT INTO "CertificationCampaigns" ("id", "systemId", "displayName", "campaignStatus", "endDateTime", "extendedAttributes")
       VALUES ($1, $2, 'CT round', 'Completed', $3, '{"defaultDecision":"Deny"}'::jsonb)`,
      [campaignId, systemId, ago(endsDaysAgo)]);
    for (const entry of asked) {
      const who = typeof entry === 'string' ? { id: entry } : entry;
      await pool.query(
        `INSERT INTO "CertificationReviewers" ("certificationCampaignId", "principalId", "systemId", "principalDisplayName",
            "actingPrincipalId", "actingPrincipalDisplayName", "redirectReason")
         VALUES ($1, $2, $3, 'asked', $4, $5, $6)`,
        [campaignId, who.id, systemId, who.acting ?? null, who.acting ? 'acting' : null, who.acting ? 'Forwarded' : null]);
    }
  }
  await pool.query(
    `INSERT INTO "CertificationDecisions" ("id", "systemId", "resourceId", "principalId", "decision",
        "reviewedByPrincipalId", "reviewedByDisplayName", "reviewedDateTime", "certificationCampaignId")
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [randomUUID(), systemId, roleId, people.member, decision, reviewer, name, ago(endsDaysAgo + 1), campaignId],
  );
}

beforeAll(async () => {
  ({ agent, pool } = await bootContractApp());
  const sys = await pool.query(
    `INSERT INTO "Systems" ("systemType", "displayName") VALUES ('test', $1) RETURNING "id"`, [SYSTEM_NAME],
  );
  systemId = sys.rows[0].id;

  for (const [key, id] of Object.entries(people)) {
    await pool.query(
      `INSERT INTO "Principals" ("id", "systemId", "displayName", "email", "principalType", "extendedAttributes")
       VALUES ($1, $2, $3, $4, 'User', '{}'::jsonb)`, [id, systemId, `CT ${key}`, `${key}@contract.example`]);
  }
  const role = (id, name, createdDaysAgo) => pool.query(
    `INSERT INTO "Resources" ("id", "systemId", "displayName", "resourceType", "createdDateTime")
     VALUES ($1, $2, $3, 'BusinessRole', $4)`, [id, systemId, name, ago(createdDaysAgo)]);
  await role(roles.reviewed, 'CT reviewed', 700);
  await role(roles.auto, 'CT auto-applied', 700);
  await role(roles.none, 'CT never reviewed', 700);
  await role(roles.fresh, 'CT brand new', 5);
  await role(roles.notRequired, 'CT review not required', 700);

  // Policies: "CT never reviewed" requires a review (so it stays, red); "CT
  // review not required" has two policies and neither requires one (left out).
  const policy = (resourceId, hasAccessReview) => pool.query(
    `INSERT INTO "AssignmentPolicies" ("systemId", "resourceId", "displayName", "hasAccessReview")
     VALUES ($1, $2, 'CT policy', $3)`, [systemId, resourceId, hasAccessReview]);
  await policy(roles.none, true);
  await policy(roles.none, false);
  await policy(roles.notRequired, false);
  await policy(roles.notRequired, false);

  // The same member held twice — governed intent and actual — is one member.
  for (const governed of [false, true]) {
    await pool.query(
      `INSERT INTO "ResourceAssignments" ("resourceId", "principalId", "assignmentType", "governed", "systemId")
       VALUES ($1, $2, 'Direct', $3, $4)`, [roles.reviewed, people.member, governed, systemId]);
  }

  // Reviewed: one round, Ann decided both items herself.
  const r1 = randomUUID();
  await decision(roles.reviewed, r1, 10, { reviewer: people.ann, name: 'CT ann', asked: [people.ann] });
  await decision(roles.reviewed, r1, 10, { reviewer: people.ann, name: 'CT ann', decision: 'Deny', asked: [people.ann] });
  // Auto-applied: two rounds Bob was asked to do; each closed by the platform.
  for (const days of [100, 20]) {
    await decision(roles.auto, randomUUID(), days, { reviewer: SYSTEM_REVIEWER, name: 'AAD Access Reviews', asked: [people.bob] });
  }
  // A third round on the same role: Carl was asked, but all his review work is
  // forwarded to Dee. Nobody answered, so it is Dee who did not respond.
  await decision(roles.auto, randomUUID(), 15, { reviewer: SYSTEM_REVIEWER, name: 'AAD Access Reviews', asked: [{ id: people.carl, acting: people.dee }] });
});

afterAll(async () => {
  await pool.query(`DELETE FROM "CertificationDecisions" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "CertificationCampaigns" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "AssignmentPolicies" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "ResourceAssignments" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "Resources" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "Principals" WHERE "systemId" = $1`, [systemId]);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = $1`, [systemId]);
  await pool.end();
  delete process.env.USE_SQL; // singleFork — env mutations leak across files
});

describe('GET /reports/access-review-adoption/rows', () => {
  it('tells a review a person did from one the platform closed, and lists the never-reviewed and the new apart', async () => {
    const res = await agent.get('/api/reports/access-review-adoption/rows');
    expect(res.status).toBe(200);
    const rows = res.body.rows.filter(r => r.systemName === SYSTEM_NAME);
    const by = Object.fromEntries(rows.map(r => [r.businessRole, r]));

    expect(rows.map(r => r.businessRole)).toEqual(['CT never reviewed', 'CT auto-applied', 'CT reviewed', 'CT brand new']);
    expect(by['CT reviewed']).toMatchObject({
      status: 'Reviewed by a person', members: 1, reviews: 1, humanReviews: 1,
      latestReviewDecisions: 2, latestReviewByPerson: 2, lastHumanReviewer: 'CT ann', daysSinceHumanReview: 11,
      _entity: { kind: 'access-package', id: roles.reviewed },
    });
    expect(by['CT auto-applied']).toMatchObject({
      status: 'Never reviewed by a person', reviews: 3, humanReviews: 0, lastHumanReview: null,
      latestReviewDecisions: 1, latestReviewByPerson: 0, latestReviewNotByPerson: 1,
      // The round's "if reviewers don't respond" setting comes from the campaign.
      defaultDecision: 'Deny',
    });
    expect(by['CT never reviewed']).toMatchObject({ status: 'No review yet', reviews: 0, reviewRequired: 'Yes' });
    expect(by['CT brand new']).toMatchObject({ status: 'New, no review yet', reviewRequired: null });
    expect(res.body.notices.some(n => /left out because none of their policies requires/.test(n.text))).toBe(true);
  });

  it('shows a role that does not require a review when asked to', async () => {
    const res = await agent.get('/api/reports/access-review-adoption/rows?includeNotRequired=true');
    expect(res.status).toBe(200);
    const row = res.body.rows.find(r => r.businessRole === 'CT review not required');
    expect(row).toMatchObject({ status: 'No review yet', reviewRequired: 'No' });
  });

  it('downloads a workbook with the charts tab', async () => {
    const res = await asBinary(agent.get('/api/reports/access-review-adoption/export?format=xlsx'));
    expect(res.status).toBe(200);
    const zip = await JSZip.loadAsync(res.body);
    expect(zip.file('xl/charts/chartReport1.xml')).toBeTruthy();
    expect(zip.file('xl/charts/chartReport2.xml')).toBeTruthy();
  });
});

describe('GET /reports/access-reviewer-response/rows', () => {
  it('reads who was asked from the campaign, and does not credit them with the platform\'s decisions', async () => {
    const res = await agent.get('/api/reports/access-reviewer-response/rows');
    expect(res.status).toBe(200);
    const mine = res.body.rows.filter(r => r.email?.endsWith('@contract.example'));
    const by = Object.fromEntries(mine.map(r => [r.reviewer, r]));

    expect(mine.map(r => r.reviewer).sort()).toEqual(['CT ann', 'CT bob', 'CT dee']);
    // A forwarded review counts for the person who holds it, not the one first asked.
    expect(by['CT dee']).toMatchObject({ verdict: 'Never responded', roundsAsked: 1, roundsAnswered: 0, roundsMissed: 1 });
    expect(by['CT carl']).toBeUndefined();
    expect(by['CT bob']).toMatchObject({
      verdict: 'Never responded', roundsAsked: 2, roundsAnswered: 0, roundsMissed: 2, decisions: 0,
      department: null, _entity: { kind: 'user', id: people.bob },
    });
    expect(by['CT ann']).toMatchObject({
      verdict: 'Reviews consistently', roundsAsked: 1, roundsAnswered: 1, decisions: 2, approvedShare: 50, deniedShare: 50,
    });
    // The platform itself is never a reviewer.
    expect(res.body.rows.some(r => /access reviews/i.test(r.reviewer))).toBe(false);
  });
});
