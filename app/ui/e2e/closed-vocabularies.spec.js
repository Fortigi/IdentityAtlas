// @ts-check
/**
 * Closed vocabularies reach the running app from their one JSON source (#1885).
 *
 * Every closed value list — principal, assignment, relationship and
 * principal-relationship types, the closed context lists, the assignment origins
 * — is a hand-edited JSON file under tools/crawlers/shared/vocabularies/. A
 * crawler config schema no longer copies a list: it references one with a
 * `{"$vocab": "<list>"}` marker that the API's manifest registry expands while
 * loading the manifest, before ajv compiles the schema.
 *
 * Markers and expansion are unit-tested; what only the live stack can show is
 * that the deployed image can read the vocabulary at all (it is JSON inside an
 * image that strips *.ps1 out of the crawler tree) and that the expanded list is
 * what the running API validates a saved crawler config against. So this spec
 * saves a config carrying a value the schema no longer lists, and one carrying a
 * value no list holds:
 *   accepted → the marker expanded into the whole vocabulary;
 *   rejected → it expanded into a closed list, not into "anything goes".
 *
 * Type-agnostic by necessity as well as by principle: a hardcoded crawler-type
 * string under app/ui/ fails the crawler-manifest CI job. The marker-bearing
 * types and the values to try are both read off disk.
 */

import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  CRAWLERS_ROOT, VOCABULARIES_ROOT, vocabularyValues, queueableCrawlerTypes,
} from './crawlerManifestFixtures.js';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';
const API = `${BASE}/api`;

const NOT_A_VOCABULARY_VALUE = 'ZzNotAVocabularyValue';

/** Every `{"$vocab": "<list>"}` reference in the manifests, with its crawler. */
function markerSites() {
  return readdirSync(CRAWLERS_ROOT, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .flatMap(entry => {
      let text;
      try { text = readFileSync(join(CRAWLERS_ROOT, entry.name, 'crawler.json'), 'utf8'); } catch { return []; }
      return [...text.matchAll(/"\$vocab"\s*:\s*"([^"]+)"/g)].map(m => ({ dir: entry.name, list: m[1] }));
    });
}

/**
 * A crawler config whose vocabulary-marked fields all carry `pick(list)`, for a
 * type that can be configured without a reachable host. Without a marker-bearing
 * type there is nothing for this spec to prove.
 */
function markedCandidate(pick) {
  return queueableCrawlerTypes({ pick }).find(c => c.marks && !c.hasUrlField);
}

test.describe('Closed vocabularies', () => {
  test('the manifests reference the vocabulary files rather than copying them', () => {
    const sites = markerSites();
    expect(sites.length, 'the converted crawler.json enums carry $vocab markers').toBeGreaterThanOrEqual(6);
    const lists = readdirSync(VOCABULARIES_ROOT)
      .filter(f => f.endsWith('.json') && f !== 'vocabulary.schema.json')
      .map(f => f.replace(/\.json$/, ''));
    for (const { dir, list } of sites) {
      expect(lists, `${dir} references "${list}"`).toContain(list);
      expect(vocabularyValues(list).length, list).toBeGreaterThan(0);
    }
  });

  test('the running API validates a crawler config against the expanded list', async ({ request }) => {
    // The value a hand-kept copy would be missing: the one added last.
    const newest = list => vocabularyValues(list).at(-1);
    const candidate = markedCandidate(newest);
    test.skip(!candidate, 'No crawler type references a vocabulary and can be configured without a reachable host');

    const created = await request.post(`${API}/admin/crawler-configs`, {
      data: { crawlerType: candidate.type, displayName: `e2e-vocab-${Date.now()}`, config: candidate.config },
    });
    expect(created.status(), await created.text()).toBe(201);
    const configId = (await created.json()).id;

    try {
      // A saved config is schema-validated on update — against the manifest the
      // API loaded, markers and all. Accepting a value that lives only in the
      // JSON file is the proof that expansion happened in the running image.
      const accepted = await request.patch(`${API}/admin/crawler-configs/${configId}`, { data: { config: candidate.config } });
      expect(accepted.status(), await accepted.text()).toBe(200);

      // And it is still a CLOSED list: a marker that silently expanded to
      // nothing, or was dropped, would let anything through here.
      const bogus = markedCandidate(() => NOT_A_VOCABULARY_VALUE);
      const refused = await request.patch(`${API}/admin/crawler-configs/${configId}`, { data: { config: bogus.config } });
      expect(refused.status(), await refused.text()).toBe(400);
      expect((await refused.json()).error).toMatch(/must be equal to one of the allowed values/);
    } finally {
      await request.delete(`${API}/admin/crawler-configs/${configId}`);
    }
  });

  // #1886 — the guard net over the copies that are still hand-kept. The unit
  // guards compare the literals on disk; what only the live stack can show is
  // that the list the *running* image enforces is the same one, so a copy that
  // drifted would be rejecting or accepting the wrong values for real users.
  test('the running API filters identity assignments by exactly the assignment vocabulary', async ({ request }) => {
    const identities = await request.get(`${API}/identities?limit=1`);
    expect(identities.ok(), await identities.text()).toBeTruthy();
    const body = await identities.json();
    const [identity] = Array.isArray(body) ? body : (body.data ?? []);
    expect(identity, 'the demo dataset should have produced identities').toBeTruthy();

    // routes/identities/detail.js keeps a hand-kept copy of the vocabulary as
    // its filter allow-list (guarded by src/ontology/vocabularyCopies.js until
    // #1887 converts it). Every value must be accepted…
    for (const type of vocabularyValues('assignment-types')) {
      const res = await request.get(`${API}/identities/${identity.id}/assignments?type=${type}`);
      expect(res.status(), `${type}: ${await res.text()}`).toBe(200);
      const rows = await res.json();
      expect(Array.isArray(rows), `${type} should return a list`).toBe(true);
    }

    // …and nothing else, or the copy has quietly widened.
    const refused = await request.get(`${API}/identities/${identity.id}/assignments?type=${NOT_A_VOCABULARY_VALUE}`);
    expect(refused.status(), await refused.text()).toBe(400);
  });

  test('the live matrix and orphan surfaces stay inside the vocabulary', async ({ request }) => {
    // The values the matrix wizard offers for principalType come from the live
    // data, so a crawler copy that invented a type would show up here as a
    // filterable value no vocabulary holds.
    const values = await request.get(`${API}/matrix/column-values?entity=Principal&column=principalType`);
    expect(values.ok(), await values.text()).toBeTruthy();
    const offered = (await values.json()).values ?? [];
    expect(offered.length, 'the demo dataset should have produced principal types').toBeGreaterThan(0);
    expect(offered.filter(v => !vocabularyValues('principal-types').includes(v))).toEqual([]);

    // orphanQuery.js's NON_HUMAN_PRINCIPAL_TYPES is a deliberate subset (D4):
    // narrower than the vocabulary is fine, outside it is not.
    const orphans = await request.get(`${API}/reports/orphaned-accounts/rows`);
    expect(orphans.ok(), await orphans.text()).toBeTruthy();
    const report = await orphans.json();
    const seen = [...new Set((report.rows ?? report.data ?? []).map(r => r.principalType).filter(Boolean))];
    expect(seen.filter(t => !vocabularyValues('principal-types').includes(t))).toEqual([]);
  });

  test('ingest accepts the vocabulary values the demo data is built from', async ({ request }) => {
    // The exports the ingest validates records with come from the same files.
    // The demo dataset is loaded in this environment, so every principal type it
    // wrote must be one the vocabulary holds — a value lost in the move to JSON
    // would show up here as an unknown type in the live data.
    const res = await request.get(`${API}/users?limit=500`);
    expect(res.ok(), await res.text()).toBeTruthy();
    const body = await res.json();
    const rows = Array.isArray(body) ? body : (body.data ?? []);
    const seen = [...new Set(rows.map(r => r.principalType).filter(Boolean))];
    expect(seen.length, 'the demo dataset should have produced principals').toBeGreaterThan(0);
    expect(seen.filter(t => !vocabularyValues('principal-types').includes(t))).toEqual([]);
  });
});
