// Guard: the monthly security review's publish step (cli.js publish) adds its
// row to the table under the marker on docs/security/index.md. If an edit to
// that page moves or drops the marker, the review would only fail at the end of
// a five-hour run. This catches it in the PR that makes the edit. The same goes
// for the mkdocs.yml nav entry the review page is listed under.
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../lib/repoRoot.js';
import { validateReport } from './findings.js';
import { ROWS_MARKER, updateIndex, updateNav } from './publicPage.js';
import { report } from './__mocks__/sampleReport.js';

describe('docs/security/index.md', () => {
  const index = readFileSync(join(repoRoot(), 'docs', 'security', 'index.md'), 'utf8');

  it('has exactly one monthly-review marker, right above a table', () => {
    expect(index.split(ROWS_MARKER)).toHaveLength(2);
    const updated = updateIndex(index, validateReport(report([])).report);
    expect(updated).toContain('[Review, December 2026](review-2026-12.md)');
  });
});

describe('mkdocs.yml', () => {
  const mkdocs = readFileSync(join(repoRoot(), 'mkdocs.yml'), 'utf8');

  it('still has the nav entry the review links its page under', () => {
    const updated = updateNav(mkdocs, validateReport(report([])).report);
    expect(updated).toMatch(/\n {6,}- Security Review \(December 2026\): security\/review-2026-12\.md\n/);
  });
});
