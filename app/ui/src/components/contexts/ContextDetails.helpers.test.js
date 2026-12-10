import { describe, it, expect } from 'vitest';
import { hiddenDetailKeys, detailEntries, detailLabel, provenanceText, extendedLabel, detailValue, unitFacts } from './ContextDetails.helpers';
import { formatDate, formatUtcDay } from '@ui/utils/formatters';

const keys = (entries) => entries.map(([k]) => k);

const SYNCED = {
  id: 'c1', displayName: 'Contoso', description: 'd', variant: 'synced', targetType: 'Identity',
  contextType: 'Department', contextCategory: 'OrganizationalUnit', scopeSystemName: 'HR', scopeSystemId: 's1',
  parentContextId: 'p', parentDisplayName: 'Root', ownerUserId: 'u', ownerPrincipalId: 'p1', ownerDisplayName: 'Ann',
  sourceAlgorithmName: 'x', sourceRunId: 'r', ValidFrom: '2026', externalId: 'OU=Contoso', lastSyncedAt: '2026-10-01',
  userRenamed: false, userReparented: true, createdByUser: 'system-bootstrap',
};

describe('detailEntries — every attribute once', () => {
  it('a business reader gets only what the page does not say otherwise, no classification or bookkeeping', () => {
    expect(keys(detailEntries(SYNCED))).toEqual(['externalId', 'lastSyncedAt']);
  });

  it('an analyst also gets the raw classification and the bookkeeping flags, in stored order', () => {
    expect(keys(detailEntries(SYNCED, { analyst: true }))).toEqual([
      'variant', 'targetType', 'contextType', 'contextCategory', 'scopeSystemName',
      'sourceAlgorithmName', 'externalId', 'lastSyncedAt', 'userRenamed', 'userReparented', 'createdByUser',
    ]);
  });

  it('drops empty values and expands extendedAttributes after the core attributes, marked as extended', () => {
    const entries = detailEntries({ externalId: '', note: null, region: 'EU', extendedAttributes: { costCenter: 'CC-1', blank: '' } });
    expect(entries).toEqual([['region', 'EU'], ['costCenter', 'CC-1', { extended: true }]]);
  });

  it('ignores an extendedAttributes value that is not an object', () => {
    expect(keys(detailEntries({ extendedAttributes: 'raw', region: 'EU' }))).toEqual(['region']);
  });

  it('returns nothing for no context', () => {
    expect(detailEntries(null)).toEqual([]);
  });
});

describe('hiddenDetailKeys — what this page shows elsewhere', () => {
  it('hides the access counts only once the header prints them', () => {
    const counted = { resourceCount: 3, directAssignmentCount: 1, holderCount: 2 };
    expect(hiddenDetailKeys(counted).has('resourceCount')).toBe(true);
    expect(hiddenDetailKeys(counted).has('holderCount')).toBe(true);
    expect(hiddenDetailKeys({ directAssignmentCount: 1 }).has('directAssignmentCount')).toBe(false);
  });

  it('hides both member counts where the profile prints them', () => {
    const profiled = hiddenDetailKeys({ totalMemberCount: 12, directMemberCount: 4 }, { hasProfile: true, analyst: true });
    expect([profiled.has('totalMemberCount'), profiled.has('directMemberCount')]).toEqual([true, true]);
  });

  it('without a profile keeps the total for everyone and the direct count for the analyst only', () => {
    const analyst = hiddenDetailKeys({}, { analyst: true });
    expect([analyst.has('totalMemberCount'), analyst.has('directMemberCount')]).toEqual([false, false]);
    const reader = hiddenDetailKeys({});
    expect([reader.has('totalMemberCount'), reader.has('directMemberCount')]).toEqual([false, true]);
  });
});

describe('detailLabel', () => {
  it('says "Last updated" for the calculation stamp and splits other names', () => {
    expect(detailLabel('lastCalculatedAt')).toBe('Last updated');
    expect(detailLabel('externalId')).toBe('External Id');
  });
});

describe('provenanceText (a unit of an uploaded list)', () => {
  const base = { uploadedFrom: 'k.xlsx', uploadedAt: '2026-10-01T10:00:00.000Z', uploadedBy: 'a@x.nl' };

  it('a list uploaded once: where from, when and by whom', () => {
    expect(provenanceText({ ...base, lastUploadAt: base.uploadedAt, lastUploadFile: 'k.xlsx' }))
      .toBe(`Uploaded from k.xlsx on ${formatDate(base.uploadedAt)} by a@x.nl.`);
  });

  it('a list uploaded again also says when it was last updated, and since when this unit exists', () => {
    const text = provenanceText({ ...base, lastUploadFile: 'k2.xlsx', lastUploadAt: '2026-10-20T10:00:00.000Z', createdAt: '2026-10-05T10:00:00.000Z' });
    expect(text).toBe(`Uploaded from k.xlsx on ${formatDate(base.uploadedAt)} by a@x.nl; last updated by an upload of k2.xlsx on ${formatDate('2026-10-20T10:00:00.000Z')}. This unit exists since ${formatDate('2026-10-05T10:00:00.000Z')}.`);
  });

  it('leaves out an unknown uploader (auth off), and is null for a context not uploaded', () => {
    expect(provenanceText({ ...base, uploadedBy: 'unknown' })).toBe(`Uploaded from k.xlsx on ${formatDate(base.uploadedAt)}.`);
    expect(provenanceText({ displayName: 'x' })).toBeNull();
    expect(provenanceText(null)).toBeNull();
  });

  it('More details names the upload fields in words, and hides the source type from a business reader', () => {
    expect(detailLabel('uploadedFrom')).toBe('Uploaded from');
    expect(detailLabel('lastUploadAt')).toBe('Last upload on');
    expect(hiddenDetailKeys({}).has('scopeSystemType')).toBe(true);
    expect(hiddenDetailKeys({}, { analyst: true }).has('scopeSystemType')).toBe(false);
  });
});

describe('the aliases attribute', () => {
  it('reads as "Also known as"; every other extended key keeps its own name', () => {
    expect(extendedLabel('aliases')).toBe('Also known as');
    expect(extendedLabel('customerSince')).toBe('customerSince');
  });

  it('shows a list of names as one line, and leaves anything else as it is', () => {
    expect(detailValue(['Port Co', 'PC'])).toBe('Port Co, PC');
    const mixed = ['Port Co', 3];
    expect(detailValue(mixed)).toBe(mixed);
    expect(detailValue('2019')).toBe('2019');
    expect(detailValue(null)).toBeNull();
  });
});

describe('unitFacts (the details at the top of a unit of an uploaded list)', () => {
  it('lists the ticked columns the unit has a value for, a day as a date', () => {
    const attrs = { uploadFacts: ['Status', 'Start date', 'Budget', 'Gone', 'Dept'], extendedAttributes: { Status: ' Active ', 'Start date': '2026-01-05', Budget: 12, Dept: '  ' } };
    expect(unitFacts(attrs)).toEqual([{ label: 'Status', value: 'Active' }, { label: 'Start date', value: formatUtcDay('2026-01-05') }]);
  });
  it('is empty for any other context', () => {
    expect(unitFacts({ extendedAttributes: { Status: 'x' } })).toEqual([]);
    expect(unitFacts({ uploadFacts: ['Status'], extendedAttributes: null })).toEqual([]);
    expect(unitFacts(null)).toEqual([]);
  });
});
