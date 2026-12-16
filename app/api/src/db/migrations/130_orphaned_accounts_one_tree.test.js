import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, '130_orphaned_accounts_one_tree.sql'), 'utf8').replace(/^\s*--.*$/gm, '');

describe('migration 130 — one Orphaned Accounts tree, quiet refresh history', () => {
  it('records a Contexts update in history only when more than the bookkeeping stamps changed', () => {
    const strip = "- 'updatedAt' - 'lastCalculatedAt' - 'sourceRunId'";
    expect(sql).toContain(`WHEN ((to_jsonb(OLD) ${strip})`);
    expect(sql).toContain(`(to_jsonb(NEW) ${strip}))`);
    expect(sql).toMatch(/AFTER UPDATE ON "Contexts"\s+FOR EACH ROW/);
    expect(sql).toMatch(/EXECUTE FUNCTION fg_record_history\(\);/);
  });

  it('keeps the newest tree per scope of the orphaned-accounts plugin only', () => {
    expect(sql).toMatch(/SELECT DISTINCT ON \(c\."scopeSystemId"\)/);
    expect(sql).toMatch(/WHERE a\.name = 'orphaned-accounts'/);
    expect(sql).toMatch(/ORDER BY c\."scopeSystemId", c\."createdAt" DESC, c\.id/);
    expect(sql).toMatch(/WHERE COALESCE\(c\."sourceInstanceKey", ''\) <> k\.ikey/);
  });

  it('lifts a unit that is not a copy out from under one before deleting the copies', () => {
    const lift = sql.indexOf('UPDATE "Contexts" SET "parentContextId" = NULL');
    const del = sql.indexOf('DELETE FROM "Contexts"');
    expect(lift).toBeGreaterThan(-1);
    expect(lift).toBeLessThan(del);
    expect(sql).toMatch(/AND id NOT IN \(SELECT id FROM "_m130_doomed"\)/);
  });

  it('removes the copies\' history, adjustments and refresh runs, and nothing else', () => {
    expect(sql).toMatch(/DELETE FROM "_history"\s+WHERE "tableName" IN \('Contexts', 'ContextMembers'\)\s+AND "rowId" IN \(SELECT id::text FROM "_m130_doomed"\)/);
    expect(sql).toMatch(/'gen~' \|\| "algorithmId" \|\| '~' \|\| ikey FROM "_m130_doomed"/);
    expect(sql).toMatch(/r\.parameters ->> 'instanceKey' = d\.ikey/);
    expect(sql).not.toMatch(/TRUNCATE|DROP TABLE "(?!_m130)/);
  });

  it('leaves the history triggers on (a deferred trigger forbids toggling them here)', () => {
    expect(sql).not.toMatch(/DISABLE TRIGGER/);
  });
});
