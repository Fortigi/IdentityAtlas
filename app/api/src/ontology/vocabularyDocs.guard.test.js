// Guard — the hand-written type lists in the developer documentation say what
// the code enforces (#1886 D10, slice 1b of #1695).
//
// Three doc lists tell a developer which values exist, and all three were
// written by hand: the principalType table in tools/crawlers/CLAUDE.md (the one
// a crawler author reads before choosing a value), the Principals bullet in the
// repo-root CLAUDE.md, and the principal-relationship sentences in the same
// file. Two of them had drifted when this guard was written — the root bullet
// was missing MachineAccount and the relationship lines were missing
// SyncedFrom, both corrected in the PR that added this file.
//
// Documentation is not generated here (deliberately out of scope): a doc list
// may still be hand-written, it just may not disagree.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { repoRoot } from '../lib/repoRoot.js';
import { DOC_SITES, VOCABULARIES, checkSite, siteValues, siteName } from './vocabularyCopies.js';

const read = (file) => readFileSync(join(repoRoot(), file), 'utf8').replace(/\r\n/g, '\n');

describe('the documented type lists match the vocabulary', () => {
  for (const entry of DOC_SITES) {
    it(`${entry.file} — ${entry.extractor} for ${entry.vocabulary ?? 'no vocabulary'}`, () => {
      expect(checkSite(entry), checkSite(entry)).toBe('');
    });
  }

  it('covers the three ratified doc lists and nothing it cannot compare', () => {
    const guarded = DOC_SITES.filter(e => e.classification !== 'no-vocabulary').map(siteName);
    expect(guarded).toContain('tools/crawlers/CLAUDE.md (principalType, markdownTableColumn)');
    expect(guarded).toContain('CLAUDE.md (principalType, backtickedList)');
    expect(guarded).toContain('CLAUDE.md (principalRelationshipType, backtickedList)');
    expect(guarded).toContain('CLAUDE.md (principalRelationshipType, backtickedRun)');
  });
});

describe('the two lines this slice corrected', () => {
  it('the root Principals bullet lists exactly the vocabulary\'s principal types', () => {
    const entry = DOC_SITES.find(e => e.file === 'CLAUDE.md' && e.vocabulary === 'principalType');
    expect(siteValues(entry).values).toEqual(VOCABULARIES.principalType.values);
    expect(read('CLAUDE.md')).toContain('`SharedMailbox`, `MachineAccount`');
  });

  it('both root relationship lines name all three principal-relationship types', () => {
    for (const entry of DOC_SITES.filter(e => e.vocabulary === 'principalRelationshipType')) {
      expect([...siteValues(entry).values].sort(), siteName(entry))
        .toEqual([...VOCABULARIES.principalRelationshipType.values].sort());
    }
    // Both sentences, not just the one the probe quoted: the root file says it twice.
    expect(read('CLAUDE.md').match(/SyncedFrom/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});

describe('a removed or renamed table row fails, naming the doc file', () => {
  const table = DOC_SITES.find(e => e.extractor === 'markdownTableColumn' && e.vocabulary === 'principalType');

  it('reports the row a doc table dropped', () => {
    const withoutRow = read(table.file).replace(/^\| `MachineAccount` \|.*$\n/m, '');
    const failure = checkSite(table, () => withoutRow);
    expect(failure).toContain('tools/crawlers/CLAUDE.md');
    expect(failure).toContain('missing: MachineAccount');
  });

  it('reports a row naming a value the vocabulary does not have', () => {
    const renamed = read(table.file).replace('| `MachineAccount` |', '| `ComputerAccount` |');
    expect(checkSite(table, () => renamed)).toContain('not in the vocabulary: ComputerAccount');
  });

  it('reports a heading that moved, rather than skipping the table', () => {
    const moved = read(table.file).replace('**`Principals.principalType`**', '**Principal types**');
    expect(checkSite(table, () => moved)).toContain('could not parse');
  });
});

describe('the identityType table (P1)', () => {
  const entry = DOC_SITES.find(e => e.classification === 'no-vocabulary');

  it('is listed as unguarded rather than silently skipped, and says why', () => {
    expect(entry.file).toBe('tools/crawlers/CLAUDE.md');
    expect(entry.vocabulary).toBeNull();
    expect(entry.note).toMatch(/no identityType column/);
  });

  it('still has to parse, so the table cannot vanish unnoticed', () => {
    expect(siteValues(entry).values).toEqual(['Person', 'ServiceAccount', 'MachineAccount']);
    expect(checkSite(entry, () => '# no identityType section here')).toContain('could not parse');
  });

  it('has no vocabulary to compare against yet — the reason it is not guarded', () => {
    expect(Object.keys(VOCABULARIES)).not.toContain('identityType');
  });
});
