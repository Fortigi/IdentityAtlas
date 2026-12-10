import { describe, it, expect } from 'vitest';
import { TARGET_TEXT, kindNoun, blockedReason, conversionBody, canLeaveStep } from './tagConversion';

describe('TARGET_TEXT', () => {
  it('words both targets, each with the Contexts tab it ends up on', () => {
    expect(Object.keys(TARGET_TEXT)).toEqual(['OrganizationalUnit', 'LogicalApplication']);
    expect(TARGET_TEXT.OrganizationalUnit).toMatchObject({ label: 'Organisation unit', a: 'an organisation unit', tab: 'Organisation' });
    expect(TARGET_TEXT.LogicalApplication).toMatchObject({ label: 'Application', a: 'an application', tab: 'Applications' });
  });
});

describe('kindNoun', () => {
  it('names each member kind, and falls back for one it does not know', () => {
    expect(['Identity', 'Principal', 'Resource', 'System', 'Other'].map(kindNoun))
      .toEqual(['identities', 'accounts', 'resources', 'systems', 'members']);
  });
});

describe('blockedReason', () => {
  const app = { to: 'LogicalApplication', allowed: false, memberKinds: ['Resource'] };
  const unit = { to: 'OrganizationalUnit', allowed: true, memberKinds: ['Identity', 'Principal', 'Resource'] };

  it('is empty for an option the tag fits', () => {
    expect(blockedReason(unit, { targetType: 'Principal', hasChildren: false })).toBe('');
  });

  it('says which members the option is for and which the tag has', () => {
    expect(blockedReason(app, { targetType: 'Principal', hasChildren: false }))
      .toBe('Only for a tag on resources; this tag is on accounts.');
    expect(blockedReason({ ...unit, allowed: false }, { targetType: 'System', hasChildren: false }))
      .toBe('Only for a tag on identities or accounts or resources; this tag is on systems.');
  });

  it('blocks every option of a tag with contexts under it, the fitting ones too', () => {
    expect(blockedReason(unit, { targetType: 'Principal', hasChildren: true }))
      .toBe('This tag has contexts under it; move or remove them first.');
  });
});

describe('conversionBody', () => {
  const base = { to: 'OrganizationalUnit', placement: 'top', parent: null, name: 'Finance', originalName: 'Finance' };

  it('sends only the target when nothing else was chosen', () => {
    expect(conversionBody(base)).toEqual({ to: 'OrganizationalUnit' });
  });

  it('sends the parent only when "under" is chosen and a parent is picked', () => {
    const parent = { id: 'p1', displayName: 'IT' };
    expect(conversionBody({ ...base, placement: 'under', parent })).toEqual({ to: 'OrganizationalUnit', parentContextId: 'p1' });
    expect(conversionBody({ ...base, placement: 'top', parent })).toEqual({ to: 'OrganizationalUnit' });
    expect(conversionBody({ ...base, placement: 'under', parent: null })).toEqual({ to: 'OrganizationalUnit' });
  });

  it('sends the name only when it really changed, trimmed', () => {
    expect(conversionBody({ ...base, name: '  Finance team ' })).toEqual({ to: 'OrganizationalUnit', name: 'Finance team' });
    expect(conversionBody({ ...base, name: ' Finance ' })).toEqual({ to: 'OrganizationalUnit' });
    expect(conversionBody({ ...base, name: '   ' })).toEqual({ to: 'OrganizationalUnit' });
  });
});

describe('canLeaveStep', () => {
  const s = { to: 'LogicalApplication', placement: 'top', parent: null, name: 'Ledger' };

  it('step 1 needs a target', () => {
    expect(canLeaveStep(1, s)).toBe(true);
    expect(canLeaveStep(1, { ...s, to: null })).toBe(false);
  });

  it('step 2 needs a parent only when it goes under one', () => {
    expect(canLeaveStep(2, s)).toBe(true);
    expect(canLeaveStep(2, { ...s, placement: 'under' })).toBe(false);
    expect(canLeaveStep(2, { ...s, placement: 'under', parent: { id: 'p' } })).toBe(true);
  });

  it('step 3 needs a name', () => {
    expect(canLeaveStep(3, s)).toBe(true);
    expect(canLeaveStep(3, { ...s, name: '  ' })).toBe(false);
  });
});
