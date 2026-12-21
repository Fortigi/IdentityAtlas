// Static checks on migration 136. What it does to stored decisions and
// campaigns is verified against PostgreSQL in
// contract-tests/certificationCampaignsUpgrade.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '136_certification_decisions_round_columns.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n')
  .split(';').map(s => s.trim()).filter(Boolean);

const ROUND_COLUMNS = [
  'reviewDefinitionId', 'reviewInstanceId', 'reviewInstanceStatus',
  'reviewInstanceStartDateTime', 'reviewInstanceEndDateTime',
];
const ROUND_ATTRIBUTES = [
  'reviewName', 'contactedReviewers', 'defaultDecision', 'autoApplyDecisions', 'campaign', 'campaignOid',
];

describe('migration 136 — a decision no longer repeats its round', () => {
  it('moves the settings, strips the copies, then drops the columns, in that order', () => {
    expect(statements.map(s => s.split('\n')[0].trim())).toEqual([
      'UPDATE "CertificationCampaigns" c',
      'UPDATE "CertificationDecisions"',
      'ALTER TABLE "CertificationDecisions"',
    ]);
  });

  it('lets what the campaign already says win over what a decision repeats', () => {
    // jsonb || keeps the right-hand value for a key both sides have.
    expect(statements[0]).toContain(`s."settings" || COALESCE(c."extendedAttributes", '{}'::jsonb)`);
  });

  it('touches only decisions that have a campaign', () => {
    expect(statements[0]).toContain('d."certificationCampaignId" IS NOT NULL');
    expect(statements[1]).toContain('WHERE "certificationCampaignId" IS NOT NULL');
  });

  it('opens extendedAttributes only where it is an object', () => {
    for (const update of statements.slice(0, 2)) expect(update).toMatch(/jsonb_typeof\((d\.)?"extendedAttributes"\) = 'object'/);
  });

  it('removes exactly the attributes that describe the round', () => {
    const removed = [...statements[1].matchAll(/ - '(\w+)'/g)].map(m => m[1]);
    expect(removed.sort()).toEqual([...ROUND_ATTRIBUTES].sort());
    for (const attribute of ROUND_ATTRIBUTES) expect(statements[1].split('?|')[1]).toContain(`'${attribute}'`);
  });

  it('drops exactly the five round columns, and can run again', () => {
    const dropped = [...statements[2].matchAll(/DROP COLUMN IF EXISTS "(\w+)"/g)].map(m => m[1]);
    expect(dropped).toEqual(ROUND_COLUMNS);
    expect(statements[2]).not.toMatch(/DROP COLUMN "(?!IF)/);
  });
});
