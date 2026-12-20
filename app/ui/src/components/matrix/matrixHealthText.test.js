import { describe, it, expect } from 'vitest';
import {
  checkSummary, hasProblem, healthBadgeClass, healthDetail, healthLabel, healthRank, tooLargeDefaultNote,
} from './matrixHealthText';

const row = (status, health = {}, extra = {}) => ({
  name: 'M', filter: { rowType: 'principal' },
  health: { status, problems: [], subjectCount: 5, resourceCount: 7, checkedAt: '2026-12-01T10:00:00Z', ...health },
  ...extra,
});

describe('healthLabel / healthRank / hasProblem', () => {
  it('gives each status its own word', () => {
    expect(['broken', 'empty', 'unchecked', 'ok'].map(s => healthLabel(row(s)))).toEqual(['Broken', 'Empty', 'Not checked', 'Works']);
  });

  it('ranks what needs attention first', () => {
    const ranks = ['ok', 'unchecked', 'empty', 'broken'].map(s => healthRank(row(s)));
    expect(ranks).toEqual([3, 2, 1, 0]);
  });

  it('counts broken and empty as problems, and nothing else', () => {
    expect(['broken', 'empty', 'unchecked', 'ok'].map(s => hasProblem(row(s)))).toEqual([true, true, false, false]);
  });

  it('reads a row without health, or with a status it does not know, as not checked — never as working', () => {
    for (const odd of [{ name: 'M' }, row('brand-new-status'), null, undefined]) {
      expect(healthLabel(odd)).toBe('Not checked');
      expect(hasProblem(odd)).toBe(false);
    }
  });

  it('colours each status differently, from the theme-aware status tokens', () => {
    const classes = ['broken', 'empty', 'unchecked', 'ok'].map(s => healthBadgeClass(row(s)));
    expect(new Set(classes).size).toBe(4);
    for (const c of classes) expect(c).not.toMatch(/dark:|-\d{2,3}\b/);
    expect(healthBadgeClass(row('broken'))).toContain('text-danger');
    expect(healthBadgeClass(row('empty'))).toContain('text-warning');
    expect(healthBadgeClass(row('ok'))).toContain('text-success');
  });
});

describe('healthDetail', () => {
  it('says what a working matrix matches, and when that was checked', () => {
    expect(healthDetail(row('ok'), '3h ago')).toBe('Matches 5 users and 7 resources · checked 3h ago');
  });

  it('counts identities for an identity matrix, and gets the singulars right', () => {
    const one = row('ok', { subjectCount: 1, resourceCount: 1 }, { filter: { rowType: 'identity' } });
    expect(healthDetail(one, '1d ago')).toBe('Matches 1 identity and 1 resource · checked 1d ago');
    const many = row('ok', { subjectCount: 2 }, { filter: { rowType: 'identity' } });
    expect(healthDetail(many, '1d ago')).toBe('Matches 2 identities and 7 resources · checked 1d ago');
    expect(healthDetail(row('ok', { subjectCount: 1 }), '1d ago')).toBe('Matches 1 user and 7 resources · checked 1d ago');
  });

  it('shows the zero that makes a matrix empty', () => {
    expect(healthDetail(row('empty', { subjectCount: 0 }), '2m ago')).toBe('Matches 0 users and 7 resources · checked 2m ago');
  });

  it('lists what a broken matrix could not resolve, as sentences', () => {
    const broken = row('broken', { problems: ['context abc not found — dropped', 'the context it sorts by no longer exists'] });
    expect(healthDetail(broken, '2m ago')).toBe('Context abc not found — dropped. The context it sorts by no longer exists');
  });

  it('promises nothing about a matrix that was not checked', () => {
    expect(healthDetail(row('unchecked', { subjectCount: null, resourceCount: null, checkedAt: null }), 'never'))
      .toBe('Not checked since it was last saved');
  });

  it('leaves matches out when the check could not count them', () => {
    expect(healthDetail(row('ok', { subjectCount: null, resourceCount: null }), '5m ago')).toBe('Checked 5m ago');
    expect(healthDetail(row('ok', { resourceCount: null }), '5m ago')).toBe('Checked 5m ago');
  });

  it('falls back to users when the row carries no filter', () => {
    expect(healthDetail(row('ok', {}, { filter: undefined }), 'now')).toBe('Matches 5 users and 7 resources · checked now');
  });
});

describe('checkSummary', () => {
  it('says all work when nothing is wrong', () => {
    expect(checkSummary({ checked: 12, broken: 0, empty: 0 })).toBe('Checked 12 matrices: all work');
    expect(checkSummary({ checked: 1, broken: 0, empty: 0 })).toBe('Checked 1 matrix: all work');
  });

  it('names what is wrong, leaving out the kind there is none of', () => {
    expect(checkSummary({ checked: 12, broken: 2, empty: 1 })).toBe('Checked 12 matrices: 2 broken, 1 empty');
    expect(checkSummary({ checked: 12, broken: 2, empty: 0 })).toBe('Checked 12 matrices: 2 broken');
    expect(checkSummary({ checked: 12, broken: 0, empty: 3 })).toBe('Checked 12 matrices: 3 empty');
  });

  it('does not claim anything works when there was nothing to check', () => {
    expect(checkSummary({ checked: 0, broken: 0, empty: 0 })).toBe('Checked 0 matrices');
    expect(checkSummary()).toBe('Checked 0 matrices');
  });
});

describe('tooLargeDefaultNote', () => {
  const big = { tooLargeToOpen: true, subjectCount: 4956, resourceCount: 5386 };

  it('explains why the default did not open, with its size', () => {
    const rows = [row('ok', {}, { name: 'Other' }), row('ok', big, { name: 'All', isDefault: true })];
    expect(tooLargeDefaultNote(rows)).toBe(
      'The default matrix "All" was not opened automatically: it matches 4,956 users and 5,386 resources, '
      + 'too many to draw quickly. Open it from the list anyway, or narrow it down.',
    );
  });

  it('counts identities for an identity matrix', () => {
    const rows = [row('ok', big, { name: 'All', isDefault: true, filter: { rowType: 'identity' } })];
    expect(tooLargeDefaultNote(rows)).toContain('4,956 identities');
  });

  it('says nothing when the default opened, or a large matrix is not the default', () => {
    expect(tooLargeDefaultNote([row('ok', {}, { isDefault: true })])).toBeNull();
    expect(tooLargeDefaultNote([row('ok', big, { isDefault: false })])).toBeNull();
    expect(tooLargeDefaultNote([])).toBeNull();
    expect(tooLargeDefaultNote(undefined)).toBeNull();
  });
});
