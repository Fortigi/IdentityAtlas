import { describe, it, expect } from 'vitest';
import { checkMapping, MAX_MEMBER_COLUMNS } from './mapping.js';
import { MAX_ROLE_NAME } from '../../ingest/validation.js';

const COLUMNS = ['Naam', 'Code', 'Eigenaar', 'Leden', 'Groepen', 'Sector'];
const base = {
  template: 'OrganizationalUnit', listName: ' Klanten ', nameColumn: 'Naam',
  memberColumns: [{ column: 'Leden', kind: 'Principal', shape: 'long' }], attributeColumns: ['Sector', 'Sector'],
};

describe('checkMapping', () => {
  it('normalises a good mapping: trimmed name, key defaulted to the name, absent roles null, duplicates dropped', () => {
    const { mapping, errors } = checkMapping(base, COLUMNS);
    expect(errors).toEqual([]);
    expect(mapping).toEqual({
      template: 'OrganizationalUnit', listName: 'Klanten', nameColumn: 'Naam', keyColumn: 'Naam',
      ownerColumn: null, responsibleColumn: null, parentColumn: null,
      memberColumns: [{ column: 'Leden', kind: 'Principal', shape: 'long', role: null, responsibility: null }], attributeColumns: ['Sector'],
      findResources: null,
    });
  });

  describe('findResources', () => {
    it('off unless asked: absent, not an object, or enabled false', () => {
      expect(checkMapping(base, COLUMNS).mapping.findResources).toBeNull();
      expect(checkMapping({ ...base, findResources: true }, COLUMNS).mapping.findResources).toBeNull();
      expect(checkMapping({ ...base, findResources: { enabled: false, byName: true } }, COLUMNS).mapping.findResources).toBeNull();
    });

    it('on: by name only when byName is exactly true', () => {
      expect(checkMapping({ ...base, findResources: {} }, COLUMNS).mapping.findResources).toEqual({ byName: false });
      expect(checkMapping({ ...base, findResources: { byName: 'yes' } }, COLUMNS).mapping.findResources).toEqual({ byName: false });
      expect(checkMapping({ ...base, findResources: { enabled: true, byName: true } }, COLUMNS).mapping.findResources).toEqual({ byName: true });
    });

    it('fits next to one other kind or a resources column, not next to two other kinds', () => {
      const two = [{ column: 'Leden', kind: 'Principal' }, { column: 'Groepen', kind: 'Identity' }];
      const withRes = [{ column: 'Leden', kind: 'Principal' }, { column: 'Groepen', kind: 'Resource' }];
      expect(checkMapping({ ...base, memberColumns: withRes, findResources: {} }, COLUMNS).errors).toEqual([]);
      expect(checkMapping({ ...base, memberColumns: two, findResources: {} }, COLUMNS).errors)
        .toEqual(['Finding resources makes a resources tree; with two other kinds of member that would be three trees.']);
    });
  });

  it('keeps an explicit key and owner', () => {
    const { mapping } = checkMapping({ ...base, keyColumn: 'Code', ownerColumn: 'Eigenaar' }, COLUMNS);
    expect(mapping).toMatchObject({ keyColumn: 'Code', ownerColumn: 'Eigenaar' });
  });

  it.each([
    ['an unknown template', { template: 'Tag' }, /organisation units or applications/],
    ['no list name', { listName: '   ' }, /Give the list a name/],
    ['no name column', { nameColumn: '' }, /column that holds the name/],
    ['a name column not in the file', { nameColumn: 'Nope' }, /name column "Nope" is not in the file/],
    ['an owner column not in the file', { ownerColumn: 'Boss' }, /owner column "Boss"/],
    ['a member column not in the file', { memberColumns: [{ column: 'X', kind: 'Principal' }] }, /member column "X"/],
    ['a member kind that is not one', { memberColumns: [{ column: 'Leden', kind: 'System' }] }, /people, accounts or resources/],
    ['an attribute not in the file', { attributeColumns: ['Y'] }, /attribute column "Y"/],
  ])('reports %s', (_label, change, message) => {
    const { errors } = checkMapping({ ...base, ...change }, COLUMNS);
    expect(errors.some(e => message.test(e))).toBe(true);
  });

  it('allows two kinds of member but not three', () => {
    const two = [{ column: 'Leden', kind: 'Principal' }, { column: 'Groepen', kind: 'Resource' }];
    expect(checkMapping({ ...base, memberColumns: two }, COLUMNS).errors).toEqual([]);
    const three = [...two, { column: 'Sector', kind: 'Identity' }];
    expect(checkMapping({ ...base, memberColumns: three }, COLUMNS).errors).toEqual(['A list can hold at most two kinds of member (one tree per kind).']);
  });

  it('two member columns of one kind are one tree, and an unknown shape reads as list', () => {
    const cols = [{ column: 'Leden', kind: 'Principal', shape: 'odd' }, { column: 'Groepen', kind: 'Principal' }];
    const { mapping, errors } = checkMapping({ ...base, memberColumns: cols }, COLUMNS);
    expect(errors).toEqual([]);
    expect(mapping.memberColumns.map(m => m.shape)).toEqual(['list', 'list']);
  });

  it(`caps member columns at ${MAX_MEMBER_COLUMNS}`, () => {
    const many = Array.from({ length: MAX_MEMBER_COLUMNS + 1 }, () => ({ column: 'Leden', kind: 'Principal' }));
    expect(checkMapping({ ...base, memberColumns: many }, COLUMNS).errors).toContain(`At most ${MAX_MEMBER_COLUMNS} member columns.`);
  });

  it('a non-object mapping is all errors, not a crash', () => {
    expect(checkMapping(null, COLUMNS).errors.length).toBeGreaterThanOrEqual(3);
    expect(checkMapping([], COLUMNS).mapping.template).toBeNull();
  });
});

describe('checkMapping — role names and who answers for the unit', () => {
  const withMembers = (memberColumns, over = {}) => checkMapping({ ...base, memberColumns, ...over }, COLUMNS);

  it('keeps a trimmed role name, cut to the ingest maximum; blank or absent is null', () => {
    const { mapping } = withMembers([
      { column: 'Leden', kind: 'Identity', role: '  Team member ' },
      { column: 'Code', kind: 'Identity', role: 'x'.repeat(MAX_ROLE_NAME + 1) },
      { column: 'Eigenaar', kind: 'Identity', role: '   ' },
      { column: 'Sector', kind: 'Identity' },
    ]);
    expect(mapping.memberColumns.map(m => m.role)).toEqual(['Team member', 'x'.repeat(MAX_ROLE_NAME), null, null]);
  });

  it('takes Accountable and Responsible for people and accounts; anything else is null', () => {
    const { mapping, errors } = withMembers([
      { column: 'Eigenaar', kind: 'Identity', responsibility: 'Accountable' },
      { column: 'Leden', kind: 'Principal', responsibility: 'Responsible' },
      { column: 'Code', kind: 'Identity', responsibility: 'Owner' },
    ]);
    expect(errors).toEqual([]);
    expect(mapping.memberColumns.map(m => m.responsibility)).toEqual(['Accountable', 'Responsible', null]);
  });

  it('refuses a column of resources that answers for the unit', () => {
    const { mapping, errors } = withMembers([{ column: 'Groepen', kind: 'Resource', responsibility: 'Responsible' }]);
    expect(errors).toEqual(['The column "Groepen" holds resources, so it cannot be Responsible: only people or accounts answer for a unit.']);
    expect(mapping.memberColumns[0].responsibility).toBeNull();
  });

  it('refuses two Accountable columns, and an Accountable column beside the Owner column', () => {
    const two = [{ column: 'Eigenaar', kind: 'Identity', responsibility: 'Accountable' }, { column: 'Leden', kind: 'Identity', responsibility: 'Accountable' }];
    expect(withMembers(two).errors).toEqual(['Only one column can give the Accountable, and "Eigenaar" and "Leden" both do.']);
    const one = [{ column: 'Leden', kind: 'Identity', responsibility: 'Accountable' }];
    expect(withMembers(one, { ownerColumn: 'Eigenaar' }).errors).toEqual(['The Accountable comes from the Owner column or from "Leden", not both.']);
    expect(withMembers(one).errors).toEqual([]);
  });
});
