import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { ASSIGNMENT_TYPES, ASSIGNMENT_EVENT_TYPES } from '../../ingest/validation.js';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '133_assignment_events.sql'), 'utf8').replace(/^\s*--.*$/gm, '');
const quoted = list => list.map(v => `'${v}'`).join(', ');

describe('migration 133 — assignment events', () => {
  it('creates the table once, and can run twice', () => {
    expect(sql.match(/CREATE TABLE IF NOT EXISTS "AssignmentEvents"/g)).toHaveLength(1);
    expect(sql).not.toMatch(/CREATE TABLE (?!IF NOT EXISTS)/);
    expect(sql).not.toMatch(/CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/);
  });

  it('accepts exactly the event types and assignment types the ingest accepts', () => {
    expect(sql).toContain(`CHECK ("eventType" IN (${quoted(ASSIGNMENT_EVENT_TYPES)}))`);
    expect(sql).toContain(`CHECK ("assignmentType" IN (${quoted(ASSIGNMENT_TYPES)}))`);
  });

  it('needs a resource, an account, a kind of event and a moment', () => {
    expect(sql).toMatch(/"resourceId"\s+UUID NOT NULL,/);
    expect(sql).toMatch(/"principalId"\s+UUID NOT NULL,/);
    expect(sql).toMatch(/"eventType"\s+TEXT NOT NULL,/);
    expect(sql).toMatch(/"occurredAt"\s+TIMESTAMPTZ NOT NULL,/);
  });

  it('references only its system, so a deleted group or a departed account cannot fail a batch', () => {
    expect(sql.match(/REFERENCES/g)).toHaveLength(1);
    expect(sql).toMatch(/"systemId"\s+INTEGER REFERENCES "Systems"\("id"\) ON DELETE CASCADE/);
  });

  it('keeps one row per source event of a system', () => {
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS "ux_AssignmentEvents_system_externalId"\s+ON "AssignmentEvents" \("systemId", "externalId"\)\s+WHERE "externalId" IS NOT NULL/);
  });

  it('indexes the two ways events are read: per account and per resource, in time order', () => {
    expect(sql).toMatch(/ON "AssignmentEvents" \("principalId", "occurredAt"\)/);
    expect(sql).toMatch(/ON "AssignmentEvents" \("resourceId", "occurredAt"\)/);
  });

  it('changes no existing table', () => {
    expect(sql).not.toMatch(/ALTER TABLE|UPDATE "|DELETE FROM|DROP /i);
  });
});
