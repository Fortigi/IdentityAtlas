import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '124_context_activity.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 124 — context activity', () => {
  it('keeps one row per context, and lets it go with the context', () => {
    expect(sql).toContain('"contextId"     UUID PRIMARY KEY REFERENCES "Contexts" ("id") ON DELETE CASCADE');
  });

  it('records use and change separately, each with who and when, all optional', () => {
    for (const col of ['lastUsedAt', 'lastChangedAt']) expect(sql).toMatch(new RegExp(`"${col}"\\s+TIMESTAMPTZ,`));
    expect(sql).toMatch(/"lastUsedBy"\s+TEXT,/);
    expect(sql).toMatch(/"lastChangedBy"\s+TEXT\s*\)/);
    expect(sql).not.toContain('NOT NULL');
  });

  it('leaves "Contexts" alone: a use must not write history or move updatedAt', () => {
    expect(sql).not.toMatch(/ALTER TABLE/i);
    expect(sql.match(/CREATE TABLE/g)).toHaveLength(1);
  });
});
