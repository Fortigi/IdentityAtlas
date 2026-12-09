import { describe, it, expect } from 'vitest';
import { deleteListMessage, recordedOnList } from './deleteList.helpers';

const NOTHING = { membersAddedByHand: 0, interviews: 0, claims: 0, memberDecisions: 0, investigations: 0 };

describe('deleting an uploaded list — the confirmation', () => {
  it('names the trees, units and memberships, and that the members themselves stay', () => {
    expect(deleteListMessage('Projecten (upload)', { trees: 2, units: 400, memberships: 3120, ...NOTHING })).toBe(
      'Delete "Projecten (upload)"? This deletes 2 trees with 400 units and 3,120 memberships. '
      + 'The people, accounts and resources themselves are not deleted. '
      + 'This cannot be undone; uploading the file again makes the list anew.');
  });

  it('uses the singular for one, and reads missing counts as none', () => {
    expect(deleteListMessage('K', { trees: 1, units: 1, memberships: 1 })).toContain('1 tree with 1 unit and 1 membership.');
    expect(deleteListMessage('K', null)).toContain('0 trees with 0 units and 0 memberships.');
  });

  it('names what people recorded on the units, only the kinds there are', () => {
    const contents = { trees: 1, units: 3, memberships: 9, membersAddedByHand: 1, interviews: 2, claims: 0, memberDecisions: 4, investigations: 1 };
    expect(recordedOnList(contents)).toEqual(['1 member added by hand', '2 interviews', '4 "marked former" decisions', '1 workbench investigation']);
    expect(deleteListMessage('K', contents)).toContain(
      'Also deleted, because it was recorded on these units: 1 member added by hand, 2 interviews, 4 "marked former" decisions, 1 workbench investigation.');
    expect(deleteListMessage('K', { ...contents, claims: 1 })).toContain('2 interviews, 1 interview claim, 4 "marked');
  });

  it('says nothing about recorded work when there is none', () => {
    expect(recordedOnList(NOTHING)).toEqual([]);
    expect(recordedOnList(undefined)).toEqual([]);
    expect(deleteListMessage('K', { trees: 1, units: 0, memberships: 0, ...NOTHING })).not.toContain('Also deleted');
  });
});
