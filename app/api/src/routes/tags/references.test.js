// routes/tags/references.js — which saved matrices, shares and report views name a tag.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/connection.js');
import { query } from '../../db/connection.js';
import { tagReferences, uuidsIn, REFERENCE_KINDS } from './references.js';

const TAG = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';
const UNUSED = '33333333-3333-3333-3333-333333333333';

const onSubject = (id) => ({ subject: { include: [{ kind: 'context', contextId: id }], exclude: [] } });
const onResourceExclude = (id) => ({ resource: { include: [], exclude: [{ kind: 'context', contextId: id }] } });

// The three reads, in the order the module issues them.
function stage({ matrices = [], shares = [], views = [] }) {
  query.mockResolvedValueOnce({ rows: matrices });
  query.mockResolvedValueOnce({ rows: shares });
  query.mockResolvedValueOnce({ rows: views });
}

beforeEach(() => query.mockReset());

describe('uuidsIn', () => {
  it('finds uuids at any depth, lower-cased, and nothing else', () => {
    const found = uuidsIn({ a: TAG.toUpperCase(), b: [{ c: OTHER }, 'text', 7, null], d: { e: 'not-a-uuid' } });
    expect([...found].sort()).toEqual([TAG, OTHER]);
    expect(uuidsIn(null).size).toBe(0);
  });
});

describe('tagReferences', () => {
  it('reads nothing when there are no tags', async () => {
    expect((await tagReferences([])).size).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });

  it('names the saved matrices, shares and report views that refer to a tag, sorted by name', async () => {
    stage({
      matrices: [
        { id: 'm2', name: 'Zebra', filter: onSubject(TAG) },
        { id: 'm1', name: 'Alpha', filter: onResourceExclude(TAG) },
        { id: 'm3', name: 'Elsewhere', filter: onSubject(OTHER) },
      ],
      shares: [{ id: 's1', name: 'Legacy share', filter: onSubject(TAG) }],
      views: [{ id: 'v1', name: 'My view', params: { contextIds: [TAG.toUpperCase()], pivot: 'x' } }],
    });
    const refs = await tagReferences([TAG, UNUSED]);
    expect(refs.get(TAG)).toEqual([
      { kind: 'matrix', id: 'm1', name: 'Alpha' },
      { kind: 'share', id: 's1', name: 'Legacy share' },
      { kind: 'reportView', id: 'v1', name: 'My view' },
      { kind: 'matrix', id: 'm2', name: 'Zebra' },
    ]);
    expect(refs.has(UNUSED)).toBe(false);
    expect(refs.has(OTHER)).toBe(false); // referenced, but not asked for
  });

  it('counts a matrix once even when it names the tag on both sides', async () => {
    stage({ matrices: [{ id: 'm1', name: 'Both', filter: { ...onSubject(TAG), ...onResourceExclude(TAG) } }] });
    expect((await tagReferences([TAG])).get(TAG)).toEqual([{ kind: 'matrix', id: 'm1', name: 'Both' }]);
  });

  it('matches a tag id whatever its case', async () => {
    stage({ matrices: [{ id: 'm1', name: 'M', filter: onSubject(TAG) }] });
    expect((await tagReferences([TAG.toUpperCase()])).get(TAG)).toHaveLength(1);
  });

  it('copes with a saved row that has no filter or params', async () => {
    stage({ matrices: [{ id: 'm1', name: 'Empty', filter: null }], views: [{ id: 'v1', name: 'Bare', params: null }] });
    expect((await tagReferences([TAG])).size).toBe(0);
  });

  it('reads saved matrices, only live shares that carry their own filter, and report views', async () => {
    stage({});
    await tagReferences([TAG]);
    const sqls = query.mock.calls.map(c => c[0]);
    expect(sqls[0]).toBe('SELECT id, "name", "filter" FROM "SavedMatrixFilters"');
    expect(sqls[1]).toContain('FROM "MatrixShares" WHERE "revokedAt" IS NULL AND "savedFilterId" IS NULL');
    expect(sqls[2]).toBe('SELECT id, "name", "params" FROM "ReportViews"');
    expect(REFERENCE_KINDS).toEqual(['matrix', 'share', 'reportView']);
  });
});
