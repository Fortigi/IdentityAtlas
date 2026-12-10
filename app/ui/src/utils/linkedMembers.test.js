import { describe, it, expect } from 'vitest';
import { isSourceLinkedMember, memberAccountEnabled, groupSyncedMembers, isSyncedCopy } from './linkedMembers.js';

describe('isSourceLinkedMember', () => {
  it('treats a link with no confidence score as source-linked (no Confirm/Remove)', () => {
    expect(isSourceLinkedMember({ linkConfidence: null })).toBe(true);
    expect(isSourceLinkedMember({ linkConfidence: undefined })).toBe(true);
    expect(isSourceLinkedMember({})).toBe(true);
  });

  it('treats a scored link as account-linking-owned (gets Confirm/Remove)', () => {
    expect(isSourceLinkedMember({ linkConfidence: 100 })).toBe(false);
    expect(isSourceLinkedMember({ linkConfidence: 60 })).toBe(false);
    // A genuine 0 score is still a scored link, not source-linked.
    expect(isSourceLinkedMember({ linkConfidence: 0 })).toBe(false);
  });

  it('is null-safe', () => {
    expect(isSourceLinkedMember(null)).toBe(true);
    expect(isSourceLinkedMember(undefined)).toBe(true);
  });
});

describe('memberAccountEnabled', () => {
  it('prefers the live Principal value over the link-time snapshot', () => {
    // The snapshot is deliberately the opposite value in both directions, so a
    // reversed precedence fails rather than coincidentally agreeing.
    expect(memberAccountEnabled({ userAccountEnabled: false, accountEnabled: true })).toBe(false);
    expect(memberAccountEnabled({ userAccountEnabled: true, accountEnabled: false })).toBe(true);
  });

  it('falls back to the snapshot when there is no live value', () => {
    expect(memberAccountEnabled({ userAccountEnabled: null, accountEnabled: true })).toBe(true);
    expect(memberAccountEnabled({ accountEnabled: false })).toBe(false);
  });

  it('returns null when neither value is known', () => {
    expect(memberAccountEnabled({ userAccountEnabled: null, accountEnabled: null })).toBeNull();
    expect(memberAccountEnabled({})).toBeNull();
    expect(memberAccountEnabled(null)).toBeNull();
    expect(memberAccountEnabled(undefined)).toBeNull();
  });
});

describe('groupSyncedMembers', () => {
  const ad = { principalId: 'AD-1', syncedWith: [{ principalId: 'en-1', role: 'sourceOf' }] };
  const en = { principalId: 'en-1', syncedWith: [{ principalId: 'ad-1', role: 'copyOf' }] };
  const admin = { principalId: 'adm-1', syncedWith: [] };
  const cloud = { principalId: 'cadm-1' };

  it('puts the two halves of a synced account in one group, source first', () => {
    expect(groupSyncedMembers([en, admin, ad])).toEqual([[ad, en], [admin]]);
  });

  it('keeps every other account a group of its own, in the order given', () => {
    expect(groupSyncedMembers([admin, cloud])).toEqual([[admin], [cloud]]);
  });

  it('places a group where its first member was', () => {
    expect(groupSyncedMembers([admin, en, cloud, ad])).toEqual([[admin], [ad, en], [cloud]]);
  });

  it('ignores a partner that is not among the members', () => {
    const lone = { principalId: 'en-2', syncedWith: [{ principalId: 'elsewhere', role: 'copyOf' }] };
    expect(groupSyncedMembers([lone, admin])).toEqual([[lone], [admin]]);
  });

  it('keeps a source with two copies together', () => {
    const src = { principalId: 's', syncedWith: [{ principalId: 'c1', role: 'sourceOf' }, { principalId: 'c2', role: 'sourceOf' }] };
    const c1 = { principalId: 'c1', syncedWith: [{ principalId: 's', role: 'copyOf' }] };
    const c2 = { principalId: 'c2', syncedWith: [{ principalId: 's', role: 'copyOf' }] };
    expect(groupSyncedMembers([c2, c1, src])).toEqual([[src, c2, c1]]);
  });

  it('copes with no members', () => {
    expect(groupSyncedMembers(undefined)).toEqual([]);
    expect(groupSyncedMembers([])).toEqual([]);
  });
});

describe('isSyncedCopy', () => {
  it('is true only for the copy half', () => {
    expect(isSyncedCopy({ syncedWith: [{ principalId: 'a', role: 'copyOf' }] })).toBe(true);
    expect(isSyncedCopy({ syncedWith: [{ principalId: 'a', role: 'sourceOf' }] })).toBe(false);
    expect(isSyncedCopy({})).toBe(false);
    expect(isSyncedCopy(null)).toBe(false);
  });
});
