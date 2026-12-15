// @ts-check
/**
 * The closed vocabularies, end to end — issue #1886 (slice 1b of #1695).
 *
 * #1886 put a guard net over every hand-kept COPY of a closed vocabulary
 * (principal types, assignment types, relationship types), so a copy that
 * drifts from the source of truth fails CI naming the file. Those guards are
 * static: they compare files with `app/api/src/ingest/validation.js`.
 *
 * This spec closes the loop against the running stack: the list the guards pin
 * is the list the deployed app really honours. It reads the vocabulary from the
 * same place the guards do (`src/ontology/vocabularyCopies.js`, which exports
 * the ingest's own lists) and then, for each one:
 *
 *   - pushes EVERY value through the real ingest and reads it back unchanged —
 *     no coercion, no silent fallback to `User` (the #1695 incident itself);
 *   - pushes a plausible neighbour the vocabulary does NOT have and requires a
 *     refusal, so a green run cannot mean "the API accepts anything";
 *   - for `SyncedFrom`, proves the live database's CHECK constraint admits it
 *     too — the D8′ half of the slice, which no static guard can see.
 *
 * And on the human-facing surface: the account page names each principal type
 * exactly as the vocabulary spells it, so a value the guards hold the copies to
 * is the value an analyst reads.
 *
 * Fixed ids in a system of this spec's own, so a re-run upserts the same rows,
 * and the cleanup tombstones everything it seeded.
 *
 * Serial: every test reads the one seeded fixture.
 */

import { test, expect } from '@playwright/test';
import { BASE, openIngestSession, closeIngestSession, principalAttributes } from './ingestSeed.js';
import { VOCABULARIES } from '../../api/src/ontology/vocabularyCopies.js';

test.describe.configure({ mode: 'serial' });

const SYSTEM = { displayName: 'E2E — vocabulary fixture', systemType: 'AD', tenantId: 'e2e-1886' };

const PRINCIPAL_TYPES = VOCABULARIES.principalType.values;
const ASSIGNMENT_TYPES = VOCABULARIES.assignmentType.values;
const PRINCIPAL_RELATIONSHIP_TYPES = VOCABULARIES.principalRelationshipType.values;

// One account per principal type, so every value in the vocabulary is exercised
// rather than the two a fixture usually needs.
const ACCOUNTS = PRINCIPAL_TYPES.map((principalType, i) => ({
  id: `1886e2e0-0000-4000-8000-00000000000${(i + 1).toString(16)}`,
  displayName: `E2E 1886 ${principalType}`,
  principalType,
}));
// A value no vocabulary has: the discriminating half of every acceptance case.
const OUTSIDER = { id: '1886e2e0-0000-4000-8000-0000000000ff', displayName: 'E2E 1886 outsider' };

const GROUP = { id: '1886e2e0-0000-4000-8000-0000000000a1', displayName: 'E2E 1886 Access Group' };

// Each assignment type on its own account, so all three live side by side.
const ASSIGNMENTS = ASSIGNMENT_TYPES.map((assignmentType, i) => ({
  resourceId: GROUP.id, principalId: ACCOUNTS[i].id, assignmentType, governed: false,
}));

// Each principal-relationship type on its own pair: the primary key is
// (principalId, relatedPrincipalId, relationshipType), so distinct pairs keep
// one type's row from standing in for another's.
const RELATIONSHIPS = PRINCIPAL_RELATIONSHIP_TYPES.map((relationshipType, i) => ({
  principalId: ACCOUNTS[2 * i].id,
  relatedPrincipalId: ACCOUNTS[2 * i + 1].id,
  relationshipType,
}));

/** @type {any} */
let session = null;
/** Why the fixture could not be set up, if it could not — each test skips on it. */
let unavailable = null;

const principalRecord = (a) => ({
  id: a.id,
  displayName: a.displayName,
  principalType: a.principalType,
  accountEnabled: true,
});

test.beforeAll(async () => {
  session = await openIngestSession({
    displayName: `e2e-1886-ingest-${Date.now()}`,
    description: 'Throwaway key for the #1886 vocabulary E2E. Removed by the spec.',
    system: SYSTEM,
  });
  if (!session.ok) {
    unavailable = session.reason;
    return;
  }
  try {
    await session.mustIngest('principals', { syncMode: 'full', records: ACCOUNTS.map(principalRecord) });
    await session.mustIngest('resources', {
      syncMode: 'full',
      records: [{ id: GROUP.id, displayName: GROUP.displayName, resourceType: 'Group', governanceResource: false }],
    });
  } catch (err) {
    unavailable = `could not seed the #1886 fixture: ${err.message}`;
  }
});

test.afterAll(async () => {
  if (session?.ok) {
    await session.ingest('principal-relationships', { deletedKeys: RELATIONSHIPS }).catch(() => {});
    await session.ingest('resource-assignments', { deletedKeys: ASSIGNMENTS }).catch(() => {});
  }
  await closeIngestSession(session, {
    principalIds: [...ACCOUNTS.map(a => a.id), OUTSIDER.id],
    resourceIds: [GROUP.id],
    systemNote: 'Disabled leftover of the #1886 vocabulary E2E.',
  });
});

test.beforeEach(() => {
  test.skip(!!unavailable, String(unavailable));
});

test.describe('#1886 — the vocabularies the guard net pins are the ones the app honours', () => {
  test.setTimeout(180000);

  test('the ingest stores every principalType verbatim and refuses one outside the vocabulary', async () => {
    // The vocabulary is not empty and is the whole list, not a fixture's idea of it.
    expect(PRINCIPAL_TYPES.length).toBeGreaterThan(1);

    for (const account of ACCOUNTS) {
      expect((await principalAttributes(account.id)).principalType, `${account.principalType} should be stored as sent`)
        .toBe(account.principalType);
    }

    // The discriminating half: near-misses a source might reach for are refused,
    // so "accepted" above means the list and not free text.
    for (const wrong of ['Robot', 'Workload', 'user']) {
      expect(PRINCIPAL_TYPES, `${wrong} is a real principal type now — pick another near-miss`)
        .not.toContain(wrong);
      const res = await session.ingest('principals', {
        records: [{ ...principalRecord({ ...OUTSIDER, principalType: wrong }) }],
      });
      expect(res.status, `principalType=${wrong} should be refused`).toBe(400);
    }
  });

  test('the ingest accepts exactly the three assignment types', async () => {
    const accepted = await session.ingest('resource-assignments', { syncMode: 'full', records: ASSIGNMENTS });
    expect(accepted.status, JSON.stringify(accepted.body).slice(0, 300)).toBe(200);

    // The types retired by the assignment-model redesign are what a source would
    // most plausibly still send; the model has one way to express each of them now.
    for (const retired of ['Owner', 'Governed', 'DirectoryRole']) {
      expect(ASSIGNMENT_TYPES, `${retired} came back as an assignment type`).not.toContain(retired);
      const res = await session.ingest('resource-assignments', {
        records: [{ resourceId: GROUP.id, principalId: ACCOUNTS[0].id, assignmentType: retired }],
      });
      expect(res.status, `assignmentType=${retired} should be refused`).toBe(400);
    }
  });

  test('the live schema admits every principal-relationship type, SyncedFrom included', async () => {
    // A CHECK constraint is the one copy of a vocabulary a code change cannot
    // fix — only a migration can. So this has to be asked of the running
    // database: a deployment whose CHECK still predates migration 127 refuses
    // SyncedFrom with a 500, however green the static guards are.
    expect(PRINCIPAL_RELATIONSHIP_TYPES).toContain('SyncedFrom');
    const accepted = await session.ingest('principal-relationships', { records: RELATIONSHIPS });
    expect(accepted.status, JSON.stringify(accepted.body).slice(0, 300)).toBe(200);

    expect(PRINCIPAL_RELATIONSHIP_TYPES).not.toContain('Custodian');
    const res = await session.ingest('principal-relationships', {
      records: [{ principalId: ACCOUNTS[0].id, relatedPrincipalId: ACCOUNTS[1].id, relationshipType: 'Custodian' }],
    });
    expect(res.status, 'relationshipType=Custodian should be refused').toBe(400);
  });

  test('the account page names each principal type exactly as the vocabulary spells it', async ({ page }) => {
    for (const account of ACCOUNTS) {
      await page.goto(`${BASE}/#user:${account.id}`);
      await expect(page.getByRole('heading', { name: account.displayName })).toBeVisible({ timeout: 30000 });
      // The header pill — the span right after the name, not the attributes row
      // further down the page.
      await expect(page.locator(`h2:text-is("${account.displayName}") + span`)).toHaveText(account.principalType);
    }
  });
});
