import { describe, it, expect } from 'vitest';
import { conversionOptions, planConversion, CONVERSION_TARGETS, MAX_NAME_LENGTH } from './tagConversion.js';

const tag = (targetType, displayName = 'Finance') => ({ targetType, displayName });
const parent = (over = {}) => ({ id: 'p1', targetType: 'Resource', contextType: 'Department', category: 'OrganizationalUnit', ...over });

describe('conversionOptions', () => {
  it('a tag on resources can become a unit or an application', () => {
    expect(conversionOptions('Resource')).toEqual([
      { to: 'OrganizationalUnit', allowed: true, memberKinds: ['Identity', 'Principal', 'Resource'] },
      { to: 'LogicalApplication', allowed: true, memberKinds: ['Resource'] },
    ]);
  });

  it('a tag on accounts or identities can become a unit only', () => {
    for (const kind of ['Principal', 'Identity']) {
      expect(conversionOptions(kind).map(o => [o.to, o.allowed])).toEqual([['OrganizationalUnit', true], ['LogicalApplication', false]]);
    }
  });

  it('a tag on systems can become neither', () => {
    expect(conversionOptions('System').every(o => o.allowed === false)).toBe(true);
  });

  it('offers exactly these two targets', () => {
    expect(Object.keys(CONVERSION_TARGETS)).toEqual(['OrganizationalUnit', 'LogicalApplication']);
  });
});

describe('planConversion — at the top level', () => {
  it('a unit of people is an OrgUnit, one of accounts or resources a Team', () => {
    expect(planConversion(tag('Identity'), { to: 'OrganizationalUnit' }, null, false))
      .toEqual({ contextCategory: 'OrganizationalUnit', contextType: 'OrgUnit', parentContextId: null, displayName: 'Finance' });
    expect(planConversion(tag('Principal'), { to: 'OrganizationalUnit' }, null, false).contextType).toBe('Team');
    expect(planConversion(tag('Resource'), { to: 'OrganizationalUnit' }, null, false).contextType).toBe('Team');
  });

  it('an application is a LogicalApplication', () => {
    expect(planConversion(tag('Resource'), { to: 'LogicalApplication' }, null, false))
      .toEqual({ contextCategory: 'LogicalApplication', contextType: 'LogicalApplication', parentContextId: null, displayName: 'Finance' });
  });
});

describe('planConversion — refusals', () => {
  it('refuses a target it does not know, an inherited key included', () => {
    for (const to of [undefined, 'Tag', 'Segment', 'constructor', '']) {
      expect(planConversion(tag('Resource'), { to }, null, false).error)
        .toEqual({ status: 400, message: 'to must be one of OrganizationalUnit, LogicalApplication' });
    }
    expect(planConversion(tag('Resource'), undefined, null, false).error.status).toBe(400);
  });

  it('refuses an application for a tag that does not group resources', () => {
    expect(planConversion(tag('Principal'), { to: 'LogicalApplication' }, null, false).error)
      .toEqual({ status: 400, message: 'A tag on Principal members cannot become a LogicalApplication' });
  });

  it('refuses a tag that has contexts under it', () => {
    expect(planConversion(tag('Resource'), { to: 'LogicalApplication' }, null, true).error)
      .toEqual({ status: 409, message: 'This tag has contexts under it; move or remove them first' });
  });

  it('refuses a parent of another member kind or another template', () => {
    expect(planConversion(tag('Resource'), { to: 'OrganizationalUnit' }, parent({ targetType: 'Identity' }), false).error)
      .toEqual({ status: 400, message: 'The parent groups a different kind of member' });
    expect(planConversion(tag('Resource'), { to: 'LogicalApplication' }, parent(), false).error)
      .toEqual({ status: 400, message: 'The parent is not a LogicalApplication' });
    expect(planConversion(tag('Resource'), { to: 'OrganizationalUnit' }, parent({ category: null }), false).error)
      .toEqual({ status: 400, message: 'The parent is not a OrganizationalUnit' });
  });

  it('refuses a name that is empty or not text', () => {
    for (const name of ['', '   ', 7, null]) {
      expect(planConversion(tag('Resource'), { to: 'LogicalApplication', name }, null, false).error)
        .toEqual({ status: 400, message: 'name must be a non-empty text' });
    }
  });
});

describe('planConversion — under an existing unit', () => {
  it('takes the parent as its parent and the parent\'s type as its own', () => {
    expect(planConversion(tag('Resource'), { to: 'OrganizationalUnit' }, parent(), false))
      .toEqual({ contextCategory: 'OrganizationalUnit', contextType: 'Department', parentContextId: 'p1', displayName: 'Finance' });
  });
});

describe('planConversion — the name', () => {
  it('keeps the tag\'s name unless a new one is given, trimmed and capped', () => {
    expect(planConversion(tag('Resource'), { to: 'LogicalApplication', name: '  Ledger  ' }, null, false).displayName).toBe('Ledger');
    const long = 'x'.repeat(MAX_NAME_LENGTH + 20);
    expect(planConversion(tag('Resource'), { to: 'LogicalApplication', name: long }, null, false).displayName).toHaveLength(MAX_NAME_LENGTH);
    expect(MAX_NAME_LENGTH).toBe(500);
  });
});
