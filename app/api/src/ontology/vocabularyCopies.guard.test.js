// Transitional guard net over the hand-kept copies of the closed vocabularies.
//
// Slice 1a (#1885) gave every closed list one editable JSON source. The copies
// that predate it are still hand-kept, so adding a value to a vocabulary can
// still leave one behind without anyone noticing — that is how WorkloadIdentity
// went missing from the orphan filter. #1887 converted the JavaScript ones (the
// wizards, the UI maps, the semantic lists, the assignment-type SQL) and #1888
// the PowerShell ones that could derive (the SQL crawler's principal and
// assignment lists, the load-test generator's assignment pool). What is left is
// the two deferred CSV copies plus the literals both slices ruled KEPT — the
// deliberate subsets, and the ValidateSets PowerShell needs as literals. For all
// of them this test fails once per copy that disagrees, each failure naming the
// file.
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
  // The floor is the count the inventory actually holds, so a silently dropped
  // entry fails here instead of shrinking the net: 11 after #1888 converted two
  // (the SQL crawler's principal list, the load-test generator's assignment
  // pool) and added three kept literals to the net (that generator's weighted
  // principal draw, and the SQL crawler's two connector subsets).
  it('reaches every copy it claims to guard', () => {
    expect(comparable.length).toBeGreaterThanOrEqual(11);
    for (const site of comparable) {
      expect(siteValues(site).values.length, label(site)).toBeGreaterThan(0);
    }
  });
});

// AC-8 of #1887, re-pinned by #1888: what adding a principal type now costs. The
// whole point of the slices is that a new type is ONE vocabulary entry — so this
// asserts the price rather than assuming it, against a stubbed vocabulary
// instead of editing the shipped JSON. Every JavaScript consumer derives, and so
// does the SQL crawler since #1888, so none of them appears here; the CSV
// crawler's copy does, by design, and must stay an `equality` entry rather than
// being reclassified to make this green.
describe('adding a principal type leaves exactly the CSV copy to fix', () => {
  const withTestType = [...vocabulary('principal-types'), 'TestRobot'];
  const principalSites = COPY_SITES.filter(s => s.vocabulary === 'principal-types'
    && (s.classification === 'equality' || s.classification === 'subset'));

  const complaints = () => principalSites
    .map(site => [site.file, driftOf(site, siteValues(site), withTestType)])
    .filter(([, message]) => message !== null);

  it('names only the one list the deferred CSV work still owns', () => {
    expect(complaints().map(([file]) => file).sort()).toEqual([
      'tools/crawlers/csv/CSVCrawler.Transform.ps1',
    ]);
  });

  it('says what to add, so the failure is actionable on its own', () => {
    for (const [file, message] of complaints()) {
      expect(message, file).toContain('missing [TestRobot]');
    }
  });

  // The deliberate subsets must NOT complain: a narrower list is still contained
  // in the widened vocabulary, so a new type costs them nothing.
  it('leaves the deliberate subsets alone', () => {
    const subsets = principalSites.filter(s => s.classification === 'subset');
    expect(subsets.length).toBeGreaterThan(0);
    for (const site of subsets) {
      expect(driftOf(site, siteValues(site), withTestType), label(site)).toBeNull();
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
    const doubleQuoted = { ...site, anchor: /const PRINCIPAL_TYPE_OPTIONS\s*=\s*\[([^\]]*)\]/ };
    const found = siteValues(doubleQuoted, () => 'const PRINCIPAL_TYPE_OPTIONS = ["User", "MachineAccount"];\n');
    expect(found.values).toEqual(['User', 'MachineAccount']);
  });

  it('names the file when the anchor matches but holds no values', () => {
    const empty = { ...site, anchor: /(.*)/, file: 'tools/crawlers/example.ps1' };
    expect(() => siteValues(empty, () => '\n')).toThrow(/tools\/crawlers\/example\.ps1:1: could not parse/);
    expect(() => siteValues(empty, () => '\n')).toThrow(/holds no readable values/);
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
