// Contract test — the review status of a business role, against a real
// PostgreSQL schema.
//
// lib/businessRoleReview.js is the one definition of "the newest review of a
// role and how it went" (governance overview, Business Roles list, a role's own
// page, a unit's team overview). The unit tests pin its text; here it runs, on
// one role per outcome, each with an OLDER campaign that says something else,
// so a query that judged the wrong campaign, or all of them together, fails.

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { bootContractApp } from '../test-utils/contractApp.js';
import { ROLE_REVIEW_SQL, lastReviewCtes } from '../src/lib/businessRoleReview.js';

let pool;
let systemId;
const TAG = `brr-ct-${Date.now()}`;
const DAY = 86400000;
const at = days => new Date(Date.now() + days * DAY).toISOString();

const roles = {};        // name -> resource id
const campaignIds = [];
const decisionIds = [];

async function campaign(endsInDays, status = 'Completed') {
  const id = randomUUID();
  campaignIds.push(id);
  await pool.query(
    `INSERT INTO "CertificationCampaigns" ("id","systemId","displayName","campaignStatus","startDateTime","endDateTime")
     VALUES ($1,$2,$3,$4,$5,$6)`, [id, systemId, `${TAG} ${endsInDays}`, status, at(endsInDays - 14), at(endsInDays)]);
  return id;
}

// One decision on a role in a campaign. decidedInDays null = still open.
async function decide(role, campaignId, decidedInDays, by = 'Reviewer') {
  const id = randomUUID();
  decisionIds.push(id);
  await pool.query(
    `INSERT INTO "CertificationDecisions" ("id","systemId","resourceId","certificationCampaignId","decision","reviewedDateTime","reviewedByDisplayName")
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, systemId, roles[role], campaignId, decidedInDays === null ? 'NotReviewed' : 'Approve',
      decidedInDays === null ? null : at(decidedInDays), decidedInDays === null ? 'Zed (asked)' : by]);
}

beforeAll(async () => {
  ({ pool } = await bootContractApp());
  systemId = (await pool.query(
    `INSERT INTO "Systems" ("systemType","displayName") VALUES ('test',$1) RETURNING id`, [TAG])).rows[0].id;
  for (const name of ['compliant', 'inProgress', 'missed', 'late', 'noCampaign', 'never']) {
    roles[name] = randomUUID();
    await pool.query(
      `INSERT INTO "Resources" ("id","systemId","displayName","resourceType") VALUES ($1,$2,$3,'BusinessRole')`,
      [roles[name], systemId, `${TAG} ${name}`]);
  }

  // Compliant: the newest campaign (ended 10 days ago) was fully decided in
  // time. An older one was missed; it must not count.
  const cOld = await campaign(-100);
  await decide('compliant', cOld, null);
  const cNew = await campaign(-10);
  await decide('compliant', cNew, -12, 'Ann');
  await decide('compliant', cNew, -11, 'Bob');

  // In Progress: the newest campaign still runs and has an open item. The older one was fine.
  const pOld = await campaign(-90);
  await decide('inProgress', pOld, -95);
  const pNew = await campaign(5, 'InProgress');
  await decide('inProgress', pNew, -1);
  await decide('inProgress', pNew, null);

  // Missed: the newest campaign ended 7 days ago with an item still open.
  const mOld = await campaign(-80);
  await decide('missed', mOld, -85);
  const mNew = await campaign(-7);
  await decide('missed', mNew, -9);
  await decide('missed', mNew, null);

  // Reviewed Late: everything decided, one of them 3 days after the deadline.
  const lNew = await campaign(-20);
  await decide('late', lNew, -25);
  await decide('late', lNew, -17);

  // Decisions that name no campaign give no status; a role without decisions neither.
  await decide('noCampaign', null, -3);

  // The same campaign also reviewed ANOTHER role with an open item: that must
  // not make the compliant role look unfinished.
  await decide('missed', cNew, null);
});

afterAll(async () => {
  if (!pool) return;
  await pool.query(`DELETE FROM "CertificationDecisions" WHERE "id" = ANY($1::uuid[])`, [decisionIds]);
  await pool.query(`DELETE FROM "CertificationCampaigns" WHERE "id" = ANY($1::uuid[])`, [campaignIds]);
  await pool.query(`DELETE FROM "Resources" WHERE "id" = ANY($1::uuid[])`, [Object.values(roles)]);
  await pool.query(`DELETE FROM "Systems" WHERE "id" = $1`, [systemId]);
});

describe('the review status of a business role', () => {
  let byRole;
  beforeAll(async () => {
    const { rows } = await pool.query(ROLE_REVIEW_SQL, [Object.values(roles)]);
    byRole = new Map(rows.map(r => [Object.keys(roles).find(k => roles[k] === r.resourceId), r]));
  });

  it('judges the newest campaign only, per role', () => {
    expect(byRole.get('compliant')).toMatchObject({ complianceStatus: 'Compliant', daysOverdue: 10 });
    expect(byRole.get('inProgress')).toMatchObject({ complianceStatus: 'In Progress', daysOverdue: 0 });
    expect(byRole.get('late')).toMatchObject({ complianceStatus: 'Reviewed Late', daysOverdue: 20 });
  });

  it('calls a role missed for its own newest campaign, not for another role\'s open item in a newer one', () => {
    // 'missed' also has an open item in the compliant role's campaign, which ended
    // 10 days ago; its newest campaign by deadline is its own, 7 days ago.
    expect(byRole.get('missed')).toMatchObject({ complianceStatus: 'Missed', daysOverdue: 7 });
  });

  it('gives no status to a role whose decisions name no campaign, or that has none', () => {
    expect(byRole.has('noCampaign')).toBe(false);
    expect(byRole.has('never')).toBe(false);
    expect(byRole.size).toBe(4);
  });

  it('counts the decisions of the newest campaign and names the last person who decided', async () => {
    const { rows } = await pool.query(
      `WITH ${lastReviewCtes('WHERE cd."resourceId" = ANY($1::uuid[])')}
       SELECT * FROM "LastReviewPerAP"`, [[roles.compliant, roles.inProgress, roles.late]]);
    const of = name => rows.find(r => r.resourceId === roles[name]);
    expect(of('compliant')).toMatchObject({ totalDecisions: 2, onTime: 2, reviewedLate: 0, notReviewed: 0, lastReviewedBy: 'Bob', campaignStatus: 'Completed' });
    // The open item's "asked" name is not a reviewer who decided.
    expect(of('inProgress')).toMatchObject({ totalDecisions: 2, onTime: 1, reviewedLate: 0, notReviewed: 1, lastReviewedBy: 'Reviewer', campaignStatus: 'InProgress' });
    expect(of('late')).toMatchObject({ totalDecisions: 2, onTime: 1, reviewedLate: 1, notReviewed: 0 });
    expect(new Date(of('compliant').lastReviewDate).getTime()).toBeGreaterThan(Date.now() - 12 * DAY);
  });
});
