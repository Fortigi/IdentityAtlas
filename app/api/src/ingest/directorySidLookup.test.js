import { describe, it, expect, vi } from 'vitest';
import {
  normalizeSidQuery, resolveLinkedDirectory, lookupDirectorySids, SID_LOOKUP_SQL, MAX_SIDS_PER_REQUEST,
} from './directorySidLookup.js';

const fakeDb = ({ link = null, rows = [] } = {}) => ({
  queryOne: vi.fn().mockResolvedValue(link === undefined ? undefined : { directorySystemId: link }),
  query: vi.fn().mockResolvedValue({ rows }),
});

describe('normalizeSidQuery', () => {
  it('keeps well-formed SIDs, upper-cased and de-duplicated, and drops everything else', () => {
    const q = normalizeSidQuery({
      systemId: 4,
      sids: ['s-1-5-21-10-20-30-1105', 'S-1-5-21-10-20-30-1105', 'S-1-1-0', 'S-1-5-32-544', 'not-a-sid', 42, null, 'S-1', 'S-2-5-1'],
    });
    expect(q).toEqual({ systemId: 4, sids: ['S-1-5-21-10-20-30-1105', 'S-1-1-0', 'S-1-5-32-544'], tooMany: false });
  });

  it('has no systemId unless it is an integer, and no SIDs unless sids is an array', () => {
    expect(normalizeSidQuery({ systemId: '4', sids: 'S-1-1-0' })).toEqual({ systemId: null, sids: [], tooMany: false });
    expect(normalizeSidQuery(undefined)).toEqual({ systemId: null, sids: [], tooMany: false });
  });

  it('accepts up to 18 parts and rejects 19, empty parts, an oversized sub-authority and trailing junk', () => {
    const at18 = `S-1-5${'-1'.repeat(15)}`; // 3 + 15 = 18 parts
    const sids = [at18, `${at18}-1`, 'S-1-5--21', 'S-1-5-21-12345678901', 'S-1-5-21 ', 'S-1-5-21-x', 'S-1-1234567890123456'];
    expect(normalizeSidQuery({ systemId: 1, sids }).sids).toEqual([at18]);
  });

  it('flags a request past the cap, but not one exactly at it', () => {
    const at = Array.from({ length: MAX_SIDS_PER_REQUEST }, (_, i) => `S-1-5-21-1-2-3-${i}`);
    expect(normalizeSidQuery({ systemId: 1, sids: at }).tooMany).toBe(false);
    expect(normalizeSidQuery({ systemId: 1, sids: [...at, 'S-1-5-21-1-2-3-999999'] }).tooMany).toBe(true);
  });
});

describe('resolveLinkedDirectory', () => {
  it('follows the caller system\'s directorySystemId', async () => {
    const db = fakeDb({ link: 3 });
    expect(await resolveLinkedDirectory(db, 9)).toBe(3);
    expect(db.queryOne.mock.calls[0][1]).toEqual([9]);
  });

  it('is null without a caller, without a link, or for an unknown system', async () => {
    expect(await resolveLinkedDirectory(fakeDb({ link: 3 }), null)).toBeNull();
    expect(await resolveLinkedDirectory(fakeDb({ link: null }), 9)).toBeNull();
    expect(await resolveLinkedDirectory(fakeDb({ link: undefined }), 9)).toBeNull();
  });

  it('refuses a directory the key may not see, and allows one it may', async () => {
    expect(await resolveLinkedDirectory(fakeDb({ link: 3 }), 9, [9])).toBeNull();
    expect(await resolveLinkedDirectory(fakeDb({ link: 3 }), 9, [9, 3])).toBe(3);
  });
});

describe('lookupDirectorySids', () => {
  it('answers directoryLinked=false and asks nothing more without a link', async () => {
    const db = fakeDb({ link: null });
    expect(await lookupDirectorySids(db, 9, ['S-1-1-0'])).toEqual({ directoryLinked: false, directorySystemId: null, matches: {} });
    expect(db.query).not.toHaveBeenCalled();
  });

  it('skips the query for an empty list but still reports the link', async () => {
    const db = fakeDb({ link: 3 });
    expect(await lookupDirectorySids(db, 9, [])).toEqual({ directoryLinked: true, directorySystemId: 3, matches: {} });
    expect(db.query).not.toHaveBeenCalled();
  });

  it('maps every SID to its row, keeping the first of two rows that share one', async () => {
    const db = fakeDb({
      link: 3,
      rows: [
        { sid: 'S-1-5-21-1-2-3-1105', id: 'u-1', kind: 'principal', type: 'User', displayName: 'Anna' },
        { sid: 'S-1-5-21-1-2-3-2201', id: 'g-1', kind: 'resource', type: 'Group', displayName: 'FS-HR-RO' },
        { sid: 'S-1-5-21-1-2-3-1105', id: 'u-2', kind: 'principal', type: 'User', displayName: 'Anna (restored)' },
      ],
    });
    const r = await lookupDirectorySids(db, 9, ['S-1-5-21-1-2-3-1105', 'S-1-5-21-1-2-3-2201', 'S-1-5-21-1-2-3-9999']);
    expect(r.matches).toEqual({
      'S-1-5-21-1-2-3-1105': { id: 'u-1', kind: 'principal', type: 'User', displayName: 'Anna' },
      'S-1-5-21-1-2-3-2201': { id: 'g-1', kind: 'resource', type: 'Group', displayName: 'FS-HR-RO' },
    });
    expect(db.query.mock.calls[0][1]).toEqual([['S-1-5-21-1-2-3-1105', 'S-1-5-21-1-2-3-2201', 'S-1-5-21-1-2-3-9999'], 3]);
  });
});

describe('SID_LOOKUP_SQL', () => {
  it('reads live accounts and groups of the one directory, matching the SID case-insensitively', () => {
    expect(SID_LOOKUP_SQL).toContain('FROM "Principals" p');
    expect(SID_LOOKUP_SQL).toContain('FROM "Resources" r');
    expect(SID_LOOKUP_SQL.match(/"systemId" = \$2/g)).toHaveLength(2);
    expect(SID_LOOKUP_SQL.match(/"deletedAt" IS NULL/g)).toHaveLength(2);
    expect(SID_LOOKUP_SQL.match(/upper\([pr]\."extendedAttributes" ->> 'objectSid'\) = ANY\(\$1::text\[\]\)/g)).toHaveLength(2);
  });
});
