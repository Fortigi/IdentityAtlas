// Static checks on migration 137. What it does to stored decisions is verified
// against PostgreSQL in contract-tests/certificationCampaignsUpgrade.contract.test.js.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { CERTIFICATION_DECISION_OUTCOMES, SCHEMAS } from '../../ingest/validation.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(__dirname, '137_certification_decision_outcomes.sql'), 'utf8');
const statements = sql.split('\n').filter(line => !line.trimStart().startsWith('--')).join('\n');
const quoted = list => list.split(',').map(s => s.trim().replace(/'/g, ''));

describe('migration 137 — one set of outcome words', () => {
  it('allows exactly the outcomes ingest accepts', () => {
    const allowed = quoted(statements.match(/CHECK \("decision" IN \(([^)]*)\)\)/)[1]);
    expect(allowed).toEqual(CERTIFICATION_DECISION_OUTCOMES);
    expect(SCHEMAS['governance/certifications'].fields.decision.enum).toBe(CERTIFICATION_DECISION_OUTCOMES);
  });

  it('leaves alone exactly the rows that already hold one of those words', () => {
    const untouched = quoted(statements.match(/AND "decision" NOT IN \(([^)]*)\)/)[1]);
    expect(untouched).toEqual(CERTIFICATION_DECISION_OUTCOMES);
  });

  it('translates every stored word to one of the outcomes, or to nothing', () => {
    const targets = [...statements.matchAll(/WHEN '([a-z]+)'\s+THEN '(\w+)'/g)].map(m => m[2]);
    expect(targets.length).toBeGreaterThan(10);
    for (const target of targets) expect(CERTIFICATION_DECISION_OUTCOMES).toContain(target);
    // Every outcome can be reached, and its own word (in any casing) maps to itself.
    for (const outcome of CERTIFICATION_DECISION_OUTCOMES) {
      expect(statements).toMatch(new RegExp(`WHEN '${outcome.toLowerCase()}'\\s+THEN '${outcome}'`));
    }
    expect(statements).toMatch(/ELSE NULL\s+END/);
  });

  it('translates before it forbids other words', () => {
    expect(statements.indexOf('UPDATE "CertificationDecisions"')).toBeLessThan(statements.indexOf('ADD CONSTRAINT'));
    expect(statements.indexOf('ADD COLUMN IF NOT EXISTS "decisionDetail"')).toBeLessThan(statements.indexOf('UPDATE "CertificationDecisions"'));
  });

  it('gives every column of a decision an ingest field', () => {
    const fields = Object.keys(SCHEMAS['governance/certifications'].fields);
    for (const column of ['decision', 'decisionDetail', 'reviewedByPrincipalId']) expect(fields).toContain(column);
    for (const gone of ['reviewedResourceId', 'reviewedResourceDisplayName']) expect(fields).not.toContain(gone);
  });

  it('renames who decided only where the old name is still there', () => {
    expect(statements).toMatch(/IF EXISTS \(SELECT 1 FROM information_schema\.columns[\s\S]*column_name = 'reviewedBy'\) THEN\s+ALTER TABLE "CertificationDecisions" RENAME COLUMN "reviewedBy" TO "reviewedByPrincipalId"/);
  });
});
