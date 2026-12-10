// @ts-check
//
// Uploading a list as a context tree, and deleting it again, end to end:
//   - the New context tree wizard's "Upload a list" path: file → mapping → preview → import
//   - each member keeps the role the list gives it (#1829), set in the mapping step
//   - an uploaded list is deleted from its tree's ⋯ menu, after a confirmation
//     that counts what goes (#1801)
//
// The wizard's unit tests mount it against a faked API; only a live stack shows
// the file really parsed, the members really matched and the list really gone.
//
// The members are the accounts of a seeded fixture (orgFixtureSeed.js), named in
// the file by e-mail — an exact key, so the expected match counts are fixed —
// plus one address nobody has, which must come out as "not found".

import { test, expect } from '@playwright/test';
import { BASE, API } from './ingestSeed.js';
import { seedOrgFixture, clearOrgFixture } from './orgFixtureSeed.js';

test.describe.configure({ mode: 'serial' });

const STAMP = Date.now();
const LIST_NAME = `E2E upload ${STAMP}`;
const ROLE = 'Reviewer';
const UNITS = [`E2E Upload Alpha ${STAMP}`, `E2E Upload Beta ${STAMP}`];
const NOBODY = `nobody.${STAMP}@e2e.invalid`;

let seeded = /** @type {any} */ (null);
let listId = null;

test.beforeAll(async () => {
  test.setTimeout(180000);
  seeded = await seedOrgFixture('1829e2e0', 'E2E-Upload');
});

test.afterAll(async () => {
  // A failed run can leave the list behind; deleting it takes its trees and system.
  const lists = await uploadedLists().catch(() => []);
  for (const l of lists.filter(x => x.displayName.startsWith(LIST_NAME))) {
    await fetch(`${API}/contexts/uploads/${l.id}`, { method: 'DELETE' }).catch(() => {});
  }
  if (seeded) await clearOrgFixture(seeded.session, seeded.fixture);
});

test.beforeEach(() => {
  test.skip(!!seeded?.unavailable, String(seeded?.unavailable));
});

async function uploadedLists() {
  const res = await fetch(`${API}/contexts/uploads`);
  return res.ok ? (await res.json()).data : [];
}

async function contextNamed(name) {
  const body = await (await fetch(`${API}/contexts?search=${encodeURIComponent(name)}`)).json();
  return (body.data || []).find(c => c.displayName === name) || null;
}

function csv() {
  const [r1, r2, r3] = seeded.fixture.reports;
  return [
    'Name,Code,Members',
    `${UNITS[0]},E2E-A-${STAMP},${r1.email}; ${r2.email}`,
    `${UNITS[1]},E2E-B-${STAMP},${r3.email}; ${NOBODY}`,
  ].join('\n');
}

// "1 tree", "3 units": what the delete confirmation counts (deleteList.helpers.js).
const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

test.describe('Upload a list as a context tree, then delete it', () => {
  test.setTimeout(150000);

  test('the wizard reads the file, matches the members, and imports the units with their role', async ({ page }) => {
    await page.goto(`${BASE}/#contexts`);
    await page.getByRole('button', { name: '+ New', exact: true }).click();
    await page.getByRole('button', { name: /^Upload a list/ }).click();
    await page.getByRole('button', { name: 'Next ▸', exact: true }).click();

    await page.getByLabel('List file').setInputFiles({ name: `e2e-upload-${STAMP}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv()) });
    await page.getByRole('button', { name: 'Read the file ▸', exact: true }).click();

    // Mapping: the guess, made explicit where the assertions depend on it.
    await expect(page.getByText(`2 rows in e2e-upload-${STAMP}.csv`)).toBeVisible({ timeout: 30000 });
    await page.getByRole('combobox', { name: 'The list holds' }).selectOption('OrganizationalUnit');
    await page.getByRole('textbox', { name: 'List name' }).fill(LIST_NAME);
    await page.getByRole('combobox', { name: 'Name', exact: true }).selectOption('Name');
    await page.getByRole('combobox', { name: 'Key', exact: true }).selectOption('Code');
    for (const field of ['Owner', 'Responsible', 'Parent']) {
      await page.getByRole('combobox', { name: field, exact: true }).selectOption('');
    }
    await page.getByRole('combobox', { name: 'What Members holds' }).selectOption('Principal');
    await page.getByRole('textbox', { name: 'Role of Members' }).fill(ROLE);

    const previewed = page.waitForResponse(r => r.url().includes('/api/contexts/uploads/preview') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Preview ▸', exact: true }).click();
    const preview = await (await previewed).json();

    // Three addresses are the fixture's accounts; the fourth is nobody's.
    expect(preview.members).toMatchObject({ matched: 3, unmatched: 1, ambiguous: 0 });
    await expect(page.getByTestId('upload-members')).toHaveText('Members: 3 matched · 1 not found');
    await expect(page.getByTestId('upload-counts')).toHaveText(`${preview.contexts.created} new · 0 changed · 0 unchanged`);
    expect(preview.contexts.created).toBeGreaterThanOrEqual(UNITS.length);
    await page.getByText('Members that matched nothing (1)').click();
    await expect(page.getByText(NOBODY)).toBeVisible();

    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeHidden({ timeout: 60000 });

    // The list exists, its units exist, and each member carries the role the list gave it.
    await expect.poll(async () => (await uploadedLists()).find(l => l.displayName.startsWith(LIST_NAME))?.id ?? null, { timeout: 30000 }).not.toBeNull();
    listId = (await uploadedLists()).find(l => l.displayName.startsWith(LIST_NAME)).id;
    const alpha = await contextNamed(UNITS[0]);
    const beta = await contextNamed(UNITS[1]);
    expect(alpha?.directMemberCount).toBe(2);
    expect(beta?.directMemberCount).toBe(1);
    const roles = await (await fetch(`${API}/contexts/${alpha.id}/role-names`)).json();
    expect(roles.data).toEqual([{ name: ROLE, members: 2 }]);
  });

  test("the list is deleted from its tree's menu, after a confirmation that counts what goes", async ({ page }) => {
    expect(listId, 'the import test created the list').toBeTruthy();
    const contents = await (await fetch(`${API}/contexts/uploads/${listId}/contents`)).json();
    const alpha = await contextNamed(UNITS[0]);
    const list = (await uploadedLists()).find(l => l.id === listId);
    const root = (await (await fetch(`${API}/contexts/${list.rootContextId}`)).json()).attributes;

    await page.goto(`${BASE}/#contexts`);
    await page.getByRole('tab', { name: 'Organisation', exact: true }).click();
    // Narrow the pane to this list's own system, so its root is the one shown.
    await page.getByRole('combobox', { name: 'Filter by system' }).selectOption(String(listId));
    await page.getByRole('button', { name: `Actions for ${root.displayName}`, exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete this list…' }).click();

    await expect(page.getByRole('heading', { name: 'Delete this list', exact: true })).toBeVisible();
    const c = contents.contents;
    await expect(page.getByText(
      `Delete "${contents.displayName}"? This deletes ${plural(c.trees ?? 0, 'tree', 'trees')} with ${plural(c.units ?? 0, 'unit', 'units')} and ${plural(c.memberships ?? 0, 'membership', 'memberships')}.`,
    )).toBeVisible();
    // The three matched accounts are the memberships at stake.
    expect(c.memberships).toBe(3);

    await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
    await expect(page.getByText(`Deleted "${contents.displayName}"`)).toBeVisible({ timeout: 30000 });

    expect((await uploadedLists()).some(l => l.id === listId)).toBe(false);
    expect((await fetch(`${API}/contexts/${alpha.id}`)).status).toBe(404);
    // The accounts themselves are not deleted.
    const report = await fetch(`${API}/user/${seeded.fixture.reports[0].id}`);
    expect(report.ok).toBe(true);
  });
});
