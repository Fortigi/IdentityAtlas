import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '131_employment_periods.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 131 — employment periods', () => {
  it('creates the table once, and can run twice', () => {
    expect(sql.match(/CREATE TABLE IF NOT EXISTS "EmploymentPeriods"/g)).toHaveLength(1);
    expect(sql).not.toMatch(/CREATE TABLE (?!IF NOT EXISTS)/);
    expect(sql).not.toMatch(/CREATE INDEX (?!IF NOT EXISTS)/);
  });

  it('a period belongs to a person and goes with them', () => {
    expect(sql).toMatch(/"identityId"\s+UUID NOT NULL REFERENCES "Identities"\("id"\) ON DELETE CASCADE/);
  });

  it('links department and manager without a foreign key, so an unknown one cannot fail a batch', () => {
    expect(sql).toMatch(/"contextId"\s+UUID,/);
    expect(sql).toMatch(/"managerIdentityId"\s+UUID,/);
    expect(sql.match(/REFERENCES/g)).toHaveLength(2);
  });

  it('needs a start date, allows an open end, and refuses an end on or before the start', () => {
    expect(sql).toMatch(/"validFrom"\s+DATE NOT NULL/);
    expect(sql).toMatch(/"validTo"\s+DATE,/);
    expect(sql).toMatch(/CHECK \("validTo" IS NULL OR "validTo" > "validFrom"\)/);
  });

  it('has a systemId, so a full sync is bounded to its sender', () => {
    expect(sql).toMatch(/"systemId"\s+INTEGER REFERENCES "Systems"\("id"\) ON DELETE CASCADE/);
    expect(sql).toMatch(/ON "EmploymentPeriods" \("systemId"\)/);
  });

  it('indexes the three ways the periods are read: per person, per department, per manager', () => {
    expect(sql).toMatch(/ON "EmploymentPeriods" \("identityId", "validFrom"\)/);
    expect(sql).toMatch(/ON "EmploymentPeriods" \("contextId", "validFrom"\)\s+WHERE "contextId" IS NOT NULL/);
    expect(sql).toMatch(/ON "EmploymentPeriods" \("managerIdentityId", "validFrom"\)\s+WHERE "managerIdentityId" IS NOT NULL/);
  });

  it('changes no existing table', () => {
    expect(sql).not.toMatch(/ALTER TABLE|UPDATE "|DELETE FROM|DROP /i);
  });
});
