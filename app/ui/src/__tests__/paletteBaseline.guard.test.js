// Guard that the style-debt baseline stays empty (#1906).
//
// `.ci/ui-palette-baseline.json` is the shrink-only list of files still
// carrying raw Tailwind palette classes or one-off arbitrary values. #1906
// migrated the last 316 of them onto the design tokens, so the list is now
// `{}` — and that is the whole point of the slice: a style change is one file
// because there is nowhere left that paints outside `index.css`.
//
// Nothing already in CI holds that. `tools/palette/ratchet.py` fails a file
// that GROWS past its entry, and `local/no-raw-palette` is switched off for
// every file the baseline lists — so re-adding an entry is the one move that
// quietly re-opens the debt and turns the lint rule off for that file at the
// same time. This test is the standing assertion that nobody does, and it runs
// as a Vitest unit test (un-path-filtered, on every PR) rather than inside the
// path-filtered e2e job, so it cannot be skipped by a PR that touches no UI.
//
// `hexFiles` is slice 6's half of the same list (colours written as values in
// JS rather than as classes). It is asserted empty whenever it is present, so
// the rule holds both before and after that slice lands.
//
// The fix for a failure here is the file, not the baseline: paint from the
// tokens in `app/ui/src/index.css`. See docs/contributing/style-guide.md.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const BASELINE = path.resolve(
  fileURLToPath(import.meta.url), '../../../../..', '.ci/ui-palette-baseline.json',
);

const SECTIONS = ['files', 'hexFiles'];

/**
 * The reasons a baseline document is not empty, one message per offending
 * entry, plus one for a document that cannot be read at all. An empty array is
 * the pass. Written as a function over a parsed document so the error paths can
 * be asserted against fabricated input rather than by committing debt back.
 *
 * @param {unknown} doc
 * @returns {string[]}
 */
export function emptinessFailures(doc) {
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    return ['.ci/ui-palette-baseline.json is not a JSON object — the gate cannot read it'];
  }
  // A section that is absent is fine (slice 6 adds `hexFiles`); a section that
  // is present must be an empty object, and anything else — a list, a string,
  // a number — is a shape this gate would otherwise read straight past.
  return SECTIONS.flatMap((section) => {
    const value = doc[section];
    if (value === undefined) return [];
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return [`"${section}" must be an object, not ${JSON.stringify(value)}`];
    }
    return Object.entries(value).map(([file, count]) => (
      `"${section}" still grandfathers ${file} (${count}). Paint it from the design tokens in `
      + 'app/ui/src/index.css instead of adding it back to the baseline.'
    ));
  });
}

describe('the raw-palette baseline stays empty', () => {
  const raw = readFileSync(BASELINE, 'utf8');
  const doc = JSON.parse(raw);

  it('is empty in the committed baseline', () => {
    expect(emptinessFailures(doc)).toEqual([]);
    // Not vacuous: the document really is the baseline, with its `files`
    // section present and empty rather than simply missing.
    expect(doc).toHaveProperty('files');
    expect(doc.files).toEqual({});
    // Slice 6 (#1905) has merged, so its hex-literal section must be there too:
    // dropping it would make the ratchet read "nothing grandfathered" and keep
    // passing, while this guard stopped watching it.
    expect(doc).toHaveProperty('hexFiles');
    expect(doc.hexFiles).toEqual({});
    expect(doc._comment).toContain('Raw-palette ratchet baseline');
  });

  it('still says, in the file itself, what to do instead of re-adding an entry', () => {
    // The gate is only as useful as the message the next person reads.
    expect(doc._comment).toMatch(/EMPTY/);
    expect(doc._comment).toContain('paletteBaseline.guard.test.js');
  });

  it('fails on a re-added files entry', () => {
    const [failure, ...rest] = emptinessFailures({ files: { 'app/ui/src/components/Thing.jsx': 3 } });
    expect(rest).toEqual([]);
    expect(failure).toContain('app/ui/src/components/Thing.jsx');
    expect(failure).toContain('(3)');
    expect(failure).toContain('index.css');
  });

  it('fails on a re-added hexFiles entry', () => {
    // Slice 6's half of the list; asserted whether or not the section exists yet.
    expect(emptinessFailures({ files: {}, hexFiles: { 'app/ui/src/utils/colors.js': 1 } }))
      .toEqual([expect.stringContaining('"hexFiles" still grandfathers app/ui/src/utils/colors.js (1)')]);
    expect(emptinessFailures({ files: {}, hexFiles: {} })).toEqual([]);
  });

  it('reports every offending entry, not just the first', () => {
    expect(emptinessFailures({ files: { 'a.jsx': 1, 'b.jsx': 2 }, hexFiles: { 'c.js': 3 } }))
      .toHaveLength(3);
  });

  it('fails on a baseline that is not a readable object', () => {
    for (const doc of [null, [], 'files: {}', 7]) {
      expect(emptinessFailures(doc), JSON.stringify(doc)).toEqual([expect.stringContaining('cannot read it')]);
    }
  });

  it('fails on a section of the wrong shape rather than reading past it', () => {
    expect(emptinessFailures({ files: [] })).toEqual([expect.stringContaining('must be an object')]);
    expect(emptinessFailures({ files: {}, hexFiles: 'none' })).toEqual([expect.stringContaining('must be an object')]);
  });

  it('fails when the baseline file itself is gone or renamed', () => {
    // The gate reads one committed path; moving it must break loudly rather
    // than leave an assertion that silently checks nothing.
    expect(() => readFileSync(`${BASELINE}.moved`, 'utf8')).toThrow(/ENOENT/);
    expect(BASELINE.endsWith('/.ci/ui-palette-baseline.json')).toBe(true);
    expect(raw.length).toBeGreaterThan(0);
  });
});
