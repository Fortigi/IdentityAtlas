import { describe, it, expect } from 'vitest';
import { chosenLinkedColumns } from './LinkedColumns.helpers';

describe('chosenLinkedColumns', () => {
  const groups = [
    { relation: 'manager', label: 'Manager', columns: [{ key: 'manager.department', label: 'Department' }, { key: 'manager.displayName', label: 'Name' }] },
    { relation: 'owners', label: 'Owners', columns: [{ key: 'owners.department', label: 'Department' }] },
  ];

  it('names each picked linked column in full, and leaves out one the flat list already shows', () => {
    expect(chosenLinkedColumns(groups, ['owners.department', 'manager.displayName', 'email'], ['manager.displayName']))
      .toEqual([{ key: 'owners.department', label: 'Owners › Department' }]);
  });

  it('copes with a catalog that has no linked columns', () => {
    expect(chosenLinkedColumns(undefined, ['x'], [])).toEqual([]);
  });
});
