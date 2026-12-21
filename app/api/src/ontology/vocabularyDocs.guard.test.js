// Doc-table guards for the closed vocabularies (D10).
//
// The developer guides spell the closed value lists out in prose and Markdown
// tables, because that is what a crawler author reads before writing a line of
// code. A table that disagrees with tools/crawlers/shared/vocabularies/ teaches
// the wrong values — the root guide listed seven principal types for months
// while the model had eight, and named two principal-relationship types while
// the CHECK admitted three.
//
// These lists stay hand-written by design (no generated doc sections in this
// slice); what changes is that drift now fails CI, naming the doc file and the
// value to add or remove.

import { describe, it, expect } from 'vitest';
import { vocabulary, VOCABULARY_NAMES } from '../ingest/vocabularies.js';
import { DOC_SITES, siteValues, driftOf } from './vocabularyCopies.js';

const label = site => `${site.file} — ${site.what}`;
const compared = DOC_SITES.filter(s => s.classification !== 'no-vocabulary');
const pending = DOC_SITES.filter(s => s.classification === 'no-vocabulary');

describe('the documentation lists agree with the vocabulary', () => {
  it('guards the four documented lists', () => {
    expect(DOC_SITES).toHaveLength(4);
    expect(compared.length).toBe(3);
  });

  // One assertion per doc list, so a failure names exactly one file.
  it.each(compared.map(s => [label(s), s]))('%s', (_name, site) => {
    const found = siteValues(site);
    expect(driftOf(site, found, vocabulary(site.vocabulary))).toBeNull();
  });

  // The tables are the thing a crawler author copies from, so prove the parse
  // really read them rather than matching an empty cell somewhere.
  it.each(compared.map(s => [label(s), s]))('%s — is really read', (_name, site) => {
    expect(siteValues(site).values).toEqual(vocabulary(site.vocabulary));
  });
});

describe('a documented list with no vocabulary yet', () => {
  // P1: Identities.identityType has no column, no JSON file and no ia: term, so
  // there is nothing to compare its table against. It is listed instead of
  // skipped, and this test turns red the moment a vocabulary appears so the
  // entry is reclassified rather than left as a blind spot.
  it.each(pending.map(s => [label(s), s]))('%s is still unguardable, and says so', (_name, site) => {
    expect(VOCABULARY_NAMES,
      `"${site.vocabulary}" now exists — reclassify ${site.file} (${site.what}) as an equality entry in src/ontology/vocabularyCopies.js`,
    ).not.toContain(site.vocabulary);
    // Still parseable, so the day it becomes comparable it compares something.
    expect(siteValues(site).values.length, label(site)).toBeGreaterThan(0);
  });
});

describe('a doc list that cannot be parsed fails loudly', () => {
  const table = compared.find(s => s.tokens === 'tableRows');
  const prose = compared.find(s => s.tokens === 'backticked');

  it('names the doc file when the section is gone', () => {
    expect(() => siteValues(table, () => '# A guide with no type table\n')).toThrow(new RegExp(`${table.file}: could not parse`));
  });

  it('names the doc file when the bullet was reworded past the anchor', () => {
    expect(() => siteValues(prose, () => '- **Principals** — accounts\n')).toThrow(/could not parse/);
  });

  it('reports a removed table row as drift rather than a parse failure', () => {
    const head = '**`Principals.principalType`** — use these:\n\n| Value | Description |\n|---|---|\n';
    const rows = vocabulary('principal-types').slice(0, -1).map(v => `| \`${v}\` | x |\n`).join('');
    const found = siteValues(table, () => `${head}${rows}\n`);
    const msg = driftOf(table, found, vocabulary('principal-types'));
    expect(msg).toContain(table.file);
    expect(msg).toContain(`missing [${vocabulary('principal-types').at(-1)}]`);
  });

  it('reports a value the vocabulary does not list', () => {
    const body = '- **PrincipalRelationships** — Account-to-account links with `relationshipType` ∈ {`Owner`, `Sponsor`, `Mirrors`}: x\n';
    const site = DOC_SITES.find(s => s.vocabulary === 'principal-relationship-types');
    const msg = driftOf(site, siteValues(site, () => body), vocabulary('principal-relationship-types'));
    expect(msg).toContain('CLAUDE.md');
    expect(msg).toContain('holds unknown [Mirrors]');
    expect(msg).toContain('missing [SyncedFrom]');
  });
});
