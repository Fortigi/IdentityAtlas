// @ts-check
/**
 * SQL Database crawler — the closed value lists it accepts come from one source
 * (#1888).
 *
 * The crawler's PowerShell half used to keep its own copies of the principal and
 * assignment type lists; it now reads tools/crawlers/shared/vocabularies/ through
 * Get-CrawlerVocabulary.ps1, and test/unit/SqlCrawlerFunctions.Tests.ps1 asserts
 * that (including the loader's cache key, which a resurrected literal cannot
 * fake). What a Pester test cannot show is that the OTHER two halves of the same
 * list — the wizard a person picks a value in, and the API that validates the
 * config they save — are offering and enforcing that same list in a running
 * deployment. A copy that drifted would mean a value you can pick is rejected on
 * save, or a value the import refuses is stored happily.
 *
 * So this drives the real wizard in a browser and saves a real config through the
 * real API, with the expected values read off the vocabulary files on disk.
 *
 * Named *.e2e.mjs and exporting register(test, expect) rather than importing
 * @playwright/test (only installed under app/ui/node_modules);
 * app/ui/e2e/crawler-plugin-tests.spec.js discovers it and calls register().
 */

import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';
const API = `${BASE}/api`;

const VOCABULARIES = join(dirname(fileURLToPath(import.meta.url)), '..', 'shared', 'vocabularies');

/** The stored values of one shared vocabulary, in file order. */
function vocabulary(name) {
  return JSON.parse(readFileSync(join(VOCABULARIES, `${name}.json`), 'utf8')).values.map(v => v.value);
}

const NOT_A_VOCABULARY_VALUE = 'ZzNotAVocabularyValue';

/** A select element by the exact text of the label rendered above it. */
function selectLabelled(page, label) {
  return page.locator(`xpath=//label[normalize-space(text())=${JSON.stringify(label)}]/following::select[1]`);
}

/** The option values of a select, in the order it offers them. */
function optionsOf(select) {
  return select.locator('option').evaluateAll(nodes => nodes.map(n => n.value));
}

/** A config that satisfies the manifest schema, with `slot` merged into its one query. */
function sqlConfig(slot) {
  return {
    server: 'sql-e2e.invalid',
    database: 'identityiq',
    username: 'ia_reader',
    password: 'not-a-real-password',
    queries: [{ name: 'People', target: 'principals', sql: 'SELECT 1 AS id, 1 AS displayName', ...slot }],
  };
}

export function register(test, expect) {
  test.describe('SQL Database crawler — the closed lists it offers', () => {
    test('the wizard offers exactly the vocabulary, MachineAccount included', async ({ page }) => {
      await page.goto(`${BASE}/#admin`);
      await page.waitForLoadState('networkidle');

      // .first() — an empty-data install shows a second "Add Crawler" CTA in the
      // welcome banner alongside the toolbar button; both open the same picker.
      const addBtn = page.locator('button:has-text("Add Crawler")').first();
      if (!await addBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        test.skip();
        return;
      }
      await addBtn.click();
      await page.click('button:has-text("SQL Database")');
      await expect(page.locator('h3:has-text("Add SQL Database Crawler")')).toBeVisible({ timeout: 10000 });

      // Step 1 → 2 → 3. Only the Queries step carries the enum dropdowns, and a
      // wizard that is not in edit mode cannot jump to a step it has not filled.
      await page.fill('input[placeholder="SQL Database"]', `E2E SQL Vocabulary ${Date.now()}`);
      await page.fill('input[placeholder="sql01.corp.local"]', 'sql-e2e.invalid');
      await page.fill('input[placeholder="identityiq"]', 'identityiq');
      await page.click('button:has-text("Next →")');
      await page.fill('input[placeholder="ia_reader"]', 'ia_reader');
      await page.locator('input[type="password"]').first().fill('not-a-real-password');
      await page.click('button:has-text("Next →")');

      await page.click('button:has-text("+ Add query")');

      // A new slot targets identities, which carries the principal-type dropdown.
      const principalTypes = vocabulary('principal-types');
      await expect(selectLabelled(page, 'Default principal type')).toBeVisible();
      expect(await optionsOf(selectLabelled(page, 'Default principal type'))).toEqual(principalTypes);
      // Named, because this is the value a hand-kept copy actually lost.
      expect(principalTypes).toContain('MachineAccount');

      // Switching the slot's target reveals the assignment-type dropdown, which
      // is the second list the crawler now reads rather than keeps.
      await selectLabelled(page, 'Target').selectOption('assignments');
      expect(await optionsOf(selectLabelled(page, 'Assignment type'))).toEqual(vocabulary('assignment-types'));

      // The two deliberate subsets stay narrower — the relationship types this
      // connector writes, not every type the model has. Narrower is the point;
      // what must never happen is a value outside the vocabulary.
      await selectLabelled(page, 'Target').selectOption('relationships');
      const relationshipTypes = await optionsOf(selectLabelled(page, 'Relationship type'));
      expect(relationshipTypes.length).toBeLessThan(vocabulary('relationship-types').length);
      expect(relationshipTypes.filter(v => !vocabulary('relationship-types').includes(v))).toEqual([]);

      await page.click('button:has-text("Cancel")');
    });

    test('the running API stores every vocabulary value and refuses anything else', async ({ request }) => {
      const created = await request.post(`${API}/admin/crawler-configs`, {
        data: {
          crawlerType: 'mssql',
          displayName: `e2e-sql-vocab-${Date.now()}`,
          config: sqlConfig({ principalType: 'User' }),
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const configId = (await created.json()).id;

      try {
        // Every principal type the crawler now reads must also be a value the
        // live API accepts in the slot that stamps it on each row. The last one
        // is the value a hand-kept copy was most likely to be missing.
        for (const principalType of vocabulary('principal-types')) {
          const res = await request.patch(`${API}/admin/crawler-configs/${configId}`, {
            data: { config: sqlConfig({ principalType }) },
          });
          expect(res.status(), `${principalType}: ${await res.text()}`).toBe(200);
        }

        for (const assignmentType of vocabulary('assignment-types')) {
          const res = await request.patch(`${API}/admin/crawler-configs/${configId}`, {
            data: { config: sqlConfig({ target: 'assignments', resourceType: 'Entitlement', assignmentType }) },
          });
          expect(res.status(), `${assignmentType}: ${await res.text()}`).toBe(200);
        }

        // And it is still a CLOSED list on both fields: a list that expanded to
        // nothing, or to "anything goes", would store these.
        for (const slot of [{ principalType: NOT_A_VOCABULARY_VALUE },
          { target: 'assignments', resourceType: 'Entitlement', assignmentType: NOT_A_VOCABULARY_VALUE }]) {
          const refused = await request.patch(`${API}/admin/crawler-configs/${configId}`, { data: { config: sqlConfig(slot) } });
          expect(refused.status(), await refused.text()).toBe(400);
        }
      } finally {
        await request.delete(`${API}/admin/crawler-configs/${configId}`);
      }
    });
  });
}
