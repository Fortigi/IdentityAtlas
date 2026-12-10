// @ts-check
//
// A small org seeded through the real ingest, for the specs that need a manager
// with direct reports, a person behind an account and a profile photo — states
// the demo dataset either lacks (no photos at all) or holds under names a spec
// would have to guess.
//
//   boss account ── manages ──▶ manager account (has a photo, holds one group)
//                                  └── manages ──▶ report 1, 2, 3 (no photo)
//   manager person (primary account: the manager account)
//                                  └── manages ──▶ report person 1, 2
//
// Every spec passes its own 8-hex `prefix` and `label`, so the ids are fixed per
// spec (a re-run upserts the same rows) and two specs never share a row. Names
// carry the label so a list search finds exactly this fixture's rows.
//
// Not a `*.spec.js`, so Playwright's testMatch never collects it as a suite.

import { openIngestSession, closeIngestSession } from './ingestSeed.js';

// A 1×1 PNG. The API stores the decoded bytes and serves them back as a data
// URI (auth/resolveMe.js toPhotoDataUri), so the exact URI is known up front.
export const PHOTO_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
export const PHOTO_DATA_URI = `data:image/png;base64,${PHOTO_BASE64}`;

/**
 * The fixture's rows, by role. Pure: nothing is written.
 * @param {string} prefix 8 hex digits, unique per spec
 * @param {string} label  a word unique per spec, put in every name
 */
export function orgFixture(prefix, label) {
  const id = (n) => `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const mail = (who) => `${who}.${label.toLowerCase()}@e2e.invalid`;
  const boss = { id: id(1), displayName: `${label} Boss`, email: mail('boss') };
  const manager = { id: id(2), displayName: `${label} Manager`, email: mail('manager') };
  const reports = [1, 2, 3].map(n => ({ id: id(10 + n), displayName: `${label} Report ${n}`, email: mail(`report${n}`) }));
  const group = { id: id(20), displayName: `${label} Group` };
  const person = { id: id(30), displayName: `${label} Manager Person` };
  const reportPersons = [1, 2].map(n => ({ id: id(30 + n), displayName: `${label} Report Person ${n}` }));
  return {
    label,
    system: { displayName: `E2E — ${label} org fixture`, systemType: 'HR', tenantId: `e2e-${label.toLowerCase()}` },
    boss, manager, reports, group, person, reportPersons,
    assignments: [{ resourceId: group.id, principalId: manager.id, assignmentType: 'Direct', governed: false }],
  };
}

const account = (a, extra = {}) => ({ id: a.id, displayName: a.displayName, email: a.email, principalType: 'User', accountEnabled: true, ...extra });

/**
 * Seed `orgFixture(prefix, label)`. Returns `{ fixture, session, unavailable }`:
 * `unavailable` is the reason the deployment would not take it (mock mode, no
 * ingest), on which the spec skips; otherwise null.
 */
export async function seedOrgFixture(prefix, label) {
  const fixture = orgFixture(prefix, label);
  const session = await openIngestSession({
    displayName: `e2e-${label.toLowerCase()}-${Date.now()}`,
    description: `Throwaway key for the ${label} e2e. Removed by the spec.`,
    system: fixture.system,
  });
  if (!session.ok) return { fixture, session, unavailable: session.reason };
  const { boss, manager, reports, group, person, reportPersons } = fixture;
  try {
    // A manager before the accounts that name it: one batch per level.
    await session.mustIngest('principals', { records: [account(boss)] });
    await session.mustIngest('principals', {
      records: [account(manager, {
        managerId: boss.id, photo: PHOTO_BASE64, photoContentType: 'image/png', photoFetchedAt: new Date().toISOString(),
      })],
    });
    await session.mustIngest('principals', { records: reports.map(r => account(r, { managerId: manager.id })) });
    await session.mustIngest('resources', {
      records: [{ id: group.id, displayName: group.displayName, resourceType: 'Group', governanceResource: false }],
    });
    await session.mustIngest('resource-assignments', { records: fixture.assignments });
    await session.mustIngest('identities', { records: [{ id: person.id, displayName: person.displayName, primaryPrincipalId: manager.id }] });
    await session.mustIngest('identities', {
      records: reportPersons.map(p => ({ id: p.id, displayName: p.displayName, managerIdentityId: person.id })),
    });
    await session.mustIngest('identity-members', {
      records: [
        { identityId: person.id, principalId: manager.id, isPrimary: true },
        ...reportPersons.map((p, i) => ({ identityId: p.id, principalId: reports[i].id, isPrimary: true })),
      ],
    });
  } catch (err) {
    return { fixture, session, unavailable: `could not seed the ${label} fixture: ${err.message}` };
  }
  return { fixture, session, unavailable: null };
}

/** Give the deployment its rows back (tombstones, as every seeding spec does). */
export async function clearOrgFixture(session, fixture) {
  if (session?.ok) {
    await session.ingest('resource-assignments', { deletedKeys: fixture.assignments }).catch(() => {});
    await session.ingest('principals', {
      deletedIds: [...fixture.reports, fixture.manager, fixture.boss].map(a => a.id),
    }).catch(() => {});
  }
  await closeIngestSession(session, {
    identityIds: [...fixture.reportPersons, fixture.person].map(p => p.id),
    resourceIds: [fixture.group.id],
    systemNote: `Disabled leftover of the ${fixture.label} e2e.`,
  });
}

/**
 * Seed a spec file's fixture once, skip its tests when the deployment would not
 * take it, and clear it after — the set-up every org-fixture spec shares.
 * Returns the state its tests read: `seedOrgFixture`'s answer, filled in by the
 * time the first test runs.
 * @param {import('@playwright/test').TestType<any, any>} test
 * @param {string} prefix 8 hex digits, unique per spec
 * @param {string} label  a word unique per spec, put in every name
 */
export function withOrgFixture(test, prefix, label) {
  const state = /** @type {any} */ ({ fixture: null, session: null, unavailable: null });
  test.beforeAll(async () => {
    test.setTimeout(180000);
    Object.assign(state, await seedOrgFixture(prefix, label));
  });
  test.afterAll(async () => {
    if (state.fixture) await clearOrgFixture(state.session, state.fixture);
  });
  test.beforeEach(() => {
    test.skip(!!state.unavailable, String(state.unavailable));
  });
  return state;
}
