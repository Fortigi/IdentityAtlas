import { describe, it, expect } from 'vitest';
import {
  usedColumns, withRole, toggleAttribute, addMemberColumn, updateMember, removeMember, mappingProblems,
  treesOf, aiSuggested, countsLine, membersLine, stepFooter, UPLOAD_STEPS, KIND_OPTIONS,
  withFindResources, resourcesLine, holdersLine, canAnswerFor, RESPONSIBILITY_OPTIONS,
} from './uploadMapping.helpers';

const COLUMNS = ['Naam', 'Code', 'Eigenaar', 'Leden', 'Sector', 'Regio'];
const base = {
  template: 'OrganizationalUnit', listName: 'Klanten', nameColumn: 'Naam', keyColumn: 'Code',
  ownerColumn: null, responsibleColumn: null, parentColumn: null,
  memberColumns: [{ column: 'Leden', kind: 'Principal', shape: 'list' }], attributeColumns: ['Eigenaar', 'Sector'],
};

describe('editing the mapping', () => {
  it('usedColumns: the role and member columns, not the attributes', () => {
    expect([...usedColumns(base)].sort()).toEqual(['Code', 'Leden', 'Naam']);
  });

  it('a column chosen as a role stops being an attribute; clearing a role keeps the attributes', () => {
    const owned = withRole(base, 'ownerColumn', 'Eigenaar');
    expect(owned.ownerColumn).toBe('Eigenaar');
    expect(owned.attributeColumns).toEqual(['Sector']);
    const cleared = withRole(owned, 'ownerColumn', '');
    expect(cleared.ownerColumn).toBeNull();
    expect(cleared.attributeColumns).toEqual(['Sector']);
  });

  it('toggles an attribute on and off', () => {
    expect(toggleAttribute(base, 'Regio').attributeColumns).toEqual(['Eigenaar', 'Sector', 'Regio']);
    expect(toggleAttribute(base, 'Sector').attributeColumns).toEqual(['Eigenaar']);
  });

  it('adds a member column on the first column nothing uses, preferring one that is not an attribute', () => {
    expect(addMemberColumn(base, COLUMNS).memberColumns.at(-1)).toEqual({ column: 'Regio', kind: 'Principal', shape: 'list' });
    const allAttrs = { ...base, attributeColumns: ['Eigenaar', 'Sector', 'Regio'] };
    const next = addMemberColumn(allAttrs, COLUMNS);
    expect(next.memberColumns.at(-1).column).toBe('Eigenaar');
    expect(next.attributeColumns).toEqual(['Sector', 'Regio']);
  });

  it('adding when every column is used changes nothing', () => {
    const full = { ...base, memberColumns: [{ column: 'Leden', kind: 'Principal' }], nameColumn: 'Naam', keyColumn: 'Code' };
    expect(addMemberColumn(full, ['Naam', 'Code', 'Leden'])).toBe(full);
  });

  it('updates one member row, and a column moved into it leaves the attributes', () => {
    const next = updateMember(base, 0, { column: 'Sector', kind: 'Resource' });
    expect(next.memberColumns).toEqual([{ column: 'Sector', kind: 'Resource', shape: 'list', responsibility: null }]);
    expect(next.attributeColumns).toEqual(['Eigenaar']);
    expect(updateMember(base, 0, { shape: 'long' }).attributeColumns).toEqual(['Eigenaar', 'Sector']);
  });

  it('removes one member row', () => {
    const two = { ...base, memberColumns: [...base.memberColumns, { column: 'Regio', kind: 'Resource', shape: 'list' }] };
    expect(removeMember(two, 0).memberColumns).toEqual([{ column: 'Regio', kind: 'Resource', shape: 'list' }]);
  });
});

describe('mappingProblems / treesOf', () => {
  it('a good mapping has none', () => {
    expect(mappingProblems(base)).toEqual([]);
  });

  it('needs a list name and a name column, and at most two kinds', () => {
    const three = ['Principal', 'Identity', 'Resource'].map((kind, i) => ({ column: COLUMNS[i], kind }));
    expect(mappingProblems({ ...base, listName: '  ', nameColumn: null, memberColumns: three })).toEqual([
      'Give the list a name.', 'Choose the column that holds the name.', 'At most two kinds of member: each kind becomes its own tree.',
    ]);
    const two = three.slice(0, 2);
    expect(mappingProblems({ ...base, memberColumns: two })).toEqual([]);
  });

  it('one tree per kind, the second named by its kind; one tree without members', () => {
    expect(treesOf({ ...base, memberColumns: [{ kind: 'Principal' }, { kind: 'Resource' }, { kind: 'Principal' }] })).toEqual(['Klanten', 'Klanten · Resources']);
    expect(treesOf({ ...base, memberColumns: [] })).toEqual(['Klanten']);
  });

  it('finding resources adds a resources tree, and counts as a kind', () => {
    const find = withFindResources({ ...base, memberColumns: [{ kind: 'Identity' }] }, true);
    expect(find.findResources).toEqual({ byName: false });
    expect(treesOf(find)).toEqual(['Klanten', 'Klanten · Resources']);
    expect(treesOf(withFindResources({ ...base, memberColumns: [] }, true, true))).toEqual(['Klanten', 'Klanten · Resources']);
    expect(treesOf(withFindResources({ ...base, template: 'LogicalApplication', memberColumns: [] }, true))).toEqual(['Klanten']);
    expect(treesOf(withFindResources({ ...base, memberColumns: [{ kind: 'Resource' }, { kind: 'Identity' }] }, true))).toEqual(['Klanten', 'Klanten · People']);
    expect(mappingProblems(withFindResources({ ...base, memberColumns: [{ kind: 'Identity' }, { kind: 'Principal' }] }, true)))
      .toEqual(['Finding resources makes a resources tree: keep at most one other kind of member.']);
    expect(withFindResources(find, false).findResources).toBeNull();
    expect(withFindResources(find, true, 'x').findResources).toEqual({ byName: true });
  });

  it('kind options read as the kinds of member', () => {
    expect(KIND_OPTIONS.map(k => k.label)).toEqual(['Accounts', 'People', 'Resources']);
  });
});

describe('reading the results', () => {
  it('aiSuggested only for a listed field', () => {
    expect(aiSuggested(['keyColumn'], 'keyColumn')).toBe(true);
    expect(aiSuggested(['keyColumn'], 'nameColumn')).toBe(false);
    expect(aiSuggested(undefined, 'keyColumn')).toBe(false);
  });

  it('countsLine names removals and units not in the file only when there are some', () => {
    expect(countsLine({ created: 3, updated: 1, unchanged: 4, removed: 0, notInFile: 0 })).toBe('3 new · 1 changed · 4 unchanged');
    expect(countsLine({ created: 0, updated: 0, unchanged: 1, removed: 1, notInFile: 2 })).toBe('0 new · 0 changed · 1 unchanged · 1 removed · 2 not in this file');
    expect(countsLine(null)).toBe('');
  });

  it('membersLine names misses only when there are some', () => {
    expect(membersLine({ matched: 4, unmatched: 0, ambiguous: 0 })).toBe('4 matched');
    expect(membersLine({ matched: 4, unmatched: 1, ambiguous: 2 })).toBe('4 matched · 1 not found · 2 ambiguous');
    expect(membersLine(undefined)).toBe('');
  });

  it('membersLine says how many matches were by name or fuzzy, only when there are some', () => {
    expect(membersLine({ matched: 9, byName: 5, fuzzy: 2, unmatched: 1, ambiguous: 0 })).toBe('9 matched (5 by name, 2 fuzzy) · 1 not found');
    expect(membersLine({ matched: 9, byName: 5, fuzzy: 0 })).toBe('9 matched (5 by name)');
    expect(membersLine({ matched: 9, byName: 0, fuzzy: 1 })).toBe('9 matched (1 fuzzy)');
  });
});

describe('resourcesLine', () => {
  it('names only the ways that found something, and units without or ambiguous only when there are some', () => {
    expect(resourcesLine(null)).toBe('');
    expect(resourcesLine({ resources: 3, byKey: 2, byNumber: 0, byName: 1, unitsWith: 1, unitsWithout: 0, ambiguous: 0 }))
      .toBe('3 found for 1 unit (2 by key, 1 by name)');
    expect(resourcesLine({ resources: 0, byKey: 0, byNumber: 0, byName: 0, unitsWith: 0, unitsWithout: 1, ambiguous: 2 }))
      .toBe('0 found for 0 units · 1 unit without · 2 ambiguous');
    expect(resourcesLine({ resources: 5, byKey: 0, byNumber: 5, byName: 0, unitsWith: 4, unitsWithout: 3, ambiguous: 0 }))
      .toBe('5 found for 4 units (5 by number) · 3 units without');
  });
});

describe('stepFooter', () => {
  const state = { file: null, problems: [], preview: null, updating: false, reimporting: false };

  it('file step: blocked without a file; no Back on a re-import', () => {
    expect(stepFooter(UPLOAD_STEPS.file, state)).toEqual({ label: 'Read the file ▸', blocked: true, showBack: true });
    expect(stepFooter(UPLOAD_STEPS.file, { ...state, file: {}, reimporting: true })).toEqual({ label: 'Read the file ▸', blocked: false, showBack: false });
  });

  it('mapping step: blocked by one problem', () => {
    expect(stepFooter(UPLOAD_STEPS.mapping, { ...state, problems: ['x'] }).blocked).toBe(true);
    expect(stepFooter(UPLOAD_STEPS.mapping, state).blocked).toBe(false);
  });

  it('preview step: blocked without a preview or with one row error; says Update for an existing list', () => {
    expect(stepFooter(UPLOAD_STEPS.preview, state)).toEqual({ label: 'Import', blocked: true, showBack: true });
    expect(stepFooter(UPLOAD_STEPS.preview, { ...state, preview: { errors: ['bad'] } }).blocked).toBe(true);
    expect(stepFooter(UPLOAD_STEPS.preview, { ...state, preview: { errors: [] }, updating: true })).toEqual({ label: 'Update the list', blocked: false, showBack: true });
  });
});

describe('role names and who answers for the unit', () => {
  const roster = {
    ...base,
    memberColumns: [
      { column: 'Eigenaar', kind: 'Identity', shape: 'list', role: 'Sponsor', responsibility: 'Accountable' },
      { column: 'Leden', kind: 'Identity', shape: 'list', role: 'Team', responsibility: null },
    ],
    attributeColumns: ['Sector'],
  };

  it('people and accounts can answer for a unit; resources cannot', () => {
    expect(['Identity', 'Principal', 'Resource'].map(canAnswerFor)).toEqual([true, true, false]);
    expect(RESPONSIBILITY_OPTIONS.map(o => o.value)).toEqual(['', 'Accountable', 'Responsible']);
  });

  it('marking a column Accountable unmarks the other; Responsible leaves it', () => {
    const moved = updateMember(roster, 1, { responsibility: 'Accountable' });
    expect(moved.memberColumns.map(m => m.responsibility)).toEqual([null, 'Accountable']);
    const both = updateMember(roster, 1, { responsibility: 'Responsible' });
    expect(both.memberColumns.map(m => m.responsibility)).toEqual(['Accountable', 'Responsible']);
  });

  it('a column turned into resources stops answering for the unit, and keeps its role name', () => {
    expect(updateMember(roster, 0, { kind: 'Resource' }).memberColumns[0]).toMatchObject({ kind: 'Resource', role: 'Sponsor', responsibility: null });
    expect(updateMember(roster, 0, { role: 'Opdrachtgever' }).memberColumns[0]).toMatchObject({ role: 'Opdrachtgever', responsibility: 'Accountable' });
  });

  it('an Accountable column beside the Owner column is a problem; either alone is not', () => {
    expect(mappingProblems({ ...roster, ownerColumn: 'Sector' })).toEqual(['The Accountable comes from the Owner column or from "Eigenaar", not both.']);
    expect(mappingProblems(roster)).toEqual([]);
    expect(mappingProblems({ ...base, ownerColumn: 'Sector' })).toEqual([]);
  });

  it('the preview line: Accountable units and Responsibles, each only when there are some', () => {
    expect(holdersLine({ accountable: 20, responsible: 34 })).toBe('Accountable for 20 units · 34 Responsible');
    expect(holdersLine({ accountable: 1, responsible: 0 })).toBe('Accountable for 1 unit');
    expect(holdersLine({ accountable: 0, responsible: 2 })).toBe('2 Responsible');
    expect(holdersLine({ accountable: 0, responsible: 0 })).toBe('');
    expect(holdersLine(null)).toBe('');
  });
});
