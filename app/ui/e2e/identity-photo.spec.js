// @ts-check
//
// A person's page shows their profile photo (#1818). Photos are synced onto
// accounts; a person has none of their own, so GET /api/identities/:id derives
// `photoDataUri` from their primary account and the header shows it. A person
// none of whose accounts has a photo keeps the "ID" badge.
//
// The demo dataset carries no photos at all, so the photo half could never be
// asserted on it. The fixture (orgFixtureSeed.js) gives the manager account a
// 1×1 PNG and leaves the reports without one: the pair discriminates — a header
// that always showed a photo, or never did, fails one of the two tests.

import { test, expect } from '@playwright/test';
import { BASE, API } from './ingestSeed.js';
import { seedOrgFixture, clearOrgFixture, PHOTO_DATA_URI } from './orgFixtureSeed.js';

test.describe.configure({ mode: 'serial' });

let seeded = /** @type {any} */ (null);

test.beforeAll(async () => {
  test.setTimeout(180000);
  seeded = await seedOrgFixture('1818e2e0', 'E2E-PersonPhoto');
});

test.afterAll(async () => {
  if (seeded) await clearOrgFixture(seeded.session, seeded.fixture);
});

test.beforeEach(() => {
  test.skip(!!seeded?.unavailable, String(seeded?.unavailable));
});

// The header row of an identity page: the badge or photo, then the name block.
async function identityHeader(page, identity) {
  await page.goto(`${BASE}/#identity:${identity.id}`);
  const heading = page.getByRole('heading', { name: identity.displayName, exact: true });
  await expect(heading).toBeVisible({ timeout: 30000 });
  return heading.locator('xpath=../..');
}

test.describe("A person's page shows their profile photo (#1818)", () => {
  test('a person whose primary account has a photo shows that photo, not the ID badge', async ({ page }) => {
    const { person } = seeded.fixture;
    const detail = await (await fetch(`${API}/identities/${person.id}`)).json();
    const identity = detail.identity ?? detail;
    expect(identity.photoDataUri).toBe(PHOTO_DATA_URI);

    const header = await identityHeader(page, person);
    await expect(header.locator(':scope > img')).toHaveAttribute('src', PHOTO_DATA_URI);
    await expect(header.getByText('ID', { exact: true })).toHaveCount(0);
  });

  test('a person with no photo on any account keeps the ID badge', async ({ page }) => {
    const [noPhoto] = seeded.fixture.reportPersons;
    const detail = await (await fetch(`${API}/identities/${noPhoto.id}`)).json();
    expect((detail.identity ?? detail).photoDataUri ?? null).toBeNull();

    const header = await identityHeader(page, noPhoto);
    await expect(header.locator(':scope > img')).toHaveCount(0);
    await expect(header.locator(':scope > div').first()).toHaveText('ID');
  });
});
