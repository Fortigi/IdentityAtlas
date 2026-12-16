import { describe, it, expect } from 'vitest';
import { DEFAULT_SORT, EMPTY_FILTER, matrixFilterFingerprint, normalizeMatrixFilter, matrixHrefForContext,
  matrixHrefForResourceContext, matrixHrefForUnit } from './matrixFilter';

describe('normalizeMatrixFilter', () => {
  it('returns the empty filter shape for null / undefined / non-objects', () => {
    for (const input of [null, undefined, 'nonsense', 42]) {
      expect(normalizeMatrixFilter(input)).toEqual(EMPTY_FILTER);
    }
  });

  it('fills in every missing field of a partial filter', () => {
    // The shape the demo dataset seeds as the org-wide default matrix.
    const partial = {
      rowType: 'principal',
      orientation: 'rows-as-resources',
      subject: { include: [], exclude: [] },
      resource: { include: [], exclude: [] },
    };
    const out = normalizeMatrixFilter(partial);
    expect(out).toEqual(EMPTY_FILTER);
    expect(out.sortAttributes).toEqual(DEFAULT_SORT);
    expect(out.foldOnLoad).toBe('auto');
  });

  it('keeps the values a complete filter already carries', () => {
    const full = {
      rowType: 'identity',
      orientation: 'rows-as-subjects',
      subject:  { include: [{ kind: 'attribute', field: 'department', values: ['HR'] }], exclude: [] },
      resource: { include: [], exclude: [{ kind: 'attribute', field: 'resourceType', values: ['Group'] }] },
      includeBusinessRoles: true,
      includeInheritedAccess: true,
      includeGrantingGroups: true,
      includeGrantedResources: true,
      rollup: 'department',
      rollupContent: 'roles-only',
      rollupMetric: 'percent',
      rollupKind: 'context',
      rollupContextId: 'ctx-1',
      rollupPath: ['a', 'b'],
      rollupExpanded: ['node-1'],
      rollupCollapsed: ['tuple-1'],
      rollupLevel: 2,
      foldAttributes: true,
      sortAttributes: [{ attribute: 'jobTitle', dir: 'desc' }],
      sortHierarchy: { contextId: 'ctx-2' },
      foldOnLoad: true,
      showTrends: true,
      resourceColumns: ['ext.owner', 'systemId'],
      resourceSort: [{ attribute: 'contexts', dir: 'desc' }],
    };
    expect(normalizeMatrixFilter(full)).toEqual(full);
  });

  it('drops unusable resource columns and sort levels, and caps both', () => {
    const out = normalizeMatrixFilter({
      resourceColumns: ['a', '', 3, 'b', ...Array.from({ length: 30 }, (_, i) => `c${i}`)],
      resourceSort: [{ attribute: 'x' }, { attribute: '' }, null, { attribute: 'y' }, { attribute: 'z' }, { attribute: 'w' }],
    });
    expect(out.resourceColumns).toHaveLength(30);
    expect(out.resourceColumns.slice(0, 3)).toEqual(['a', 'b', 'c0']);
    expect(out.resourceColumns.at(-1)).toBe('c27');
    expect(out.resourceSort.map(r => r.attribute)).toEqual(['x', 'y', 'z']);
    expect(normalizeMatrixFilter({ resourceColumns: 'a' }).resourceColumns).toEqual([]);
  });

  it('falls back to defaults for wrongly-typed or unknown values', () => {
    const out = normalizeMatrixFilter({
      rowType: 'group',
      orientation: 'diagonal',
      subject: 'nope',
      resource: { include: 'nope', exclude: null },
      includeBusinessRoles: 'yes',   // not a real boolean → off
      includeInheritedAccess: 1,     // not a real boolean → off
      includeGrantingGroups: 'true', // not a real boolean → off
      includeGrantedResources: 1,    // not a real boolean → off
      rollup: 42,
      rollupContent: 'everything',
      rollupMetric: 'ratio',
      rollupKind: 'magic',
      rollupContextId: '',
      rollupPath: 'a,b',
      rollupExpanded: 'node-1',
      rollupCollapsed: null,
      rollupLevel: '2',              // a numeric string is not a level → no cap
      foldAttributes: 'yes',
      sortAttributes: [],
      sortHierarchy: { contextId: 7 },
      foldOnLoad: 'sometimes',
      showTrends: 'yes',             // not a real boolean → panel stays off
    });
    expect(out).toEqual({ ...EMPTY_FILTER, foldAttributes: true });
    expect(out.subject).toEqual({ include: [], exclude: [] });
    expect(out.resource).toEqual({ include: [], exclude: [] });
  });

  it('treats includeBusinessRoles strictly, like the API does', () => {
    // The flag travels to /matrix/data, where parseFilter accepts only a real
    // `true`. Coercing a JSONB round-trip's 'true' here would tick the wizard's
    // checkbox while the server kept hiding the rows.
    expect(normalizeMatrixFilter({ includeBusinessRoles: true }).includeBusinessRoles).toBe(true);
    expect(normalizeMatrixFilter({ includeBusinessRoles: 'true' }).includeBusinessRoles).toBe(false);
    expect(normalizeMatrixFilter({}).includeBusinessRoles).toBe(false);
  });

  it('keeps includeInheritedAccess through an adjust, strictly (#1202)', () => {
    // The wizard's More options checkbox. Dropped by the normaliser, a matrix
    // saved with it on reopened in the wizard with the box unticked, and the
    // next save wrote it off.
    expect(normalizeMatrixFilter({ includeInheritedAccess: true }).includeInheritedAccess).toBe(true);
    expect(normalizeMatrixFilter({ includeInheritedAccess: 'true' }).includeInheritedAccess).toBe(false);
    expect(normalizeMatrixFilter({}).includeInheritedAccess).toBe(false);
  });

  it('keeps each related-access direction through an adjust, independently', () => {
    // Dropped here, a matrix saved with the option reopened with the box
    // unticked and the next save wrote it off (the #1202 trap above).
    const up = normalizeMatrixFilter({ includeGrantingGroups: true });
    expect([up.includeGrantingGroups, up.includeGrantedResources]).toEqual([true, false]);
    const down = normalizeMatrixFilter({ includeGrantedResources: true });
    expect([down.includeGrantingGroups, down.includeGrantedResources]).toEqual([false, true]);
  });

  it('counts a related-access change as a different matrix', () => {
    const base = matrixFilterFingerprint({ rowType: 'principal' });
    expect(matrixFilterFingerprint({ rowType: 'principal', includeGrantingGroups: true })).not.toBe(base);
    expect(matrixFilterFingerprint({ rowType: 'principal', includeGrantedResources: true })).not.toBe(base);
  });

  it('leaves the trends panel off unless the matrix asked for it (#1202)', () => {
    // The scope-statistics panel is opt-in per matrix. Every filter that
    // predates the flag — every saved matrix, every shared link, the seeded
    // org default — must open WITHOUT it, so a truthy-but-not-true value
    // cannot switch it on either.
    expect(normalizeMatrixFilter({}).showTrends).toBe(false);
    expect(normalizeMatrixFilter({ showTrends: 'true' }).showTrends).toBe(false);
    expect(normalizeMatrixFilter({ showTrends: 1 }).showTrends).toBe(false);
    expect(normalizeMatrixFilter({ showTrends: true }).showTrends).toBe(true);
    expect(EMPTY_FILTER.showTrends).toBe(false);
  });

  it('caps sortAttributes at six levels', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ attribute: `attr${i}`, dir: 'asc' }));
    expect(normalizeMatrixFilter({ sortAttributes: many }).sortAttributes).toHaveLength(6);
  });

  it('deep-copies the source so wizard edits cannot mutate the applied filter', () => {
    const source = {
      subject: { include: [{ kind: 'attribute', field: 'department', values: ['HR'] }], exclude: [] },
      resource: { include: [], exclude: [] },
      sortAttributes: [{ attribute: 'city', dir: 'asc' }],
      rollupPath: ['a'],
    };
    const out = normalizeMatrixFilter(source);
    out.subject.include[0].values.push('Sales');
    out.sortAttributes[0].dir = 'desc';
    out.rollupPath.push('b');
    expect(source.subject.include[0].values).toEqual(['HR']);
    expect(source.sortAttributes[0].dir).toBe('asc');
    expect(source.rollupPath).toEqual(['a']);
  });

  it('does not share the DEFAULT_SORT array between normalised filters', () => {
    const a = normalizeMatrixFilter(null);
    const b = normalizeMatrixFilter(null);
    a.sortAttributes[0].attribute = 'city';
    expect(b.sortAttributes).toEqual(DEFAULT_SORT);
    expect(DEFAULT_SORT[0].attribute).toBe('department');
  });

  it('defaults to department ASCENDING, stated as a literal', () => {
    // `toEqual(DEFAULT_SORT)` above compares the constant to itself: change the
    // direction and both sides change together, so it cannot pin one. The
    // attribute is pinned on the line above; the direction was not, and a
    // matrix that opens sorted the wrong way round is a visible difference.
    expect(DEFAULT_SORT).toEqual([{ attribute: 'department', dir: 'asc' }]);
    expect(normalizeMatrixFilter(null).sortAttributes).toEqual([{ attribute: 'department', dir: 'asc' }]);
  });

  it('accepts every documented rollupContent value', () => {
    // The allowed-value list IS the contract — a value dropped from it doesn't
    // error, it silently reverts the roll-up to 'resources-and-roles'. Only
    // 'roles-only' was covered, so removing either of the other two showed up
    // nowhere.
    for (const value of ['resources-and-roles', 'resources-only', 'roles-only']) {
      expect(normalizeMatrixFilter({ rollupContent: value }).rollupContent).toBe(value);
    }
  });

  it('accepts a whole-number fold level and refuses everything else', () => {
    // rollupLevel caps how many attribute levels the layered fold shows. The
    // failure mode of a lenient reader is the worst possible one: a bad value
    // that survives as 0 or NaN caps the axis at nothing and the analyst is
    // left with one column, so anything that is not a whole number ≥ 1 must
    // come back as null ("no cap"), never as the value itself.
    expect(normalizeMatrixFilter({ rollupLevel: 1 }).rollupLevel).toBe(1);
    expect(normalizeMatrixFilter({ rollupLevel: 3 }).rollupLevel).toBe(3);
    expect(normalizeMatrixFilter({ rollupLevel: 99 }).rollupLevel).toBe(6); // capped at the 6 sort levels
    for (const bad of [0, -1, 2.5, '2', NaN, null, undefined, true, [2]]) {
      expect(normalizeMatrixFilter({ rollupLevel: bad }).rollupLevel).toBeNull();
    }
    expect(EMPTY_FILTER.rollupLevel).toBeNull();
  });

  it('keeps foldOnLoad: false — "never fold" is not the same as "auto"', () => {
    // 'auto' folds a large matrix; false is the analyst forcing it not to.
    // Collapsing false into the default silently re-folds their view on load.
    expect(normalizeMatrixFilter({ foldOnLoad: false }).foldOnLoad).toBe(false);
    expect(normalizeMatrixFilter({ foldOnLoad: true }).foldOnLoad).toBe(true);
    expect(normalizeMatrixFilter({ foldOnLoad: 'auto' }).foldOnLoad).toBe('auto');
  });
});

describe('matrixFilterFingerprint', () => {
  // What test/demo-dataset/Ingest-DemoDataset.ps1 stores as the org-wide default.
  const seeded = {
    rowType: 'principal',
    orientation: 'rows-as-resources',
    subject: { include: [], exclude: [] },
    resource: { include: [], exclude: [] },
  };

  it('is null for a missing filter', () => {
    for (const input of [null, undefined, 'nonsense']) {
      expect(matrixFilterFingerprint(input)).toBeNull();
    }
  });

  it('matches a stored partial filter to the full one the wizard applies', () => {
    // Adjusting the seeded default without changing anything applies the
    // normalised shape — still the same matrix, so it keeps its saved name.
    expect(matrixFilterFingerprint(normalizeMatrixFilter(seeded)))
      .toBe(matrixFilterFingerprint(seeded));
  });

  it('ignores key order and the managed-state toggle saved alongside the filter', () => {
    const reordered = {
      resource: { exclude: [], include: [] },
      subject: { exclude: [], include: [] },
      orientation: 'rows-as-resources',
      rowType: 'principal',
      managed: 'governed',
    };
    expect(matrixFilterFingerprint(reordered)).toBe(matrixFilterFingerprint(seeded));
  });

  it('ignores view state — folding and drilling do not make it another matrix', () => {
    const drilled = {
      ...seeded,
      rollupExpanded: ['node-1'],
      rollupCollapsed: ['tuple-1'],
      rollupPath: ['node-1', 'node-2'],
      rollupLevel: 2,
      foldAttributes: true,
    };
    expect(matrixFilterFingerprint(drilled)).toBe(matrixFilterFingerprint(seeded));
    // …and each key on its own, so a fingerprint that stopped ignoring exactly
    // one of them can't hide behind the others.
    expect(matrixFilterFingerprint({ ...seeded, rollupLevel: 2 })).toBe(matrixFilterFingerprint(seeded));
  });

  it('separates matrices that really differ', () => {
    const base = matrixFilterFingerprint(seeded);
    expect(matrixFilterFingerprint({ ...seeded, rowType: 'identity' })).not.toBe(base);
    expect(matrixFilterFingerprint({ ...seeded, orientation: 'rows-as-subjects' })).not.toBe(base);
    expect(matrixFilterFingerprint({ ...seeded, rollup: 'department' })).not.toBe(base);
    expect(matrixFilterFingerprint({ ...seeded, foldOnLoad: true })).not.toBe(base);
    // Row visibility is part of which matrix this is, not where you are in it —
    // so a saved matrix that shows business-role rows keeps its own identity.
    expect(matrixFilterFingerprint({ ...seeded, includeBusinessRoles: true })).not.toBe(base);
    expect(matrixFilterFingerprint({
      ...seeded, sortAttributes: [{ attribute: 'jobTitle', dir: 'asc' }],
    })).not.toBe(base);
    expect(matrixFilterFingerprint({
      ...seeded, subject: { include: [{ kind: 'attribute', field: 'department', values: ['HR'] }], exclude: [] },
    })).not.toBe(base);
  });

  it('ignores key order INSIDE a condition, not just at the top level', () => {
    // The normaliser rebuilds the TOP-level keys in a fixed order, so the
    // existing key-order test passes even without the sort in `canonical`.
    // Conditions are different: they are deep-copied exactly as they arrive,
    // and a filter that went to Postgres as JSONB and came back can return
    // them with the keys in another order. Unsorted, that is a different
    // fingerprint — the matrix stops matching the saved row it came from, and
    // the summary bar relabels it "Not saved", which is the bug this function
    // was written to fix.
    const a = { ...seeded, subject: { include: [{ kind: 'attribute', field: 'department', values: ['HR'] }], exclude: [] } };
    const b = { ...seeded, subject: { include: [{ values: ['HR'], field: 'department', kind: 'attribute' }], exclude: [] } };
    expect(matrixFilterFingerprint(a)).toBe(matrixFilterFingerprint(b));
    // ...and it is still a different matrix from the unfiltered one, so the
    // assertion above can't be satisfied by fingerprinting everything alike.
    expect(matrixFilterFingerprint(a)).not.toBe(matrixFilterFingerprint(seeded));
  });

  it('keeps condition order significant', () => {
    const hr = { kind: 'attribute', field: 'department', values: ['HR'] };
    const it_ = { kind: 'attribute', field: 'department', values: ['IT'] };
    expect(matrixFilterFingerprint({ ...seeded, subject: { include: [hr, it_], exclude: [] } }))
      .not.toBe(matrixFilterFingerprint({ ...seeded, subject: { include: [it_, hr], exclude: [] } }));
  });
});

describe('matrixHrefForContext', () => {
  // Read the link back the way App.jsx does: decode the hash, split off the
  // page, parse the filter param.
  function parse(href) {
    expect(href.startsWith('#matrix?')).toBe(true);
    const raw = decodeURIComponent(href.slice(1));
    return JSON.parse(new URLSearchParams(raw.slice(raw.indexOf('?') + 1)).get('filter'));
  }
  const cond = (id) => ({ kind: 'context', contextId: id, includeChildren: true });

  it('filters the subjects on an account context, rows as accounts', () => {
    expect(parse(matrixHrefForContext({ id: 'c-acc', targetType: 'Principal' }))).toEqual({
      rowType: 'principal',
      subject: { include: [cond('c-acc')], exclude: [] },
      resource: { include: [], exclude: [] },
    });
  });

  it('filters the subjects on a people context and switches the rows to identities', () => {
    const f = parse(matrixHrefForContext({ id: 'c-ppl', targetType: 'Identity' }));
    expect(f.rowType).toBe('identity');
    expect(f.subject.include).toEqual([cond('c-ppl')]);
    expect(f.resource.include).toEqual([]);
  });

  it('filters the resources on a resource or system context', () => {
    for (const targetType of ['Resource', 'System']) {
      const f = parse(matrixHrefForContext({ id: 'c-res', targetType }));
      expect(f.rowType).toBe('principal');
      expect(f.resource.include).toEqual([cond('c-res')]);
      expect(f.subject.include).toEqual([]);
    }
  });

  it('survives the normaliser unchanged on the fields it sets', () => {
    const f = normalizeMatrixFilter(parse(matrixHrefForContext({ id: 'c-acc', targetType: 'Principal' })));
    expect(f.subject.include).toEqual([cond('c-acc')]);
  });
});

describe('matrixHrefForResourceContext / matrixHrefForUnit', () => {
  function parse(href) {
    const raw = decodeURIComponent(href.slice(1));
    return JSON.parse(new URLSearchParams(raw.slice(raw.indexOf('?') + 1)).get('filter'));
  }
  const cond = (id) => ({ kind: 'context', contextId: id, includeChildren: true });

  it('puts an application\'s resources on the columns and leaves the holders unfiltered as rows', () => {
    expect(parse(matrixHrefForResourceContext({ id: 'c-app', targetType: 'Resource' }))).toEqual({
      rowType: 'principal',
      orientation: 'rows-as-subjects',
      subject: { include: [], exclude: [] },
      resource: { include: [cond('c-app')], exclude: [] },
    });
  });

  it('keeps the rotation through the normaliser, so the matrix opens with resources as columns', () => {
    const f = normalizeMatrixFilter(parse(matrixHrefForResourceContext({ id: 'c-app' })));
    expect(f.orientation).toBe('rows-as-subjects');
    expect(f.resource.include).toEqual([cond('c-app')]);
  });

  it('opens a resource or system unit by its resources, rotated', () => {
    for (const targetType of ['Resource', 'System']) {
      const f = parse(matrixHrefForUnit({ id: 'c-res', targetType }));
      expect(f.orientation, targetType).toBe('rows-as-subjects');
      expect(f.resource.include).toEqual([cond('c-res')]);
    }
  });

  it('opens a unit of accounts or people by its members, the default way round', () => {
    expect(matrixHrefForUnit({ id: 'c-acc', targetType: 'Principal' }))
      .toBe(matrixHrefForContext({ id: 'c-acc', targetType: 'Principal' }));
    const f = parse(matrixHrefForUnit({ id: 'c-ppl', targetType: 'Identity' }));
    expect(f.orientation).toBeUndefined();
    expect(f.rowType).toBe('identity');
    expect(f.subject.include).toEqual([cond('c-ppl')]);
  });
});
