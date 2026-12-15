// TRANSITIONAL guard — every hand-kept copy of a closed vocabulary still in the
// repo agrees with the vocabulary (#1886, slice 1b of #1695).
//
// Delete an entry from COPY_SITES when slice 2 (#1887), 3 (#1888) or 4 (#1889)
// makes that site DERIVE the vocabulary instead of restating it. When the last
// entry goes, delete this file — it asserts the inventory is non-empty so an
// empty register cannot sit here looking like coverage.
//
// The copies are compared with src/ingest/validation.js, which
// `npm run ontology:check` already holds against /ontology/core.ttl. So adding a
// value to the vocabulary without converting its copies produces exactly one
// failure per unconverted full copy, each naming its file, and nothing else:
// deliberate subsets (D4) only have to stay inside the vocabulary.

import { describe, it, expect } from 'vitest';
import {
  COPY_SITES, CHECK_SITES, UNCHECKED_COLUMNS, VOCABULARIES,
  checkSite, compareCheck, compareValues, siteValues, siteName,
  bracketedGroup, quotedList, backtickedList, backtickedRun, markdownTableColumn,
} from './vocabularyCopies.js';

const CLASSIFICATIONS = ['full-copy', 'subset', 'no-vocabulary'];
const SLICE = /^#\d+$/;

describe('the copy inventory itself', () => {
  it('still lists at least one unconverted copy (delete this file once it is empty)', () => {
    expect(
      COPY_SITES.length,
      'COPY_SITES is empty: every copy site has been converted, so src/ontology/vocabularyCopies.guard.test.js '
      + 'must be DELETED rather than left passing vacuously.',
    ).toBeGreaterThan(0);
  });

  it('gives every entry a known vocabulary, classification and converting slice', () => {
    for (const entry of COPY_SITES) {
      expect(Object.keys(VOCABULARIES), siteName(entry)).toContain(entry.vocabulary);
      expect(CLASSIFICATIONS, siteName(entry)).toContain(entry.classification);
      expect(entry.convertingSlice, `${siteName(entry)} must name the slice that deletes it`).toMatch(SLICE);
      expect(entry.marker, `${siteName(entry)} must carry a marker regex`).toBeInstanceOf(RegExp);
      // A /g/ marker would carry lastIndex from one read to the next, so the
      // second read of a file would start mid-way and report "could not parse".
      expect(entry.marker.global, `${siteName(entry)} must not use a global marker`).toBe(false);
    }
  });

  it('lists each (file, vocabulary, extractor) once', () => {
    const names = COPY_SITES.map(siteName);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});

describe('every unconverted copy agrees with its vocabulary', () => {
  // One case per site, so a failure names the file in the test title as well as
  // in the message — the run says which copy to fix without reading the diff.
  for (const entry of COPY_SITES) {
    it(`${entry.file} — ${entry.classification} of ${entry.vocabulary}`, () => {
      expect(checkSite(entry), checkSite(entry)).toBe('');
    });
  }
});

// ─── The extractors, against fixtures ─────────────────────────────────────────
//
// The red cases of the acceptance criteria: a drifted copy, a subset that grew
// a value the vocabulary does not have, and a site the extractor can no longer
// read. Each runs the real comparison against an injected reader, so the shipped
// message is the one asserted.

const fixture = (text) => () => text;
const entryFor = (file) => COPY_SITES.find(e => e.file === file && e.classification === 'full-copy');

// A value no vocabulary has and none will get. Deliberately not a plausible type
// name: the dry run that proves this net works adds a plausible one (`Robot`) to
// the vocabulary for a moment, and these fixtures must keep meaning what they
// say while it does.
const ABSENT = 'NotAVocabularyValue';

describe('a drifted full copy fails, naming the file and the value', () => {
  const entry = entryFor('tools/crawlers/csv/CSVCrawler.Transform.ps1');

  it('names the missing value', () => {
    const drifted = checkSite(entry, fixture(
      "    $validTypes = @('User', 'ServicePrincipal', 'ManagedIdentity', 'WorkloadIdentity', 'AIAgent', 'ExternalUser', 'SharedMailbox')\n",
    ));
    expect(drifted).toContain('tools/crawlers/csv/CSVCrawler.Transform.ps1');
    expect(drifted).toContain('missing: MachineAccount');
    expect(drifted).toContain('src/ingest/validation.js → PRINCIPAL_TYPES');
  });

  it('names a value the vocabulary does not have', () => {
    expect(VOCABULARIES.principalType.values).not.toContain(ABSENT);
    const drifted = checkSite(entry, fixture(`$validTypes = @('User', '${ABSENT}')\n`));
    expect(drifted).toContain(`not in the vocabulary: ${ABSENT}`);
    expect(drifted).toContain('must list exactly its values');
  });

  it('passes when the copy matches, whatever the order', () => {
    const reordered = [...VOCABULARIES.principalType.values].reverse().map(v => `'${v}'`).join(', ');
    expect(checkSite(entry, fixture(`$validTypes = @(${reordered})\n`))).toBe('');
  });
});

describe('a deliberate subset is only required to stay inside the vocabulary', () => {
  const entry = COPY_SITES.find(e => e.file === 'app/api/src/accountlinking/orphanQuery.js');

  it('accepts today\'s list, which is missing WorkloadIdentity (P3 — closes in #1887)', () => {
    expect(entry.classification).toBe('subset');
    expect(checkSite(entry)).toBe('');
  });

  it('fails on a value outside the vocabulary, naming orphanQuery.js', () => {
    const drifted = checkSite(entry, fixture(`export const NON_HUMAN_PRINCIPAL_TYPES = ['ServicePrincipal', '${ABSENT}'];\n`));
    expect(drifted).toContain('app/api/src/accountlinking/orphanQuery.js');
    expect(drifted).toContain(`not in the vocabulary: ${ABSENT}`);
    expect(drifted).toContain('must only list values it contains');
    expect(drifted).not.toContain('missing:');
  });
});

describe('a site the extractor cannot read fails loudly — never silently', () => {
  const entry = entryFor('tools/crawlers/mssql/wizardLogic.js');

  it('reports a reshaped literal as unparseable, naming the file', () => {
    const reshaped = checkSite(entry, fixture('export const PRINCIPAL_TYPES = PRINCIPAL_TYPE_SOURCE;\n'));
    expect(reshaped).toContain('tools/crawlers/mssql/wizardLogic.js');
    expect(reshaped).toContain('could not parse');
    expect(reshaped).toContain('vocabularyCopies.js');
  });

  it('reports a list that lost its closing bracket as unparseable', () => {
    expect(checkSite(entry, fixture("export const PRINCIPAL_TYPES = ['User', 'ServicePrincipal'\n"))).toContain('could not parse');
  });

  it('reports a deleted or renamed file, naming it', () => {
    const gone = checkSite(entry, () => { const err = new Error('no such file'); err.code = 'ENOENT'; throw err; });
    expect(gone).toContain('tools/crawlers/mssql/wizardLogic.js');
    expect(gone).toContain('could not be read (ENOENT)');
  });

  it('falls back to the message when the read failure carries no code', () => {
    expect(checkSite(entry, () => { throw new Error('the checkout is a bare repository'); }))
      .toContain('could not be read (the checkout is a bare repository)');
  });

  it('reports an entry whose extractor name does not exist', () => {
    expect(checkSite({ ...entry, extractor: 'telepathy' }, fixture('')))
      .toContain('unknown extractor "telepathy"');
  });
});

describe('extractors', () => {
  it('reads a PowerShell @(), a JS [], a Set, a JSON enum and a SQL IN list the same way', () => {
    expect(quotedList("$x = @('A', 'B')", /\$x\s*=\s*/)).toEqual(['A', 'B']);
    expect(quotedList("const x = ['A', 'B'];", /const x\s*=\s*/)).toEqual(['A', 'B']);
    expect(quotedList("const x = new Set(['A', 'B']);", /const x\s*=\s*new Set\s*/)).toEqual(['A', 'B']);
    expect(quotedList('"enum": ["A", "B"]', /"enum":\s*/)).toEqual(['A', 'B']);
    expect(quotedList(`a."t" IN ('A', 'B')`, /"t" IN\s*/)).toEqual(['A', 'B']);
  });

  it('returns null rather than [] when the marker or the list is missing', () => {
    expect(quotedList("$x = @('A')", /\$other\s*=\s*/)).toBeNull();
    expect(quotedList('$x = nothing here', /\$x\s*=\s*/)).toBeNull();
    expect(quotedList('$x = @()', /\$x\s*=\s*/)).toBeNull();
    expect(bracketedGroup('no brackets', 0)).toBeNull();
    expect(bracketedGroup('[unclosed', 0)).toBeNull();
  });

  it('scans nested brackets to the matching close', () => {
    expect(bracketedGroup('x = [a[b]c]tail', 0)).toBe('a[b]c');
  });

  it('reads a backticked doc list out of its parenthesis, and nothing after it', () => {
    const line = 'with `principalType` (`A`, `B`) and `extendedAttributes` JSON';
    expect(backtickedList(line, /with `principalType`/)).toEqual(['A', 'B']);
  });

  it('reads a backticked prose run and stops at the sentence after it', () => {
    expect(backtickedRun('account-to-account `A` / `B` / `C` links live in `D`.', /account-to-account /))
      .toEqual(['A', 'B', 'C']);
    expect(backtickedRun('account-to-account links live in `D`.', /account-to-account /)).toBeNull();
    expect(backtickedRun('nothing', /absent /)).toBeNull();
  });

  it('reads the first column of the markdown table after its heading', () => {
    const doc = [
      '**`Thing.kind`** — use these:', '',
      '| Value | Description |', '|-------|-------------|',
      '| `A` | first |', '| `B` | second |', '',
      'Prose after the table.', '',
      '| `C` | a later table the marker must not reach |',
    ].join('\n');
    expect(markdownTableColumn(doc, /\*\*`Thing\.kind`\*\*/)).toEqual(['A', 'B']);
    expect(markdownTableColumn(doc, /\*\*`Other\.kind`\*\*/)).toBeNull();
    expect(markdownTableColumn('**`Thing.kind`** — no table follows', /\*\*`Thing\.kind`\*\*/)).toBeNull();
    expect(markdownTableColumn('**`Thing.kind`**\n\n| Value |\n|---|\n| plain text, no backticks |\n', /\*\*`Thing\.kind`\*\*/)).toBeNull();
  });

  it('is not left stateful by a previous read (a global regex reused across sites)', () => {
    const entry = entryFor('tools/crawlers/scim/ConfigWizard.jsx');
    const text = `const PRINCIPAL_TYPE_OPTIONS = [${VOCABULARIES.principalType.values.map(v => `'${v}'`).join(', ')}];\n`;
    expect(checkSite(entry, fixture(text))).toBe('');
    expect(checkSite(entry, fixture(text))).toBe('');
  });
});

describe('comparison helpers', () => {
  it('compares a no-vocabulary site on nothing but its parse', () => {
    const entry = { file: 'x.md', vocabulary: null, classification: 'no-vocabulary', extractor: 'quotedList', marker: /x = / };
    expect(siteName(entry)).toBe('x.md (no vocabulary, quotedList)');
    expect(compareValues(entry, ['Anything', 'At', 'All'])).toBe('');
    expect(siteValues(entry, fixture("x = @('Person')")).values).toEqual(['Person']);
    expect(siteValues(entry, fixture('x = ')).error).toContain('could not parse the type list here');
  });

  it('ignores repeats in a weighted pool', () => {
    const pool = COPY_SITES.find(e => e.file === 'test/load-test/Generate-LoadTestData.ps1' && e.vocabulary === 'relationshipType');
    expect(checkSite(pool)).toBe('');
    expect(compareValues(pool, ['Contains', 'Contains', 'Contains'])).toBe('');
  });
});

// ─── The copies that live in the schema (D8′) ─────────────────────────────────
//
// The comparison against a real migrated database is
// contract-tests/vocabularyChecks.contract.test.js. These cover the decision it
// feeds rows to: what counts as agreement, what the failure says, and that a
// column with no CHECK is a green case and not a skipped one.

describe('CHECK-constraint comparison', () => {
  const site = CHECK_SITES.find(s => s.table === 'PrincipalRelationships');

  it('inventories only the four columns that already have a CHECK', () => {
    expect(CHECK_SITES.map(s => `${s.table}.${s.column}`)).toEqual([
      'ResourceAssignments.assignmentType',
      'ResourceAssignments.origin',
      'ContextRelationships.relationshipType',
      'PrincipalRelationships.relationshipType',
    ]);
    for (const s of [...CHECK_SITES, ...UNCHECKED_COLUMNS]) {
      expect(Object.keys(VOCABULARIES), `${s.table}.${s.column}`).toContain(s.vocabulary);
    }
    for (const s of CHECK_SITES) expect(s.migration, `${s.table}.${s.column}`).toMatch(/^\d{3}_.+\.sql$/);
  });

  it('agrees when the CHECK admits exactly the vocabulary, in any order', () => {
    expect(compareCheck(site, [...VOCABULARIES[site.vocabulary].values].reverse())).toBe('');
  });

  it('treats "no CHECK" as fine, not as a failure', () => {
    expect(compareCheck(site, null)).toBe('');
    for (const unchecked of UNCHECKED_COLUMNS) {
      expect(unchecked.reason, `${unchecked.table}.${unchecked.column} must say why it has none`).toBeTruthy();
    }
  });

  it('names the column, the differing values and the migration to write', () => {
    const failure = compareCheck(site, ['Owner', 'Sponsor']);
    expect(failure).toContain('PrincipalRelationships.relationshipType');
    expect(failure).toContain('only in the vocabulary: SyncedFrom');
    expect(failure).toContain('A MIGRATION MUST BE WRITTEN');
    expect(failure).toContain('127_principal_relationship_synced_from.sql');
  });

  it('names a value only the CHECK has', () => {
    const failure = compareCheck(site, [...VOCABULARIES[site.vocabulary].values, ABSENT]);
    expect(failure).toContain(`only in the CHECK: ${ABSENT}`);
    expect(failure).not.toContain('only in the vocabulary:');
  });
});
