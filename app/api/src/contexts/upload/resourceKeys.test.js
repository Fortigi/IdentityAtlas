import { describe, it, expect, vi } from 'vitest';
import {
  runsOf, gluedRuns, compactKey, sharedPrefix, nameWords, nameFits, indexKeys, keysOf, unitByName,
  assignResources, fragmentOf, loadResourceCandidates, findResources, FRAGMENT_SQL, NAME_SQL, MAX_SAMPLES,
} from './resourceKeys.js';
import { OWNERSHIP_TYPES_SQL } from '../../lib/ownershipTypes.js';

const unit = (key, name = key) => ({ key, name });
const res = (id, displayName, extra = {}) => ({ id, displayName, externalId: null, resourceType: 'Group', systemName: 'Entra ID', ...extra });

describe('runsOf / gluedRuns', () => {
  it('splits on anything but letters and digits, lower case, accents off', () => {
    expect(runsOf('PRJ-25026 Ünïcode_x')).toEqual(['prj', '25026', 'unicode', 'x']);
    expect(runsOf(null)).toEqual([]);
  });
  it('glues up to three neighbouring runs, never four, never across a gap', () => {
    const g = gluedRuns('a-b-c-d');
    expect([...g].sort()).toEqual(['a', 'ab', 'abc', 'b', 'bc', 'bcd', 'c', 'cd', 'd']);
    expect(g.has('abcd')).toBe(false);
    expect(g.has('ac')).toBe(false);
  });
});

describe('compactKey / sharedPrefix', () => {
  it('a key of four characters or more is searchable; shorter is not', () => {
    expect(compactKey('PRJ-25026')).toBe('prj25026');
    expect(compactKey('A-1')).toBeNull();
    expect(compactKey('IT-1')).toBeNull();
    expect(compactKey('ab-12')).toBe('ab12');
  });
  it('a shared prefix needs every key to be that prefix plus four digits or more', () => {
    expect(sharedPrefix(['prj25026', 'prj25027'])).toBe('prj');
    expect(sharedPrefix(['prj25026', 'abc25027'])).toBeNull();
    expect(sharedPrefix(['prj25026', 'prj253'])).toBeNull();
    expect(sharedPrefix(['prj25026', 'finance'])).toBeNull();
    expect(sharedPrefix([])).toBeNull();
  });
});

describe('nameWords / nameFits', () => {
  it('drops noise words and years', () => {
    expect(nameWords('PRJ-ERP-Migration-2024 Members')).toEqual(['erp', 'migration']);
    expect(nameWords('Team of the year 1999')).toEqual(['year']);
  });
  it('every word of the resource must be in the unit name', () => {
    expect(nameFits(['kafka', 'platform'], ['kafka', 'event', 'streaming', 'platform'])).toBe(true);
    expect(nameFits(['kafka', 'rollout'], ['kafka', 'event', 'streaming', 'platform'])).toBe(false);
  });
  it('a word may differ by one small spelling difference, but only for words of five letters or more', () => {
    expect(nameFits(['datawarehouse', 'modernization'], ['datawarehouse', 'modernisation'])).toBe(true);
    expect(nameFits(['cost', 'apps'], ['cast', 'apps'])).toBe(false);
  });
  it('one word only when it is the whole unit name and five letters or more', () => {
    expect(nameFits(['hackathon'], ['hackathon'])).toBe(true);
    expect(nameFits(['hackathon'], ['hackathon', 'europe'])).toBe(false);
    expect(nameFits(['sales'], ['sales'])).toBe(true);
    expect(nameFits(['crm'], ['crm'])).toBe(false);
  });
  it('nothing fits an empty side', () => {
    expect(nameFits([], ['a'])).toBe(false);
    expect(nameFits(['a'], [])).toBe(false);
  });
});

describe('keysOf', () => {
  const index = indexKeys([unit('PRJ-25026'), unit('PRJ-25027'), unit('PRJ-26017')]);

  it.each([
    ['PRJ-25026 Identity Governance', ['PRJ-25026']],
    ['prj_25026_iga', ['PRJ-25026']],
    ['SG-PRJ25026-Members', ['PRJ-25026']],
    ['PRJ 25026', ['PRJ-25026']],
  ])('%s carries the key', (name, keys) => {
    expect(keysOf(res('r', name), index)).toEqual({ keys, how: 'key' });
  });

  it.each([
    ['PRJ-260170 Intune pilot'], // an extra digit
    ['PRJ-25O26 Datadog'],       // a letter O
    ['PRJ-2502 something'],      // a shorter code
    ['XPRJ25026'],               // glued to another word
  ])('%s carries no key', (name) => {
    expect(keysOf(res('r', name), index)).toBeNull();
  });

  it('a bare number matches when the list has a shared prefix — as by number', () => {
    expect(keysOf(res('r', '25027-Billing'), index)).toEqual({ keys: ['PRJ-25027'], how: 'number' });
    expect(keysOf(res('r', '250270-Billing'), index)).toBeNull();
  });

  it('a number does not match without a shared prefix', () => {
    const mixed = indexKeys([unit('PRJ-25026'), unit('Finance')]);
    expect(keysOf(res('r', '25026-x'), mixed)).toBeNull();
    expect(keysOf(res('r', 'DEP-Finance'), mixed)).toEqual({ keys: ['Finance'], how: 'key' });
  });

  it('the external id counts too, and two keys in one name give both', () => {
    expect(keysOf(res('r', 'Team site', { externalId: 'https://x/sites/PRJ-26017-intune' }), index)).toEqual({ keys: ['PRJ-26017'], how: 'key' });
    expect(keysOf(res('r', 'PRJ-25026 + PRJ-25027 shared'), index).keys.sort()).toEqual(['PRJ-25026', 'PRJ-25027']);
  });

  it('a key that is too short is not indexed', () => {
    expect(indexKeys([unit('IT')]).byCompact.size).toBe(0);
  });
});

describe('unitByName', () => {
  const words = new Map([['A', ['kafka', 'event', 'streaming', 'platform']], ['B', ['customer', 'portal']], ['C', ['customer', 'portal', 'partner']]]);
  it('the one unit the name fits', () => {
    expect(unitByName(res('r', 'PRJ-Kafka-Platform'), words)).toEqual({ key: 'A' });
  });
  it('two units → ambiguous', () => {
    expect(unitByName(res('r', 'Customer Portal Members'), words)).toEqual({ ambiguous: true });
  });
  it('no unit, or a name of only noise words → null', () => {
    expect(unitByName(res('r', 'Something else'), words)).toBeNull();
    expect(unitByName(res('r', 'PRJ Team Members 2024'), words)).toBeNull();
  });
});

describe('assignResources', () => {
  const units = [unit('PRJ-25026', 'Identity Governance rollout'), unit('PRJ-24023', 'Kafka event streaming platform'), unit('PRJ-25032', 'London office move')];
  const rows = [
    res('g1', 'PRJ-25026 IGA'),
    res('g1', 'PRJ-25026 IGA'), // the same candidate twice (two lookups found it)
    res('g2', 'PRJ-Kafka-Platform'),
    res('g3', 'PRJ-25026 Kafka Platform'), // carries a key: never matched by name to another unit
    res('g4', 'Unrelated'),
  ];

  it('by key first, then by name for what carried no key', () => {
    const { found, stats } = assignResources(units, rows, { byName: true });
    expect(found.get('PRJ-25026')).toEqual(['g1', 'g3']);
    expect(found.get('PRJ-24023')).toEqual(['g2']);
    expect(found.has('PRJ-25032')).toBe(false);
    expect(stats).toMatchObject({ resources: 3, byKey: 2, byNumber: 0, byName: 1, ambiguous: 0, unitsWith: 2, unitsWithout: 1 });
    expect(stats.unitsWithoutSamples).toEqual([{ key: 'PRJ-25032', unit: 'London office move' }]);
    expect(stats.nameSamples).toEqual([{ key: 'PRJ-24023', unit: 'Kafka event streaming platform', resource: 'PRJ-Kafka-Platform', resourceType: 'Group', system: 'Entra ID', how: 'name' }]);
    expect(stats.samples.map(s => s.resource)).toEqual(['PRJ-25026 IGA', 'PRJ-25026 Kafka Platform']);
  });

  it('without byName a name never matches', () => {
    const { found, stats } = assignResources(units, rows);
    expect(found.has('PRJ-24023')).toBe(false);
    expect(stats.byName).toBe(0);
  });

  it('counts by number apart and records an ambiguous name', () => {
    const two = [unit('PRJ-11111', 'Customer portal'), unit('PRJ-22222', 'Customer portal partner')];
    const { found, stats } = assignResources(two, [res('n', '11111 docs'), res('a', 'Customer Portal')], { byName: true });
    expect(found.get('PRJ-11111')).toEqual(['n']);
    expect(stats).toMatchObject({ byNumber: 1, byKey: 0, ambiguous: 1, byName: 0 });
    expect(stats.ambiguousSamples).toEqual([{ resource: 'Customer Portal', resourceType: 'Group' }]);
  });

  it('keeps at most MAX_SAMPLES samples but counts every match', () => {
    const many = Array.from({ length: MAX_SAMPLES + 5 }, (_, i) => unit(`PRJ-${10000 + i}`));
    const r = many.map((u, i) => res(`r${i}`, u.key));
    const { stats } = assignResources(many, r);
    expect(stats.byKey).toBe(MAX_SAMPLES + 5);
    expect(stats.samples).toHaveLength(MAX_SAMPLES);
  });
});

describe('fragmentOf', () => {
  it('the longest run with a digit, else the longest run; null when unsearchable', () => {
    expect(fragmentOf('PRJ-25026')).toBe('25026');
    expect(fragmentOf('ABCDEF-12')).toBe('abcdef');
    expect(fragmentOf('AB-123-XYZW')).toBe('123');
    expect(fragmentOf('Finance')).toBe('finance');
    expect(fragmentOf('IT')).toBeNull();
    expect(fragmentOf('a-b-c-d')).toBeNull();
  });
});

describe('loadResourceCandidates / findResources', () => {
  it('looks up each fragment once, leaving ownership resources out', async () => {
    const db = { query: vi.fn(async () => ({ rows: [res('g1', 'PRJ-25026 x')] })) };
    const rows = await loadResourceCandidates(db, [unit('PRJ-25026'), unit('PRJ-25026'), unit('IT')]);
    expect(rows).toHaveLength(1);
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(db.query).toHaveBeenCalledWith(FRAGMENT_SQL, [['25026']]);
    expect(FRAGMENT_SQL).toContain(`NOT IN ${OWNERSHIP_TYPES_SQL}`);
  });

  it('by name also asks the name query, for names with a significant word only', async () => {
    const db = { query: vi.fn(async (sql) => ({ rows: sql === NAME_SQL ? [res('g2', 'PRJ-Kafka-Platform')] : [] })) };
    const rows = await loadResourceCandidates(db, [unit('PRJ-24023', 'Kafka platform'), unit('PRJ-24024', 'Team 2024')], { byName: true });
    expect(db.query).toHaveBeenLastCalledWith(NAME_SQL, [['Kafka platform']]);
    expect(rows.map(r => r.id)).toEqual(['g2']);
  });

  it('asks nothing when no key is searchable and no name is asked for', async () => {
    const db = { query: vi.fn() };
    expect(await loadResourceCandidates(db, [unit('IT')])).toEqual([]);
    expect(await loadResourceCandidates(db, [unit('IT', 'PRJ 2024')], { byName: true })).toEqual([]);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('findResources = candidates, then assignment', async () => {
    const db = { query: vi.fn(async () => ({ rows: [res('g1', 'prj_25026')] })) };
    const { found, stats } = await findResources(db, [unit('PRJ-25026')]);
    expect(found.get('PRJ-25026')).toEqual(['g1']);
    expect(stats.byKey).toBe(1);
  });
});
