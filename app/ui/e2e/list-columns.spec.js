// @ts-check
//
// Choosing the columns of the Users, Identities and Resources lists (#1791),
// including fields of a linked account or person — the manager's name, the
// direct reports (#1796, #1816) — end to end.
//
// What only a running stack can prove: the column the picker adds is fetched
// through the list endpoint's ?columns= (app/api/src/lib/listColumns.js), comes
// back under row.columns[<key>] and lands in the right cell; the choice is kept
// in localStorage across a reload; "Reset to default" takes it away again.
//
// The rows are seeded (orgFixtureSeed.js), so each expected cell value is fixed:
// a report's manager, a person's two direct reports, a group's system.

import { test, expect } from '@playwright/test';
import { BASE } from './ingestSeed.js';
import { withOrgFixture } from './orgFixtureSeed.js';

test.describe.configure({ mode: 'serial' });

const seeded = withOrgFixture(test, '1791e2e0', 'E2E-ListColumns');

// Search the open list for one row and return it.
async function findRow(page, searchLabel, name) {
  await page.getByRole('textbox', { name: searchLabel }).fill(name);
  const row = page.locator('tbody tr').filter({ hasText: name });
  await expect(row).toHaveCount(1, { timeout: 30000 });
  return row;
}

// Tick one column in the Columns dialog. With a long catalog there is a find
// box that searches linked fields too ("Manager › Name"); without one, a
// linked field sits one click deeper, under its group.
async function pickColumn(page, { label, group, item }) {
  await page.getByRole('button', { name: 'Columns', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find a column' });
  if (await find.isVisible()) {
    await find.fill(label);
    await page.getByRole('checkbox', { name: label, exact: true }).check();
  } else if (group) {
    await page.getByRole('button', { name: new RegExp(`^${group}`) }).click();
    await page.getByRole('checkbox', { name: item, exact: true }).check();
  } else {
    await page.getByRole('checkbox', { name: label, exact: true }).check();
  }
  await page.getByRole('button', { name: 'Done', exact: true }).click();
}

// The cell of `row` under the header named `header` — by position, so a value
// that also appears elsewhere in the row cannot satisfy it.
async function cellUnder(page, row, header) {
  const headers = page.locator('thead th');
  await expect(headers.filter({ hasText: header })).toHaveCount(1, { timeout: 30000 });
  const texts = await headers.allInnerTexts();
  const index = texts.findIndex(t => t.replace(/[▲▼▴]/g, '').trim() === header);
  expect(index, `no column headed "${header}" (headers: ${texts.join(' | ')})`).toBeGreaterThan(-1);
  return row.locator('td').nth(index);
}

test.describe('Choose the columns of a list (#1791, #1796, #1816)', () => {
  test.setTimeout(120000);

  test("Users: the Manager › Name column shows a report's manager, survives a reload and resets", async ({ page }) => {
    const { manager, reports } = seeded.fixture;
    const search = /Search by name or UPN/i;
    await page.goto(`${BASE}/#principals`);
    let row = await findRow(page, search, reports[0].displayName);
    // Not there before anybody picks it.
    await expect(page.locator('thead th').filter({ hasText: 'Manager › Name' })).toHaveCount(0);

    await pickColumn(page, { label: 'Manager › Name', group: 'Manager', item: 'Name' });
    await expect(await cellUnder(page, row, 'Manager › Name')).toHaveText(manager.displayName, { timeout: 30000 });
    // The boss is the manager's manager, not the report's: the value is the linked row's own.
    await expect(row).not.toContainText(seeded.fixture.boss.displayName);

    // A preference, not page state: kept in localStorage, so a reload keeps it.
    const stored = await page.evaluate(() => localStorage.getItem('iatlas.list.user.columns'));
    expect(JSON.parse(stored || '[]')).toContain('rel.manager.displayName');
    await page.reload();
    row = await findRow(page, search, reports[0].displayName);
    await expect(await cellUnder(page, row, 'Manager › Name')).toHaveText(manager.displayName, { timeout: 30000 });

    // Reset to default takes it away again.
    await page.getByRole('button', { name: 'Columns', exact: true }).click();
    await page.getByRole('button', { name: 'Reset to default' }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.locator('thead th').filter({ hasText: 'Manager › Name' })).toHaveCount(0);
    // No choice is kept any more: the stored preference is JSON null ("the
    // page's defaults"), not a column list — so a reload stays on the defaults.
    const afterReset = await page.evaluate(() => localStorage.getItem('iatlas.list.user.columns'));
    expect(JSON.parse(afterReset ?? 'null')).toBeNull();
    await page.reload();
    await findRow(page, search, reports[0].displayName);
    await expect(page.locator('thead th').filter({ hasText: 'Manager › Name' })).toHaveCount(0);
  });

  test("Identities: a person's direct reports show as a count and by name", async ({ page }) => {
    const { person, reportPersons } = seeded.fixture;
    const search = /Search by name, email, job title, employee ID/i;
    await page.goto(`${BASE}/#identities`);
    const row = await findRow(page, search, person.displayName);

    await pickColumn(page, { label: 'Direct reports (count)', group: 'Direct reports', item: 'Count' });
    await expect(await cellUnder(page, row, 'Direct reports (count)')).toHaveText(String(reportPersons.length), { timeout: 30000 });

    await pickColumn(page, { label: 'Direct reports › Name', group: 'Direct reports', item: 'Name' });
    // Every linked value, sorted, joined the way the API joins them.
    const names = reportPersons.map(p => p.displayName).sort().join('; ');
    await expect(await cellUnder(page, row, 'Direct reports › Name')).toHaveText(names, { timeout: 30000 });
  });

  test("Resources: the System column shows the resource's source system", async ({ page }) => {
    const { group, system } = seeded.fixture;
    await page.goto(`${BASE}/#resources`);
    const row = await findRow(page, /Search by resource name or description/i, group.displayName);

    await pickColumn(page, { label: 'System' });
    await expect(await cellUnder(page, row, 'System')).toHaveText(system.displayName, { timeout: 30000 });
  });
});
