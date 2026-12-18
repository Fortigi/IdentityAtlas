// Static checks on migration 135. What it derives from stored decisions is
// verified against PostgreSQL in
// contract-tests/certificationCampaignsBackfill.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '135_certification_campaigns_backfill.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n')
  .split(';').map(s => s.trim()).filter(Boolean);
const starting = word => statements.filter(s => s.startsWith(word));

describe('migration 135 — campaigns for stored decisions', () => {
  it('only inserts and updates: no structure changes and nothing removed', () => {
    expect(statements).toHaveLength(5);
    expect(starting('INSERT INTO')).toHaveLength(3);
    expect(starting('UPDATE')).toHaveLength(2);
  });

  it('never overwrites a campaign or a reviewer that is already there', () => {
    for (const insert of starting('INSERT INTO')) expect(insert).toMatch(/ON CONFLICT \([^)]+\) DO NOTHING$/);
  });

  it('only gives a campaign to decisions that have none yet', () => {
    for (const update of starting('UPDATE')) {
      expect(update).toMatch(/^UPDATE "CertificationDecisions"/);
      expect(update).toMatch(/AND "certificationCampaignId" IS NULL/);
    }
  });

  it('casts a value to uuid only where the same statement checks that it is one', () => {
    const uuidCheck = "~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'";
    const casting = statements.filter(s => s.includes('::uuid'));
    expect(casting).toHaveLength(3);
    for (const statement of casting) expect(statement).toContain(uuidCheck);
  });

  it('opens the reviewers list only where it is a list', () => {
    const reviewers = starting('INSERT INTO "CertificationReviewers"')[0];
    expect(reviewers).toContain(`jsonb_typeof(d."extendedAttributes"->'contactedReviewers') = 'array'`);
  });
});
