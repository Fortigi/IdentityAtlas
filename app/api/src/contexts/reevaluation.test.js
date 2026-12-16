// Access to re-evaluate — the rules and how the reads are put together. The
// holding signal, the former members and the explaining contexts have their own
// tests; the SQL here runs in contract-tests/contextReevaluation.contract.test.js.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./employmentHistory.js', () => ({ loadFormerEmployment: vi.fn() }));
vi.mock('./contextLinks.js', () => ({ loadContextLinks: vi.fn() }));
vi.mock('./resourceLinks.js', async (orig) => ({ ...(await orig()), loadResourceLinks: vi.fn() }));
import { loadFormerEmployment } from './employmentHistory.js';
import { loadContextLinks } from './contextLinks.js';
import { loadResourceLinks } from './resourceLinks.js';
import {
  parseReevaluationQuery, pastGrace, groupHoldings, explain, buildFlags, loadReevaluation,
  HELD_SQL, MEMBERSHIP_SQL, DEFAULT_GRACE, MAX_GRACE, RESOURCE_LIMIT, FLAG_LEVELS,
} from './reevaluation.js';

const TODAY = '2026-12-16';
const former = (identityId, to, next = null) => ({ identityId, displayName: `P ${identityId}`, employment: { from: '2020-01-01', to, stints: 1, jobTitle: null, by: 'unit', next } });
const link = (resourceId, strength, level, over = {}) => ({
  resourceId, displayName: `R ${resourceId}`, resourceType: 'Group', system: 'Entra ID', holders: 10, otherHolders: 0, share: 1, otherShare: 0, lift: null, strength, level, ...over,
});

describe('parseReevaluationQuery', () => {
  it('defaults: 30 days of grace, strong links only, 50 flags', () => {
    expect(parseReevaluationQuery()).toEqual({ grace: 30, level: 'strong', limit: 50 });
    expect(parseReevaluationQuery({ grace: 'x', level: '', limit: '' })).toEqual({ grace: DEFAULT_GRACE, level: 'strong', limit: 50 });
  });
  it('keeps the numbers in range; no grace at all is allowed', () => {
    expect(parseReevaluationQuery({ grace: '0', limit: '0' })).toMatchObject({ grace: 0, limit: 1 });
    expect(parseReevaluationQuery({ grace: '-3', limit: '999' })).toMatchObject({ grace: 0, limit: 200 });
    expect(parseReevaluationQuery({ grace: '9999' }).grace).toBe(MAX_GRACE);
    expect(parseReevaluationQuery({ grace: '90', limit: '7' })).toMatchObject({ grace: 90, limit: 7 });
  });
  it('takes moderate, refuses any other level', () => {
    expect(parseReevaluationQuery({ level: 'moderate' }).level).toBe('moderate');
    expect(parseReevaluationQuery({ level: 'weak' })).toEqual({ error: 'level must be strong or moderate' });
    expect(parseReevaluationQuery({ level: 'toString' })).toEqual({ error: 'level must be strong or moderate' });
    expect(FLAG_LEVELS).toEqual({ strong: ['strong'], moderate: ['strong', 'moderate'] });
  });
});

describe('pastGrace', () => {
  it('considers who left at least `grace` days ago, with the number of days; counts the others', () => {
    const out = pastGrace([former('a', '2026-11-16'), former('b', '2026-11-17'), former('c', '2024-12-16')], TODAY, 30);
    expect(out.considered.map(p => [p.identityId, p.daysSince])).toEqual([['a', 30], ['c', 730]]);
    expect(out.inGrace).toBe(1);
  });
  it('without grace everyone counts, also who left today; nobody gives nothing', () => {
    expect(pastGrace([former('a', TODAY)], TODAY, 0)).toMatchObject({ considered: [{ identityId: 'a', daysSince: 0 }], inGrace: 0 });
    expect(pastGrace([], TODAY, 30)).toEqual({ considered: [], inGrace: 0 });
  });
});

describe('groupHoldings', () => {
  it('one holding per person and resource, with every account that holds it and how', () => {
    expect(groupHoldings([
      { identityId: 'a', resourceId: 'r1', principalId: 'p1', assignmentType: 'Direct' },
      { identityId: 'a', resourceId: 'r1', principalId: 'p2', assignmentType: 'Indirect' },
      { identityId: 'a', resourceId: 'r2', principalId: 'p1', assignmentType: 'Indirect' },
      { identityId: 'b', resourceId: 'r1', principalId: 'p3', assignmentType: 'Direct' },
    ])).toEqual([
      { identityId: 'a', resourceId: 'r1', accounts: [{ principalId: 'p1', assignmentType: 'Direct' }, { principalId: 'p2', assignmentType: 'Indirect' }] },
      { identityId: 'a', resourceId: 'r2', accounts: [{ principalId: 'p1', assignmentType: 'Indirect' }] },
      { identityId: 'b', resourceId: 'r1', accounts: [{ principalId: 'p3', assignmentType: 'Direct' }] },
    ]);
    expect(groupHoldings([])).toEqual([]);
  });
});

describe('explain', () => {
  const person = { displayName: 'Carla', daysSince: 44, employment: { to: '2026-11-02' } };
  it('names the link with its numbers, and when the person left', () => {
    expect(explain({ person, unit: 'IT', link: { displayName: 'DEP-IT', level: 'strong', holders: 66, members: 68, share: 0.971, otherShare: 0.004 } }))
      .toBe('DEP-IT is strongly linked to IT: 66 of its 68 members hold it (97%), against 0% of the rest of its tree. Carla left IT 44 days ago (2026-11-02) and is in no other unit whose members typically hold it.');
  });
  it('says moderately for a moderate link, one day in the singular, and nothing about a tree with nobody else', () => {
    expect(explain({ person: { ...person, daysSince: 1 }, unit: 'IT', link: { displayName: 'App', level: 'moderate', holders: 5, members: 10, share: 0.5, otherShare: null } }))
      .toBe('App is moderately linked to IT: 5 of its 10 members hold it (50%). Carla left IT 1 day ago (2026-11-02) and is in no other unit whose members typically hold it.');
  });
});

describe('buildFlags', () => {
  const people = new Map([['a', { ...former('a', '2026-11-02', { department: 'Security' }), daysSince: 44 }], ['b', { ...former('b', '2024-09-11'), daysSince: 826 }]]);
  const links = new Map([['dep', { ...link('dep', 0.9, 'strong'), members: 10 }], ['app', { ...link('app', 0.6, 'strong'), members: 10 }]]);
  const holding = (identityId, resourceId) => ({ identityId, resourceId, accounts: [{ principalId: `acc-${identityId}`, assignmentType: 'Direct' }] });

  it('a holding nobody explains is a flag with the person, the resource, the link and the accounts', () => {
    const { flags, explained } = buildFlags([holding('a', 'dep')], people, links, new Map(), 'IT');
    expect(explained).toBe(0);
    expect(flags).toEqual([{
      identityId: 'a', displayName: 'P a', left: '2026-11-02', daysSince: 44, next: { department: 'Security' },
      resource: { id: 'dep', displayName: 'R dep', resourceType: 'Group', system: 'Entra ID' },
      link: { strength: 0.9, level: 'strong', holders: 10, members: 10, share: 1, otherShare: 0 },
      accounts: [{ principalId: 'acc-a', assignmentType: 'Direct' }],
      explanation: 'R dep is strongly linked to IT: 10 of its 10 members hold it (100%), against 0% of the rest of its tree. P a left IT 44 days ago (2026-11-02) and is in no other unit whose members typically hold it.',
    }]);
  });

  it('a holding a context explains for that person is counted, not flagged; for another person it still is', () => {
    const { flags, explained } = buildFlags([holding('a', 'dep'), holding('b', 'dep'), holding('a', 'app')], people, links, new Map([['dep', new Set(['a'])]]), 'IT');
    expect(explained).toBe(1);
    expect(flags.map(f => [f.identityId, f.resource.id])).toEqual([['b', 'dep'], ['a', 'app']]);
  });

  it('strongest link first; then who left longest ago; then by name', () => {
    const more = new Map([...people, ['c', { ...former('c', '2024-09-11'), displayName: 'A first', daysSince: 826 }]]);
    const { flags } = buildFlags([holding('a', 'app'), holding('a', 'dep'), holding('b', 'dep'), holding('c', 'dep')], more, links, new Map(), 'IT');
    expect(flags.map(f => [f.identityId, f.resource.id])).toEqual([['c', 'dep'], ['b', 'dep'], ['a', 'dep'], ['a', 'app']]);
  });
});

describe('loadReevaluation', () => {
  const ctx = { id: 'ctx-1', displayName: 'IT', targetType: 'Identity' };
  const formerMap = (...rows) => new Map(rows.map(r => [`identityId:${r.identityId}`, r]));
  const held = (identityId, resourceId, assignmentType = 'Direct') => ({ identityId, resourceId, principalId: `acc-${identityId}`, assignmentType });
  let db;

  beforeEach(() => {
    loadFormerEmployment.mockReset(); loadContextLinks.mockReset(); loadResourceLinks.mockReset();
    db = { query: vi.fn(async () => ({ rows: [] })) };
    loadFormerEmployment.mockResolvedValue(formerMap(former('a', '2026-11-02', { department: 'Security' }), former('b', '2024-09-11'), former('new', '2026-12-10')));
    loadResourceLinks.mockResolvedValue({ members: 10, others: 90, rootId: 'root-1', links: [link('dep', 0.9, 'strong'), link('app', 0.4, 'moderate'), link('all', 0, 'weak')] });
    loadContextLinks.mockResolvedValue({ links: [] });
  });
  const scene = ({ heldRows, members = [] }) => db.query.mockImplementation(async (text) => {
    if (text === HELD_SQL) return { rows: heldRows };
    if (text === MEMBERSHIP_SQL) return { rows: members };
    return { rows: [] };
  });

  it('asks only for the strongly linked resources the considered former members hold', async () => {
    scene({ heldRows: [held('a', 'dep'), held('b', 'dep')] });
    const out = await loadReevaluation(db, ctx, {}, TODAY);
    expect(loadFormerEmployment).toHaveBeenCalledWith(db, ctx);
    expect(loadResourceLinks).toHaveBeenCalledWith(db, ctx, { limit: 200 });
    expect(db.query).toHaveBeenCalledWith(HELD_SQL, [['a', 'b'], ['dep']]);
    expect(loadContextLinks.mock.calls).toEqual([[db, 'dep', { limit: 200 }]]);
    expect(out).toMatchObject({
      rootId: 'root-1', grace: 30, level: 'strong', since: '2026-11-16', linked: 1,
      former: { total: 3, inGrace: 1, considered: 2 }, resources: 1, resourcesTruncated: false, explained: 0, total: 2, truncated: false,
    });
    expect(out.flags.map(f => [f.identityId, f.resource.id, f.link.members])).toEqual([['b', 'dep', 10], ['a', 'dep', 10]]);
    // Nobody explains it, so membership is not read.
    expect(db.query.mock.calls.filter(c => c[0] === MEMBERSHIP_SQL)).toHaveLength(0);
  });

  it('level=moderate includes the moderately linked resources, never the weak ones', async () => {
    scene({ heldRows: [held('a', 'app')] });
    const out = await loadReevaluation(db, ctx, { level: 'moderate' }, TODAY);
    expect(db.query).toHaveBeenCalledWith(HELD_SQL, [['a', 'b'], ['dep', 'app']]);
    expect(out).toMatchObject({ linked: 2, resources: 1, total: 1 });
    expect(out.flags[0].link.level).toBe('moderate');
  });

  it('who sits in a context that explains the resource (moderate or stronger) is not flagged', async () => {
    loadContextLinks.mockResolvedValue({ links: [
      { contextId: 'c-sec', level: 'moderate' }, { contextId: 'c-it', level: 'strong' }, { contextId: 'c-weak', level: 'weak' }, { contextId: 'c-none', level: null },
    ] });
    scene({ heldRows: [held('a', 'dep'), held('b', 'dep')], members: [{ contextId: 'c-sec', identityId: 'a' }, { contextId: 'c-weak', identityId: 'b' }] });
    const out = await loadReevaluation(db, ctx, {}, TODAY);
    expect(db.query).toHaveBeenCalledWith(MEMBERSHIP_SQL, [['c-sec', 'c-it'], ['a', 'b']]);
    expect(out).toMatchObject({ explained: 1, total: 1 });
    expect(out.flags.map(f => f.identityId)).toEqual(['b']);
  });

  it('an explanation holds for its own resource only', async () => {
    loadResourceLinks.mockResolvedValue({ members: 10, others: 90, rootId: 'root-1', links: [link('dep', 0.9, 'strong'), link('lic', 0.8, 'strong')] });
    loadContextLinks.mockImplementation(async (_db, resourceId) => ({ links: resourceId === 'lic' ? [{ contextId: 'c-sec', level: 'strong' }] : [] }));
    scene({ heldRows: [held('a', 'dep'), held('a', 'lic')], members: [{ contextId: 'c-sec', identityId: 'a' }] });
    const out = await loadReevaluation(db, ctx, {}, TODAY);
    expect(out.flags.map(f => f.resource.id)).toEqual(['dep']);
    expect(out.explained).toBe(1);
  });

  it('limit cuts the flags and says so; the total stays', async () => {
    scene({ heldRows: [held('a', 'dep'), held('b', 'dep')] });
    const out = await loadReevaluation(db, ctx, { limit: '1' }, TODAY);
    expect(out).toMatchObject({ total: 2, truncated: true });
    expect(out.flags).toHaveLength(1);
  });

  it('examines at most fifty resources, the strongest links first, and says when there were more', async () => {
    const many = Array.from({ length: RESOURCE_LIMIT + 2 }, (_, i) => link(`r${String(i).padStart(2, '0')}`, 0.9, 'strong'));
    loadResourceLinks.mockResolvedValue({ members: 10, others: 90, rootId: 'root-1', links: many });
    scene({ heldRows: many.map(l => held('a', l.resourceId)) });
    const out = await loadReevaluation(db, ctx, { limit: '200' }, TODAY);
    expect(out).toMatchObject({ resources: 50, resourcesTruncated: true, total: 50 });
    expect(loadContextLinks).toHaveBeenCalledTimes(50);
    expect(out.flags.some(f => f.resource.id === 'r50')).toBe(false);
  });

  it('nobody past the grace period: nothing else is read', async () => {
    loadFormerEmployment.mockResolvedValue(formerMap(former('new', '2026-12-10')));
    const out = await loadReevaluation(db, ctx, {}, TODAY);
    expect(out).toEqual({
      rootId: null, linked: 0, grace: 30, level: 'strong', since: '2026-11-16', former: { total: 1, inGrace: 1, considered: 0 },
      resources: 0, resourcesTruncated: false, explained: 0, total: 0, truncated: false, flags: [],
    });
    expect(loadResourceLinks).not.toHaveBeenCalled();
    expect(db.query).not.toHaveBeenCalled();
  });

  it('no linked resource at the asked level: the tree is known, nothing is held up', async () => {
    loadResourceLinks.mockResolvedValue({ members: 10, others: 90, rootId: 'root-1', links: [link('all', 0, 'weak')] });
    const out = await loadReevaluation(db, ctx, {}, TODAY);
    expect(out).toMatchObject({ rootId: 'root-1', linked: 0, total: 0, flags: [], former: { considered: 2 } });
    expect(db.query).not.toHaveBeenCalled();
  });

  it('linked resources nobody of them holds: no flags, no context is scored', async () => {
    scene({ heldRows: [] });
    const out = await loadReevaluation(db, ctx, {}, TODAY);
    expect(out).toMatchObject({ linked: 1, resources: 0, total: 0, explained: 0 });
    expect(loadContextLinks).not.toHaveBeenCalled();
  });

  it('a shorter grace period brings the recent leaver in', async () => {
    scene({ heldRows: [] });
    const out = await loadReevaluation(db, ctx, { grace: '6' }, TODAY);
    expect(out.former).toEqual({ total: 3, inGrace: 0, considered: 3 });
    expect(out.since).toBe('2026-12-10');
  });

  it('refuses a level it does not know before reading anything', async () => {
    expect(await loadReevaluation(db, ctx, { level: 'weak' }, TODAY)).toEqual({ error: 'level must be strong or moderate' });
    expect(loadFormerEmployment).not.toHaveBeenCalled();
  });

  it('uses today (UTC) when no day is given', async () => {
    loadFormerEmployment.mockResolvedValue(new Map());
    const out = await loadReevaluation(db, ctx, { grace: '0' });
    expect(out.since).toBe(new Date().toISOString().slice(0, 10));
  });
});

describe('the statements', () => {
  it('holding now is effective access on any of the person\'s accounts', () => {
    expect(HELD_SQL).toContain(`ra."deletedAt" IS NULL AND ra."assignmentType" IN ('Direct','Indirect')`);
    expect(HELD_SQL).toContain(`im."identityId" = ANY($1::uuid[]) AND ra."resourceId" = ANY($2::uuid[])`);
  });
  it('membership counts the context and everything under it, for the person and their accounts', () => {
    expect(MEMBERSHIP_SQL).toContain('JOIN "Contexts" c ON c."parentContextId" = d.id');
    expect(MEMBERSHIP_SQL).toContain('SELECT im."principalId", im."identityId" FROM "IdentityMembers" im');
  });
});
