// Static checks on migration 134. That the tables accept what the ingest writes
// is verified against PostgreSQL in
// contract-tests/certificationCampaigns.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { CERTIFICATION_REDIRECT_REASONS, SCHEMAS } from '../../ingest/validation.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '134_certification_campaigns.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');

// The column names of one CREATE TABLE, in order.
function columnsOf(table) {
  const body = statements.match(new RegExp(`CREATE TABLE "${table}" \\(([\\s\\S]*?)\\n\\);`))[1];
  return [...body.matchAll(/^\s+"(\w+)"\s+[A-Z]/gm)].map(m => m[1]);
}

describe('migration 134 — certification campaigns', () => {
  it('allows exactly the redirect reasons ingest accepts', () => {
    const allowed = statements.match(/CHECK \("redirectReason" IN \(([^)]*)\)\)/)[1]
      .split(',').map(s => s.trim().replace(/'/g, ''));
    expect(allowed).toEqual(CERTIFICATION_REDIRECT_REASONS);
  });

  it('gives every column of a campaign and a reviewer an ingest field', () => {
    // systemId comes from the envelope; a campaign's id may also be derived from externalId.
    const campaignFields = Object.keys(SCHEMAS['governance/certification-campaigns'].fields);
    expect(columnsOf('CertificationCampaigns').filter(c => c !== 'systemId')).toEqual(campaignFields);
    const reviewerFields = Object.keys(SCHEMAS['governance/certification-reviewers'].fields);
    for (const column of columnsOf('CertificationReviewers').filter(c => c !== 'systemId')) {
      expect(reviewerFields).toContain(column);
    }
  });

  it('removes a campaign\'s reviewers with it, and a system\'s campaigns with the system', () => {
    expect(statements).toMatch(/"certificationCampaignId"\s+UUID NOT NULL REFERENCES "CertificationCampaigns"\("id"\) ON DELETE CASCADE/);
    expect(statements.match(/REFERENCES "Systems"\("id"\) ON DELETE CASCADE/g)).toHaveLength(2);
  });

  it('keys a reviewer on the campaign and the person asked', () => {
    expect(statements).toMatch(/PRIMARY KEY \("certificationCampaignId", "principalId"\)/);
  });

  it('links a decision to its campaign without a foreign key, and touches no data', () => {
    expect(statements).toMatch(/ALTER TABLE "CertificationDecisions" ADD COLUMN "certificationCampaignId" UUID;/);
    expect(statements).not.toMatch(/UPDATE |DELETE FROM|INSERT INTO|DROP /);
  });
});
