// @ts-check
//
// The access graph on a detail page's Relationships tab (#1804, #1805), with an
// account's and a person's direct reports (#1815) and the zoom controls and
// profile photos on nodes (#1812), end to end against a live deployment.
//
// Unit tests cover the graph's layout and wording against fixtures; nothing but
// this spec proves that GET /api/access-graph, the Relationships tab and the
// canvas agree on the real data. The graph is behind the experimental
// `accessGraph` flag, which global-setup.js switches on for the run.
//
// The demo dataset has managers but no profile photos, and a spec reading the
// demo's names would assert whatever the demo happens to hold. So the org is
// seeded (orgFixtureSeed.js): a manager account with a photo, one group, a boss
// and three direct reports; a person behind the manager with two reporting
// persons. Every expectation is a name or a count that fixture fixes.

import { test, expect } from '@playwright/test';
import { BASE, API } from './ingestSeed.js';
import { seedOrgFixture, clearOrgFixture, PHOTO_DATA_URI } from './orgFixtureSeed.js';

test.describe.configure({ mode: 'serial' });

let seeded = /** @type {any} */ (null);

test.beforeAll(async () => {
  test.setTimeout(180000);
  seeded = await seedOrgFixture('1815e2e0', 'E2E-AccessGraph');
});

test.afterAll(async () => {
  if (seeded) await clearOrgFixture(seeded.session, seeded.fixture);
});

test.beforeEach(() => {
  test.skip(!!seeded?.unavailable, String(seeded?.unavailable));
});

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A node on the canvas: a button whose name is "<label>, <type …>".
const node = (page, label) => page.getByTestId('graph-viewport')
  .getByRole('button', { name: new RegExp(`^${escapeRe(label)},`) });

async function openRelationships(page, hash, heading) {
  await page.goto(`${BASE}/#${hash}`);
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible({ timeout: 30000 });
  await page.getByRole('tab', { name: /Relationships/i }).click();
  await expect(page.getByTestId('graph-viewport')).toBeVisible({ timeout: 30000 });
}

test.describe('Access graph on the Relationships tab', () => {
  test.setTimeout(120000);

  test('the API draws the direct reports into the centre and the manager out of it', async () => {
    const { manager, reports, boss, group } = seeded.fixture;
    const res = await fetch(`${API}/access-graph/principal/${manager.id}`);
    expect(res.status, 'the accessGraph flag must be on for the run (global-setup.js)').toBe(200);
    const graph = await res.json();
    const focus = graph.focus;
    const keyOf = (id) => graph.nodes.find(n => n.id === id)?.key;

    // Each report has its own Reports to line INTO the centre…
    const into = graph.edges.filter(e => e.rel === 'manager' && e.to === focus).map(e => e.from).sort();
    expect(into).toEqual(reports.map(r => keyOf(r.id)).sort());
    // …and the centre's own manager is a line OUT of it, not one more report.
    expect(graph.edges.some(e => e.rel === 'manager' && e.from === focus && e.to === keyOf(boss.id))).toBe(true);
    // The group it holds directly, and the photo it carries on its node.
    expect(graph.edges.some(e => e.rel === 'direct' && e.from === focus && e.to === keyOf(group.id))).toBe(true);
    expect(graph.nodes.find(n => n.key === focus).photo).toBe(PHOTO_DATA_URI);
    expect(graph.nodes.find(n => n.id === reports[0].id).photo).toBeUndefined();
  });

  test("an account's graph shows its direct reports, its manager and what it holds", async ({ page }) => {
    const { manager, reports, boss, group } = seeded.fixture;
    await openRelationships(page, `user:${manager.id}`, manager.displayName);

    for (const r of reports) await expect(node(page, r.displayName)).toBeVisible();
    await expect(node(page, boss.displayName)).toBeVisible();
    await expect(node(page, group.displayName)).toBeVisible();
    // Nothing holds an account, so the left is only its reports — and says so.
    await expect(page.getByText('DIRECT REPORTS', { exact: true })).toBeVisible();
    await expect(page.getByText('WHAT IT GIVES · WHERE IT BELONGS', { exact: true })).toBeVisible();

    // The centre carries the account's photo; a report without one shows its icon.
    await expect(node(page, manager.displayName).locator('img')).toHaveAttribute('src', PHOTO_DATA_URI);
    await expect(node(page, reports[0].displayName).locator('img')).toHaveCount(0);

    // What the account holds is listed under the graph, by name.
    const holdings = page.getByRole('region', { name: `Everything ${manager.displayName} holds` });
    await expect(holdings.getByRole('button', { name: group.displayName, exact: true })).toBeVisible({ timeout: 30000 });
  });

  test('a report explains its path, re-centres the graph, and the way back returns', async ({ page }) => {
    const { manager, reports } = seeded.fixture;
    await openRelationships(page, `user:${manager.id}`, manager.displayName);

    await node(page, reports[0].displayName).click();
    await expect(node(page, reports[0].displayName)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(`HOW IT REACHES ${manager.displayName.toUpperCase()}`, { exact: true })).toBeVisible();
    await expect(page.getByText('Reports to — one step', { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Centre the graph here' }).click();
    await expect(page.getByText(`Centred on ${reports[0].displayName}`)).toBeVisible({ timeout: 30000 });
    // Centred on the report, its siblings are no longer drawn and its manager is.
    await expect(node(page, reports[1].displayName)).toHaveCount(0);
    await expect(node(page, manager.displayName)).toBeVisible();

    await page.getByRole('button', { name: `Back to ${manager.displayName}` }).click();
    await expect(page.getByText(`Centred on ${reports[0].displayName}`)).toHaveCount(0);
    for (const r of reports) await expect(node(page, r.displayName)).toBeVisible({ timeout: 30000 });
  });

  test('switching the Reports to relation off hides the reports, and on shows them again', async ({ page }) => {
    const { manager, reports, group } = seeded.fixture;
    await openRelationships(page, `user:${manager.id}`, manager.displayName);

    const reportsTo = page.getByRole('group', { name: 'Relations shown' }).getByRole('button', { name: 'Reports to' });
    await expect(reportsTo).toHaveAttribute('aria-pressed', 'true');
    await reportsTo.click();
    await expect(reportsTo).toHaveAttribute('aria-pressed', 'false');
    for (const r of reports) await expect(node(page, r.displayName)).toHaveCount(0);
    // Only that relation went: the group it holds directly is still drawn.
    await expect(node(page, group.displayName)).toBeVisible();

    await reportsTo.click();
    for (const r of reports) await expect(node(page, r.displayName)).toBeVisible();
  });

  test('the zoom controls scale the drawing and say by how much', async ({ page }) => {
    const { manager } = seeded.fixture;
    await openRelationships(page, `user:${manager.id}`, manager.displayName);

    const zoom = page.getByRole('group', { name: 'Zoom' });
    const level = zoom.getByRole('button', { name: /^Zoom to 100%, now / });
    // The sized box inside the scrolling viewport: its width is the drawing's times the level.
    const drawing = page.getByTestId('graph-viewport').locator(':scope > div');
    const widthAt = async () => (await drawing.boundingBox())?.width ?? 0;

    await expect(level).toHaveText('100%');
    const base = await widthAt();
    expect(base).toBeGreaterThan(0);

    await zoom.getByRole('button', { name: 'Zoom in' }).click();
    await expect(level).toHaveText('125%');
    await expect(level).toHaveAccessibleName('Zoom to 100%, now 125%');
    expect(await widthAt()).toBeCloseTo(base * 1.25, -1);

    await zoom.getByRole('button', { name: 'Zoom out' }).click();
    await zoom.getByRole('button', { name: 'Zoom out' }).click();
    await expect(level).toHaveText('80%');
    expect(await widthAt()).toBeCloseTo(base * 0.8, -1);

    // The percentage itself goes back to 100%.
    await level.click();
    await expect(level).toHaveText('100%');
    expect(await widthAt()).toBeCloseTo(base, -1);
  });

  test("a person's graph shows the persons who report to them", async ({ page }) => {
    const { person, reportPersons, manager } = seeded.fixture;
    await openRelationships(page, `identity:${person.id}`, person.displayName);

    for (const p of reportPersons) await expect(node(page, p.displayName)).toBeVisible();
    await expect(page.getByText(/DIRECT REPORTS$/)).toBeVisible();
    // The person carries the photo of their primary account (#1818's rule, on the node).
    await expect(node(page, person.displayName).locator('img')).toHaveAttribute('src', PHOTO_DATA_URI);
    // The Linked Accounts panel still renders under the graph.
    const linked = page.locator('div:has(> h3:text-is("Linked Accounts"))');
    await expect(linked.getByRole('button', { name: manager.displayName, exact: true })).toBeVisible({ timeout: 30000 });
  });
});
