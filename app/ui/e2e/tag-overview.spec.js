// @ts-check
//
// "Manage tags" (#1797) and turning a tag into an application or an
// organisation unit (#1802), end to end.
//
// The overview's numbers come from three places the unit tests only fake: the
// tag's members (Tagged), the saved matrices that name it (Used in, read by
// routes/tags/references.js) and the use stamp a list filter writes in the
// background (middleware/contextUse.js → Last used). This spec makes each of
// them true through the API, then reads the overview.
//
// The conversion is one way and changes what the tag is, so the spec converts
// a tag of its own and checks the context it became; the option a tag's
// members do not fit is checked on a tag of accounts.
//
// Every tag and matrix here is created by the spec under a per-run name and
// removed afterwards.

import { test, expect } from '@playwright/test';
import { BASE, API } from './ingestSeed.js';

test.describe.configure({ mode: 'serial' });

const STAMP = `E2E tags ${Date.now()}`;
const json = { 'Content-Type': 'application/json' };
const tagIds = [];
const contextIds = [];
const matrixIds = [];

async function createTag(name, entityType) {
  const res = await fetch(`${API}/tags`, { method: 'POST', headers: json, body: JSON.stringify({ name, entityType, color: '#3b82f6' }) });
  expect(res.ok, `creating tag "${name}" → ${res.status}`).toBe(true);
  const tag = await res.json();
  tagIds.push(tag.id);
  return tag;
}

async function assign(tagId, entityIds) {
  const res = await fetch(`${API}/tags/${tagId}/assign`, { method: 'POST', headers: json, body: JSON.stringify({ entityIds }) });
  expect(res.ok, `assigning tag → ${res.status}`).toBe(true);
}

async function someIds(listPath, n) {
  const body = await (await fetch(`${API}/${listPath}?limit=${n}`)).json();
  const ids = (body.data ?? body).slice(0, n).map(r => r.id);
  expect(ids, `the deployment needs ${n} rows in /${listPath}`).toHaveLength(n);
  return ids;
}

const tagRow = async (entityType, id) => (await (await fetch(`${API}/tags?entityType=${entityType}`)).json()).find(t => t.id === id);

// The list page's "Manage tags" dialog, searched down to this run's tags.
async function openManageTags(page, hash, search) {
  await page.goto(`${BASE}/#${hash}`);
  await page.getByRole('button', { name: 'Manage tags', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Manage tags', exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByRole('textbox', { name: 'Search tags' }).fill(search);
}

// One tag's row in the overview: its cells by column.
function overviewRow(page, name) {
  return page.getByRole('row').filter({ has: page.getByRole('button', { name: `Delete tag ${name}`, exact: true }) });
}
const COL = { tagged: 1, createdBy: 2, lastUsed: 5, usedIn: 6 };

test.afterAll(async () => {
  for (const id of matrixIds) await fetch(`${API}/matrix/saved-filters/${id}`, { method: 'DELETE' }).catch(() => {});
  for (const id of tagIds) await fetch(`${API}/tags/${id}`, { method: 'DELETE' }).catch(() => {});
  for (const id of contextIds) await fetch(`${API}/contexts/${id}`, { method: 'DELETE' }).catch(() => {});
});

test.describe('Manage tags: who made it, when it was used, where it is used (#1797)', () => {
  test.setTimeout(120000);

  test('the overview counts members, names the matrix that uses a tag and stamps its last use', async ({ page }) => {
    const used = await createTag(`${STAMP} used`, 'resource');
    const unused = await createTag(`${STAMP} unused`, 'resource');
    await assign(used.id, await someIds('resources', 2));

    const matrixName = `${STAMP} matrix`;
    const saved = await fetch(`${API}/matrix/saved-filters`, {
      method: 'POST', headers: json,
      body: JSON.stringify({
        name: matrixName,
        filter: { rowType: 'principal', subject: { include: [], exclude: [] }, resource: { include: [{ kind: 'context', contextId: used.id }], exclude: [] } },
      }),
    });
    expect(saved.status).toBe(201);
    matrixIds.push((await saved.json()).id);

    // Filtering a list on the tag is a use; the stamp is written in the background.
    await fetch(`${API}/resources?filters=${encodeURIComponent(JSON.stringify({ __resourceTag: used.name }))}`);
    await expect.poll(async () => (await tagRow('resource', used.id))?.lastUsedAt ?? null, { timeout: 30000 }).not.toBeNull();
    const api = await tagRow('resource', used.id);
    expect(api.assignmentCount).toBe(2);
    expect(api.usedIn).toEqual([expect.objectContaining({ kind: 'matrix', name: matrixName })]);
    expect((await tagRow('resource', unused.id)).lastUsedAt ?? null).toBeNull();

    await openManageTags(page, 'resources', STAMP);
    const row = overviewRow(page, used.name).getByRole('cell');
    await expect(row.nth(COL.tagged)).toHaveText('2');
    await expect(row.nth(COL.usedIn)).toHaveText('1 saved matrix');
    await expect(row.nth(COL.usedIn).locator('span[title]')).toHaveAttribute('title', matrixName);
    await expect(row.nth(COL.lastUsed)).not.toHaveText('never');
    // Who made it: the API's answer, or "unknown" when sign-in recorded nobody; "you" when it is the viewer's.
    await expect(row.nth(COL.createdBy)).toContainText(api.createdBy || 'unknown');
    if (api.mine) await expect(row.nth(COL.createdBy)).toContainText('you');

    const other = overviewRow(page, unused.name).getByRole('cell');
    await expect(other.nth(COL.tagged)).toHaveText('0');
    await expect(other.nth(COL.lastUsed)).toHaveText('never');
    await expect(other.nth(COL.usedIn)).toHaveText('—');

    // "Never used" keeps the unused tag and drops the used one.
    await page.getByRole('button', { name: /^Never used \(/ }).click();
    await expect(overviewRow(page, unused.name)).toHaveCount(1);
    await expect(overviewRow(page, used.name)).toHaveCount(0);
  });

  test('deleting a tag a saved matrix uses names that matrix before it goes', async ({ page }) => {
    const used = await tagRow('resource', tagIds[0]);
    expect(used, 'the first test created this tag').toBeTruthy();

    await openManageTags(page, 'resources', STAMP);
    // The overview's own Delete, not the tag bar's × behind the dialog (same name, same action).
    await overviewRow(page, used.name).getByRole('button', { name: `Delete tag ${used.name}`, exact: true }).click();
    await expect(page.getByText(`"${used.name}" is used in 1 saved matrix: "${STAMP} matrix"`)).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).last().click();

    await expect(overviewRow(page, used.name)).toHaveCount(0, { timeout: 30000 });
    expect(await tagRow('resource', used.id)).toBeUndefined();
  });
});

test.describe('Convert a tag into an application or an organisation unit (#1802)', () => {
  test.setTimeout(120000);

  test('a tag on resources becomes an application, keeping its id and members', async ({ page }) => {
    const tag = await createTag(`${STAMP} to convert`, 'resource');
    await assign(tag.id, await someIds('resources', 2));
    const newName = `${STAMP} converted app`;

    await openManageTags(page, 'resources', tag.name);
    await page.getByRole('button', { name: `Convert tag ${tag.name}`, exact: true }).click();
    await expect(page.getByRole('heading', { name: `Convert tag "${tag.name}"` })).toBeVisible();

    await page.getByRole('radio', { name: /^Application/ }).click();
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('radio', { name: /On its own, at the top level/ })).toBeChecked();
    await page.getByRole('button', { name: 'Next', exact: true }).click();

    // The confirm step says what is about to happen, in this tag's numbers.
    await expect(page.getByText(`"${tag.name}" becomes an application, at the top level.`)).toBeVisible();
    await expect(page.getByText('Its 2 resources stay in it.')).toBeVisible();
    await expect(page.getByText('No saved matrix or report view uses it.')).toBeVisible();
    await page.getByLabel('Name', { exact: true }).fill(newName);
    await page.getByRole('button', { name: 'Convert', exact: true }).click();

    await expect(page.getByText(`"${newName}" is no longer a tag. You find it under Contexts → Applications`)).toBeVisible({ timeout: 30000 });
    contextIds.push(tag.id);

    // Same row, now an application with its members; no longer a tag.
    expect(await tagRow('resource', tag.id)).toBeUndefined();
    const ctx = (await (await fetch(`${API}/contexts/${tag.id}`)).json()).attributes;
    expect(ctx).toMatchObject({ displayName: newName, contextType: 'LogicalApplication', contextCategory: 'LogicalApplication', directMemberCount: 2 });
  });

  test('a tag on accounts cannot become an application, and the wizard says why', async ({ page }) => {
    const tag = await createTag(`${STAMP} accounts`, 'user');

    await openManageTags(page, 'principals', tag.name);
    await page.getByRole('button', { name: `Convert tag ${tag.name}`, exact: true }).click();

    const app = page.getByRole('radio', { name: /^Application/ });
    await expect(app).toBeDisabled();
    await expect(app).toContainText('Only for a tag on resources; this tag is on accounts.');
    await expect(page.getByRole('radio', { name: /^Organisation unit/ })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();

    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await tagRow('user', tag.id))?.name).toBe(tag.name);
  });
});
