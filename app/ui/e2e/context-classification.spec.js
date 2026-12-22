// @ts-check
/**
 * One classification registry reaches the running app (#1889).
 *
 * Everything Identity Atlas knows about a context type — the template it falls
 * under, the wording to show, the icon its template gets, and with it the page
 * it opens — is one entry in
 * tools/crawlers/shared/classifications/context-types.json. The API derives
 * lib/contextCategories.js and contexts/unitKinds.js from it; the UI derives its
 * badge, heading and glyph maps from the same file.
 *
 * The derivations are unit-tested. What only the live stack can show is that the
 * deployed image reads the registry at all (it is JSON inside an image that
 * strips *.ps1 out of the crawler tree), that the ingest really stamps the
 * template the registry names, and that the screens really draw the registry's
 * own wording and glyph. The registry is read off disk here and the running app
 * is asserted against it, never against a second copy of the lists.
 *
 * The open vocabulary is the other half: a contextType the registry does not
 * carry must still be stored and still readable, under the neutral "Other".
 */

import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { BASE, API, openIngestSession, closeIngestSession } from './ingestSeed.js';

const REGISTRY_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..', '..', '..', 'tools', 'crawlers', 'shared', 'classifications', 'context-types.json',
);
const registry = JSON.parse(readFileSync(REGISTRY_PATH, 'utf8'));

/** type → category, for the types the registry places (label-only entries excluded). */
const PLACED = Object.fromEntries(
  Object.entries(registry.types).filter(([, e]) => e.category !== undefined).map(([t, e]) => [t, e.category]),
);
const WORK_UNITS = Object.keys(registry.types).filter(t => registry.types[t].workUnit === true);

const STAMP = Date.now();
// A type no registry entry carries: the open-vocabulary case. Its wording comes
// out of the Title-Case fall-back as "Gadget Kind".
const UNKNOWN_TYPE = 'GadgetKind';
const UNKNOWN_CONTEXT = {
  id: '1889e2e0-0000-4000-8000-000000000001',
  displayName: 'E2E 1889 Gadget',
  variant: 'synced',
  targetType: 'Principal',
  contextType: UNKNOWN_TYPE,
};

const getJson = async (request, path) => {
  const res = await request.get(`${API}${path}`);
  expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
  return res.json();
};

test.describe('The context classification registry, live', () => {
  test('the registry file the image ships declares what the API serves', async ({ request }) => {
    expect(Object.keys(PLACED).length, 'the registry places at least the shipped context types').toBeGreaterThan(20);

    // Every category the registry declares is one the database accepts, read
    // back from the running API rather than from the JSON beside it.
    const categories = [...new Set(Object.values(PLACED))];
    const contexts = (await getJson(request, '/contexts?limit=500')).data ?? [];
    expect(contexts.length, 'the demo dataset should have produced contexts').toBeGreaterThan(0);

    // The derivation itself: a stored context whose type the registry places
    // carries exactly the template the registry names for it. This is what the
    // ingest stamped (ingest/normalization.js) or the backfill wrote.
    const placed = contexts.filter(c => PLACED[c.contextType] && c.contextCategory);
    expect(placed.length, 'the demo dataset should hold contexts of registry-known types').toBeGreaterThan(0);
    for (const c of placed) {
      expect(c.contextCategory, `${c.displayName} (${c.contextType})`).toBe(PLACED[c.contextType]);
      expect(categories).toContain(c.contextCategory);
    }
  });

  test('a work unit still reads as work and a formal unit as structure', async ({ request }) => {
    const contexts = (await getJson(request, '/contexts?limit=500')).data ?? [];
    const unit = contexts.find(c => c.contextCategory === 'OrganizationalUnit' && !WORK_UNITS.includes(c.contextType));
    expect(unit, 'the demo dataset should hold a formal organisational unit').toBeTruthy();
    const detail = await getJson(request, `/contexts/${unit.id}`);
    expect(detail.unitFamily, `${unit.displayName} (${unit.contextType})`).toBe('formal');

    const work = contexts.find(c => WORK_UNITS.includes(c.contextType));
    if (work) {
      const workDetail = await getJson(request, `/contexts/${work.id}`);
      expect(workDetail.unitFamily, `${work.displayName} (${work.contextType})`).toBe('work');
    }
  });

  test('the Contexts tab groups, labels and draws the templates the registry declares', async ({ page, request }) => {
    const contexts = (await getJson(request, '/contexts?limit=500')).data ?? [];
    const present = new Set(contexts.map(c => c.contextCategory).filter(Boolean));

    await page.goto(`${BASE}/#contexts`);
    await expect(page.getByRole('heading', { name: 'Contexts' })).toBeVisible({ timeout: 30000 });

    // Each template present in the data is offered under the heading the
    // registry words, in the registry's own order.
    const grouped = [...registry.categories].sort((a, b) => a.order - b.order).filter(c => present.has(c.key));
    expect(grouped.length, 'the demo dataset should fill at least one template').toBeGreaterThan(0);
    for (const category of grouped) {
      await expect(page.getByRole('tab', { name: new RegExp(`^${category.groupLabel}\\b`) }).first())
        .toBeVisible();
    }

    // In the registry's order, left to right — the `order` field, which is what
    // the tree groups by (the picker uses declaration order instead).
    const labels = await page.getByRole('tab').allTextContents();
    const positions = grouped.map(c => labels.findIndex(l => l.startsWith(c.groupLabel)));
    expect(positions, 'every template group should be on the tab bar').not.toContain(-1);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);

    // And the neutral group is still there for a type no entry places.
    await expect(page.getByRole('tab', { name: /^Other\b/ }).first()).toBeVisible();
  });

  test('the upload question offers exactly the registry\'s unit kinds, in its order', async ({ page }) => {
    await page.goto(`${BASE}/#contexts`);
    await page.getByRole('button', { name: '+ New', exact: true }).click();
    await page.getByRole('button', { name: /^Upload a list/ }).click();
    await page.getByRole('button', { name: 'Next ▸', exact: true }).click();
    await page.getByLabel('List file').setInputFiles({
      name: `e2e-classification-${STAMP}.csv`,
      mimeType: 'text/csv',
      buffer: Buffer.from([
        'Name,Code',
        `E2E Classification A ${STAMP},E2E-CA-${STAMP}`,
        `E2E Classification B ${STAMP},E2E-CB-${STAMP}`,
      ].join('\n')),
    });
    await page.getByRole('button', { name: 'Read the file ▸', exact: true }).click();
    await expect(page.getByText(`2 rows in e2e-classification-${STAMP}.csv`)).toBeVisible({ timeout: 60000 });
    await page.getByRole('combobox', { name: 'The list holds' }).selectOption('OrganizationalUnit');

    const kinds = page.getByRole('combobox', { name: 'The units are' });
    await expect(kinds).toBeVisible();
    const expected = registry.uploadUnitKinds.map(t => registry.types[t].uploadLabel);
    expect(await kinds.locator('option').allTextContents()).toEqual(expected);
    expect(await kinds.locator('option').evaluateAll(os => os.map(o => o.getAttribute('value'))))
      .toEqual(registry.uploadUnitKinds);
  });

  test('a type the registry does not carry is still stored, and reads as Other', async ({ page, request }) => {
    expect(PLACED[UNKNOWN_TYPE], `${UNKNOWN_TYPE} must stay a type no registry entry places`).toBeUndefined();

    const session = await openIngestSession({
      displayName: `e2e-classification-${STAMP}`,
      description: 'Context classification e2e (#1889)',
      system: { systemType: 'CSV', tenantId: `e2e-classification-${STAMP}`, displayName: `E2E Classification ${STAMP}` },
    });
    test.skip(!session.ok, `ingest unavailable: ${session.reason}`);

    try {
      // Delta, never full: contexts are not scoped to one system, so a full sync
      // here would reconcile the whole table.
      await session.mustIngest('contexts', {
        records: [{ ...UNKNOWN_CONTEXT, scopeSystemId: session.systemId }],
      });

      const stored = await getJson(request, `/contexts/${UNKNOWN_CONTEXT.id}`);
      // Stored untouched, and deliberately left without a template: the ingest
      // derives one only for a type the registry places.
      expect(stored.contextType).toBe(UNKNOWN_TYPE);
      expect(stored.contextCategory ?? null).toBeNull();
      expect(stored.unitFamily ?? null).toBeNull();

      // On screen it keeps the neutral treatment: its code reads as Title Case
      // words rather than as the raw value, and it is offered under "Other".
      await page.goto(`${BASE}/#context:${UNKNOWN_CONTEXT.id}`);
      await expect(page.getByRole('heading', { name: UNKNOWN_CONTEXT.displayName })).toBeVisible({ timeout: 30000 });
      await expect(page.getByText(/Gadget Kind/).first()).toBeVisible();

      await page.goto(`${BASE}/#contexts`);
      await page.getByRole('tab', { name: /^Other\b/ }).first().click();
      await expect(page.getByText(UNKNOWN_CONTEXT.displayName).first()).toBeVisible({ timeout: 30000 });
    } finally {
      await session.ingest('contexts', { deletedIds: [UNKNOWN_CONTEXT.id] }).catch(() => {});
      await closeIngestSession(session, { systemNote: 'Disabled leftover of the #1889 context-classification E2E.' });
    }
  });
});
