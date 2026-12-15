// @ts-check
//
// Tidying up saved matrices from the "Open a matrix" table, end to end:
//   - whether each still works — Works / Empty / Broken, with the reason (#1800)
//   - when it was last opened and by whom; opening it from the table records that (#1799)
//   - deleting one, and several at once (#1798)
//
// The table is the Matrix tab with no matrix on screen. The demo dataset seeds
// an org-default matrix, which the app applies on arrival, so the table would
// never show: this spec takes the default flag off that matrix for its run and
// puts it back afterwards (serial, one worker — nothing else runs meanwhile).
//
// Every matrix it looks at is its own, saved through the API under a per-run
// name. The "broken" one names a context that does not exist; what the table
// must say about it is read back from the API's own check, so the spec asserts
// the UI renders that verdict rather than re-deciding it.

import { test, expect } from '@playwright/test';
import { randomUUID } from 'crypto';
import { BASE, API } from './ingestSeed.js';

test.describe.configure({ mode: 'serial' });

const PREFIX = `E2E saved-matrix list ${Date.now()}`;
const GHOST_CONTEXT = randomUUID();
const STATUS_LABEL = { ok: 'Works', empty: 'Empty', broken: 'Broken', unchecked: 'Not checked' };

let defaultId = null;
let baseFilter = null;
const created = [];

const json = { 'Content-Type': 'application/json' };

async function savedMatrices() {
  const res = await fetch(`${API}/matrix/saved-filters`);
  expect(res.ok, `GET saved-filters → ${res.status}`).toBe(true);
  return res.json();
}

async function saveMatrix(name, filter) {
  const res = await fetch(`${API}/matrix/saved-filters`, { method: 'POST', headers: json, body: JSON.stringify({ name, filter }) });
  expect(res.status, `saving "${name}"`).toBe(201);
  const row = await res.json();
  created.push(row.id);
  return row;
}

// The saved matrix as the list endpoint serves it, once its check has run
// (a save starts one in the background).
async function checkedRow(id) {
  let row = null;
  await expect.poll(async () => {
    row = (await savedMatrices()).find(r => r.id === id);
    return row?.health?.status;
  }, { timeout: 60000, message: 'the saved matrix was never checked' }).not.toBe('unchecked');
  return row;
}

// A filter that also requires membership of a context that does not exist.
function withGhostContext(filter) {
  const subject = filter.subject || { include: [], exclude: [] };
  return { ...filter, subject: { ...subject, include: [...(subject.include || []), { kind: 'context', contextId: GHOST_CONTEXT }] } };
}

// The Open a matrix table, loaded fresh (a matrix opened earlier lives in the URL).
async function openList(page) {
  await page.goto(`${BASE}/#matrix`);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Open a matrix' })).toBeVisible({ timeout: 60000 });
  await page.getByRole('searchbox', { name: 'Search saved matrices' }).fill(PREFIX);
  return page.getByRole('table', { name: 'Saved matrices' });
}

// The inner locator of `has` is resolved inside each row, so it must not start
// from the table again (a row holds no table): start it from the page.
const rowOf = (table, name) => table.getByRole('row').filter({ has: table.page().getByRole('button', { name, exact: true }) });

test.beforeAll(async () => {
  const rows = await savedMatrices();
  const def = rows.find(r => r.isDefault);
  baseFilter = (def || rows[0])?.filter
    || { rowType: 'principal', subject: { include: [], exclude: [] }, resource: { include: [], exclude: [] } };
  if (def) {
    const res = await fetch(`${API}/matrix/saved-filters/${def.id}`, { method: 'PUT', headers: json, body: JSON.stringify({ isDefault: false }) });
    expect(res.ok, 'could not take the default flag off the org default').toBe(true);
    defaultId = def.id;
  }
});

test.afterAll(async () => {
  for (const id of created) await fetch(`${API}/matrix/saved-filters/${id}`, { method: 'DELETE' }).catch(() => {});
  if (defaultId) {
    await fetch(`${API}/matrix/saved-filters/${defaultId}`, { method: 'PUT', headers: json, body: JSON.stringify({ isDefault: true }) });
  }
});

test.describe('Open a matrix: status, last opened, delete', () => {
  test.setTimeout(150000);

  test('each row says whether the matrix still works, and a broken one says why', async ({ page }) => {
    const works = await saveMatrix(`${PREFIX} works`, baseFilter);
    const broken = await saveMatrix(`${PREFIX} broken`, withGhostContext(baseFilter));
    const worksRow = await checkedRow(works.id);
    const brokenRow = await checkedRow(broken.id);

    // The API's verdict first: the ghost context is what breaks it.
    expect(brokenRow.health.status).toBe('broken');
    expect(brokenRow.health.problems.join(' ')).toContain(GHOST_CONTEXT);
    expect(worksRow.health.status).not.toBe('broken');

    const table = await openList(page);
    await expect(table.getByRole('row')).toHaveCount(3); // header + two
    const brokenCells = rowOf(table, brokenRow.name).getByRole('cell');
    await expect(brokenCells.nth(2)).toContainText('Broken');
    // The reason is spelled out under the badge, sentence-cased.
    const reason = brokenRow.health.problems.map(p => `${p.charAt(0).toUpperCase()}${p.slice(1)}`).join('. ');
    await expect(brokenCells.nth(2)).toContainText(reason);
    await expect(rowOf(table, worksRow.name).getByRole('cell').nth(2)).toHaveText(new RegExp(`^${STATUS_LABEL[worksRow.health.status]}`));

    // "Only with problems" keeps the broken (and an empty) one, and drops a working one.
    await page.getByRole('checkbox', { name: 'Only with problems' }).check();
    await expect(rowOf(table, brokenRow.name)).toHaveCount(1);
    await expect(rowOf(table, worksRow.name)).toHaveCount(worksRow.health.status === 'ok' ? 0 : 1);
  });

  test('opening a matrix from the table records the open, and the table then shows it', async ({ page }) => {
    const works = (await savedMatrices()).find(r => r.name === `${PREFIX} works`);
    expect(works, 'the first test saved this matrix').toBeTruthy();
    expect(works.lastOpenedAt ?? null).toBeNull();

    let table = await openList(page);
    const lastOpened = () => rowOf(table, works.name).getByRole('cell').nth(6);
    await expect(lastOpened()).toHaveText('No open recorded');

    await rowOf(table, works.name).getByRole('button', { name: works.name, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Open a matrix' })).toBeHidden({ timeout: 60000 });

    let after = null;
    await expect.poll(async () => {
      after = (await savedMatrices()).find(r => r.id === works.id);
      return after?.openCount ?? 0;
    }, { timeout: 30000, message: 'opening the matrix did not record an open' }).toBe(1);
    expect(after.lastOpenedAt).toBeTruthy();

    table = await openList(page);
    await expect(lastOpened()).not.toHaveText('No open recorded');
    if (after.lastOpenedBy) await expect(lastOpened()).toContainText(`by ${after.lastOpenedBy}`);
    await expect(lastOpened()).toHaveAttribute('title', 'Opened 1 time by 1 person');
  });

  test('deleting one matrix asks first, then removes it from the table and the API', async ({ page }) => {
    const target = (await savedMatrices()).find(r => r.name === `${PREFIX} broken`);
    expect(target, 'the first test saved this matrix').toBeTruthy();

    const table = await openList(page);
    await rowOf(table, target.name).getByRole('button', { name: `Delete ${target.name}` }).click();
    await expect(page.getByRole('heading', { name: 'Delete this saved matrix?' })).toBeVisible();
    await expect(page.getByText(`"${target.name}" is visible to everyone in the org`)).toBeVisible();

    // Cancel first: nothing goes.
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(rowOf(table, target.name)).toHaveCount(1);
    expect((await savedMatrices()).some(r => r.id === target.id)).toBe(true);

    await rowOf(table, target.name).getByRole('button', { name: `Delete ${target.name}` }).click();
    await page.getByRole('button', { name: 'Delete matrix', exact: true }).click();
    await expect(page.getByText(`Deleted "${target.name}"`)).toBeVisible();
    await expect(rowOf(table, target.name)).toHaveCount(0);
    expect((await savedMatrices()).some(r => r.id === target.id)).toBe(false);
    // The other one is untouched.
    await expect(rowOf(table, `${PREFIX} works`)).toHaveCount(1);
  });

  test('several matrices are deleted at once from the selection', async ({ page }) => {
    const a = await saveMatrix(`${PREFIX} bulk A`, baseFilter);
    const b = await saveMatrix(`${PREFIX} bulk B`, baseFilter);

    const table = await openList(page);
    await page.getByRole('searchbox', { name: 'Search saved matrices' }).fill(`${PREFIX} bulk`);
    await expect(table.getByRole('row')).toHaveCount(3);
    await page.getByRole('checkbox', { name: 'Select all listed matrices' }).check();
    await page.getByRole('button', { name: 'Delete selected (2)' }).click();
    await expect(page.getByRole('heading', { name: 'Delete 2 saved matrices?' })).toBeVisible();
    await page.getByRole('button', { name: 'Delete 2 matrices', exact: true }).click();

    await expect(page.getByText('Deleted 2 matrices')).toBeVisible();
    await expect(page.getByText('No saved matrix matches.')).toBeVisible();
    const left = await savedMatrices();
    expect(left.some(r => r.id === a.id || r.id === b.id)).toBe(false);
    // Only the selection went: the matrix outside the search is still there.
    expect(left.some(r => r.name === `${PREFIX} works`)).toBe(true);
  });
});
