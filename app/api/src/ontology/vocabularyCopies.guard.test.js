// Transitional guard net over the hand-kept copies of the closed vocabularies.
//
// Slice 1a (#1885) gave every closed list one editable JSON source. The copies
// that predate it are still hand-kept, so adding a value to a vocabulary can
// still leave one behind without anyone noticing — that is how WorkloadIdentity
// went missing from the orphan filter. Until #1887 / #1888 convert them, this
// test fails once per copy that disagrees, each failure naming the file.
//
// Three outcomes, never a silent fourth:
//   - a full copy that is not exactly the vocabulary  → red, naming the file;
//   - a deliberate subset holding a value the vocabulary does not (D4) → red;
//   - a site the extractor cannot read                → red, "could not parse".
//
// It converts nothing: this file goes away when the inventory is empty, which is
// the converting slices' job, not this one's.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { vocabulary, VOCABULARY_NAMES } from '../ingest/vocabularies.js';
import { repoRoot } from '../lib/repoRoot.js';
import {
  COPY_SITES, CLASSIFICATIONS, siteValues, driftOf, guardPointerDrift,
} from './vocabularyCopies.js';

const label = site => `${site.file} (${site.what})`;
const comparable = COPY_SITES.filter(s => s.classification === 'equality' || s.classification === 'subset');

describe('the copy inventory itself', () => {
  // Emptying it is a converting slice's job; an empty inventory means the guard
  // net has nothing left to guard and the file should be gone, not green.
  it('is not empty — delete this file instead when the last entry goes', () => {
    expect(COPY_SITES.length, 'the inventory is empty: delete src/ontology/vocabularyCopies.js and its guard tests').toBeGreaterThan(0);
  });

  it('classifies every entry and names the slice that deletes it', () => {
    for (const site of COPY_SITES) {
      expect(CLASSIFICATIONS, label(site)).toContain(site.classification);
      expect(VOCABULARY_NAMES, label(site)).toContain(site.vocabulary);
      expect(site.convertingSlice, `${label(site)} must name the slice that converts it`).toBeTruthy();
      expect(site.what, `${label(site)} must say what the copy is`).toBeTruthy();
    }
  });

  it('holds no duplicate entry', () => {
    const keys = COPY_SITES.map(s => `${s.file}|${s.what}`);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });
});

describe('hand-kept copies agree with their vocabulary', () => {
  // One assertion per site so a failure names exactly one file, as the issue asks.
  it.each(comparable.map(s => [label(s), s]))('%s', (_name, site) => {
    const found = siteValues(site);
    expect(driftOf(site, found, vocabulary(site.vocabulary))).toBeNull();
  });

  // The guard net is only worth its run time if it actually reaches the copies.
  it('reaches every copy it claims to guard', () => {
    expect(comparable.length).toBeGreaterThanOrEqual(22);
    for (const site of comparable) {
      expect(siteValues(site).values.length, label(site)).toBeGreaterThan(0);
    }
  });
});

describe('copies guarded elsewhere keep their pointer', () => {
  const pointers = COPY_SITES.filter(s => s.classification === 'guarded-elsewhere');

  it.each(pointers.map(s => [label(s), s]))('%s', (_name, site) => {
    expect(guardPointerDrift(site)).toBeNull();
  });

  // The pointer is only honest while the named guard really compares against the
  // vocabulary; a block that stopped reading it would pass `contains` and guard
  // nothing. Fail if it no longer mentions the list it is supposed to track.
  it.each(pointers.map(s => [label(s), s]))('%s — the named guard still reads the vocabulary', (_name, site) => {
    const text = readFileSync(join(repoRoot(), site.guard.file), 'utf8');
    expect(text, `${site.guard.file} should read ${site.vocabulary}.json`).toContain(`${site.vocabulary}.json`);
  });
});

describe('a site that cannot be parsed fails loudly', () => {
  const site = comparable[0];

  it('names the file when it cannot be read', () => {
    const gone = () => { throw new Error('ENOENT'); };
    expect(() => siteValues(site, gone)).toThrow(new RegExp(`${site.file}: could not parse`));
    expect(() => siteValues(site, gone)).toThrow(/could not be read/);
  });

  it('names the file when the literal was rewritten past the anchor', () => {
    expect(() => siteValues(site, () => 'nothing resembling the copy\n')).toThrow(new RegExp(`${site.file}: could not parse`));
    expect(() => siteValues(site, () => 'nothing resembling the copy\n')).toThrow(/rewritten or moved/);
  });

  // Both quote styles are read, so converting a JS copy to double quotes (or a
  // Prettier run doing it) does not quietly take the site out of the net.
  it('reads a double-quoted list as readily as a single-quoted one', () => {
    const jsx = comparable.find(s => s.file.endsWith('.jsx'));
    const found = siteValues(jsx, () => 'const PRINCIPAL_TYPE_OPTIONS = ["User", "MachineAccount"];\n');
    expect(found.values).toEqual(['User', 'MachineAccount']);
  });

  it('names the file when the anchor matches but holds no values', () => {
    const empty = { ...site, anchor: /(.*)/, file: 'tools/crawlers/example.ps1' };
    expect(() => siteValues(empty, () => '\n')).toThrow(/tools\/crawlers\/example\.ps1:1: could not parse/);
    expect(() => siteValues(empty, () => '\n')).toThrow(/holds no readable values/);
  });
});

// The one entry compared on object KEYS rather than quoted values: a fourth
// assignment type makes STRENGTH[…] undefined, every comparison in strongest()
// false, and whichever row arrived first wins regardless of real strength.
describe('the STRENGTH map is compared on its keys', () => {
  const site = COPY_SITES.find(s => s.tokens === 'keys');

  it('reads the keys, not the values', () => {
    expect(site.file).toBe('app/api/src/contexts/unitAccess.js');
    expect(siteValues(site).values).toEqual(vocabulary('assignment-types'));
  });

  it('names the file and the extra key when a fourth type is added', () => {
    const fixture = 'const STRENGTH = { Direct: 0, Indirect: 1, Eligible: 2, Provisional: 3 };\n';
    const msg = driftOf(site, siteValues(site, () => fixture), vocabulary('assignment-types'));
    expect(msg).toContain('app/api/src/contexts/unitAccess.js');
    expect(msg).toContain('holds unknown [Provisional]');
  });

  it('names the missing key when the map falls behind the vocabulary', () => {
    const fixture = 'const STRENGTH = { Direct: 0, Indirect: 1 };\n';
    const msg = driftOf(site, siteValues(site, () => fixture), vocabulary('assignment-types'));
    expect(msg).toContain('missing [Eligible]');
  });
});

describe('drift messages', () => {
  const equality = { file: 'tools/crawlers/demo/Demo.ps1', what: '$types', vocabulary: 'principal-types', classification: 'equality', convertingSlice: '#1888' };
  const subset = { ...equality, classification: 'subset' };
  const VALUES = ['User', 'ServicePrincipal', 'MachineAccount'];

  it('says nothing when a full copy matches, in any order', () => {
    expect(driftOf(equality, { values: ['MachineAccount', 'User', 'ServicePrincipal'], line: 7 }, VALUES)).toBeNull();
  });

  it('names the file, the line and the missing value of a full copy', () => {
    const msg = driftOf(equality, { values: ['User', 'ServicePrincipal'], line: 24 }, VALUES);
    expect(msg).toContain('tools/crawlers/demo/Demo.ps1:24');
    expect(msg).toContain('missing [MachineAccount]');
    expect(msg).toContain('#1888');
  });

  it('reports an unknown value a full copy holds', () => {
    const msg = driftOf(equality, { values: [...VALUES, 'Robot'], line: 3 }, VALUES);
    expect(msg).toContain('holds unknown [Robot]');
    expect(msg).not.toContain('missing [');
  });

  it('reports both halves at once', () => {
    const msg = driftOf(equality, { values: ['User', 'Robot'], line: 3 }, VALUES);
    expect(msg).toContain('missing [ServicePrincipal, MachineAccount]');
    expect(msg).toContain('holds unknown [Robot]');
  });

  it('lets a deliberate subset be narrower (D4) but not wider', () => {
    expect(driftOf(subset, { values: ['User'], line: 9 }, VALUES)).toBeNull();
    const msg = driftOf(subset, { values: ['User', 'Robot'], line: 9 }, VALUES);
    expect(msg).toContain('tools/crawlers/demo/Demo.ps1:9');
    expect(msg).toContain('holds [Robot]');
    expect(msg).toContain('must stay contained in the vocabulary');
  });
});

describe('guard-pointer drift', () => {
  const site = {
    file: 'tools/crawlers/csv/CSVCrawler.Transform.ps1', what: '$types', vocabulary: 'assignment-types',
    classification: 'guarded-elsewhere', convertingSlice: 'deferred',
    guard: { file: 'test/unit/Example.Tests.ps1', contains: "Describe 'The assignment vocabulary'" },
  };

  it('is silent while the guard holds its marker', () => {
    expect(guardPointerDrift(site, () => "Describe 'The assignment vocabulary' {\n")).toBeNull();
  });

  it('names both files when the guard block was renamed', () => {
    const msg = guardPointerDrift(site, () => "Describe 'Something else' {\n");
    expect(msg).toContain('test/unit/Example.Tests.ps1');
    expect(msg).toContain('tools/crawlers/csv/CSVCrawler.Transform.ps1');
  });

  it('names both files when the guard file is gone', () => {
    const msg = guardPointerDrift(site, () => { throw new Error('ENOENT'); });
    expect(msg).toContain('test/unit/Example.Tests.ps1 is gone');
    expect(msg).toContain('tools/crawlers/csv/CSVCrawler.Transform.ps1');
  });
});
