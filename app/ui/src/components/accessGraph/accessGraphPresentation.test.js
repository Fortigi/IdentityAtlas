import { describe, it, expect } from 'vitest';
import { accessGraphFindings } from './accessGraphFindings';
import { layoutGraph } from './accessGraphLayout';
import {
  REL_STYLES, relStyle, relText, edgeText, SYNC_ROLE_TEXT, nodeLook, typeLabel, clusterLabel, detailTarget, isNonHumanAccount, API_KIND, howLine, holdsOf,
  clusterListUrl, clusterListTitle, clusterListItems, canCentre, sideCaptions,
} from './accessGraphPresentation';
import { contrastRatio } from '@ui/utils/colors';

const hex = (h) => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16) });

describe('relation styles', () => {
  it('every relation colour reads as a label on its background, light and dark (AA, 4.5:1)', () => {
    for (const [rel, s] of Object.entries(REL_STYLES)) {
      expect(contrastRatio(hex(s.light), hex('#ffffff')), `${rel} light`).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(hex(s.dark), hex('#111827')), `${rel} dark`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('an unknown relation still draws, as "Related"', () => {
    expect(relStyle('somethingNew').label).toBe('Related');
  });
  it('an account link reads "Has account" in a path', () => {
    expect(relText('account')).toBe('Has account');
    expect(relText('governed')).toBe('Governed');
  });

  it('a synced line says where the account is synced from; others say their relation', () => {
    const byKey = new Map([['principal:ad', { system: 'Active Directory' }], ['principal:x', {}]]);
    expect(edgeText({ rel: 'synced', source: 'principal:ad' }, byKey)).toBe('Synced from Active Directory');
    // Without a system name, or without a source, it falls back to the relation.
    expect(edgeText({ rel: 'synced', source: 'principal:x' }, byKey)).toBe('Synced copy');
    expect(edgeText({ rel: 'same', source: 'context:ppl' }, byKey)).toBe('Same unit');
    expect(edgeText({ rel: 'synced' }, byKey)).toBe('Synced copy');
    expect(edgeText({ rel: 'account', source: 'principal:ad' }, byKey)).toBe('Has account');
    expect(SYNC_ROLE_TEXT).toEqual({ source: 'Source', copy: 'Synced copy' });
  });
});

describe('node looks', () => {
  it.each([
    [{ kind: 'principal', type: 'User' }, 'Account'],
    [{ kind: 'principal' }, 'Account'],
    [{ kind: 'principal', type: 'ServicePrincipal' }, 'Service Principal'],
    [{ kind: 'identity' }, 'Person'],
    [{ kind: 'resource', type: 'BusinessRole' }, 'Business Role'],
    [{ kind: 'cluster', memberKind: 'principal' }, 'Accounts'],
    [{ kind: 'cluster', memberKind: 'resource' }, 'Resources'],
    [{ kind: 'system', type: 'EntraID' }, 'System · EntraID'],
    [{ kind: 'system', type: null }, 'System'],
  ])('%o reads as %s', (node, label) => {
    expect(typeLabel(node)).toBe(label);
  });

  it('families get their own icon; an unknown resource type falls back to the cube', () => {
    const icon = (node) => nodeLook(node).icon;
    expect(icon({ kind: 'resource', type: 'Group' })).not.toBe(icon({ kind: 'resource', type: 'BusinessRole' }));
    expect(icon({ kind: 'resource', type: 'AppRole' })).toBe(icon({ kind: 'resource', type: 'DelegatedPermission' }));
    expect(icon({ kind: 'resource', type: 'EntraDirectoryRole' })).not.toBe(icon({ kind: 'resource', type: 'AppRole' }));
    expect(icon({ kind: 'resource', type: 'AzureRoleAssignment' })).not.toBe(icon({ kind: 'resource', type: 'AppRole' }));
    expect(icon({ kind: 'resource', type: 'SapTransaction' })).toBe(icon({ kind: 'resource' }));
    expect(icon({ kind: 'principal', type: 'ManagedIdentity' })).toBe(icon({ kind: 'principal', type: 'AIAgent' }));
  });

  it('a system is a card of its own: a database in cyan, the In system line in a colour of its own', () => {
    const look = nodeLook({ kind: 'system', type: 'EntraID' });
    expect(look.chip).toContain('bg-cyan-100');
    for (const other of [{ kind: 'resource' }, { kind: 'context' }, { kind: 'principal' }, { kind: 'identity' }]) {
      expect(nodeLook(other).icon).not.toBe(look.icon);
    }
    expect(relStyle('inSystem')).toMatchObject({ label: 'In system', dash: '2 3' });
    expect(relText('inSystem')).toBe('In system');
    // Not a page of its own, and not a centre the API walks from.
    expect(detailTarget({ kind: 'system' })).toBeNull();
    expect(canCentre({ kind: 'system' })).toBe(false);
  });

  it('only service-type accounts count as non-human', () => {
    expect(isNonHumanAccount({ kind: 'principal', type: 'ManagedIdentity' })).toBe(true);
    expect(isNonHumanAccount({ kind: 'principal', type: 'User' })).toBe(false);
    expect(isNonHumanAccount({ kind: 'resource', type: 'ServicePrincipal' })).toBe(false);
  });

  it('a cluster names what it holds, and how many are left once opened', () => {
    expect(clusterLabel({ memberKind: 'principal', count: 111 })).toBe('111 accounts');
    expect(clusterLabel({ memberKind: 'resource', count: 3, opened: true })).toBe('3 more resources');
    // Who reports to the centre is named for what they are to it.
    expect(clusterLabel({ memberKind: 'principal', count: 12, side: 'up', rel: 'manager' })).toBe('12 direct reports');
    expect(clusterLabel({ memberKind: 'principal', count: 4, side: 'up', rel: 'manager', opened: true })).toBe('4 more direct reports');
    expect(clusterLabel({ memberKind: 'principal', count: 12, side: 'down', rel: 'manager' })).toBe('12 accounts');
  });

  it('each node opens the detail page of its kind', () => {
    expect(detailTarget({ kind: 'principal' })).toBe('user');
    expect(detailTarget({ kind: 'identity' })).toBe('identity');
    expect(detailTarget({ kind: 'resource', type: 'BusinessRole' })).toBe('access-package');
    expect(detailTarget({ kind: 'resource', type: 'Group' })).toBe('resource');
    expect(detailTarget({ kind: 'cluster' })).toBeNull();
    expect(API_KIND['access-package']).toBe('resource');
  });
});

describe('howLine', () => {
  const e = (rel) => ({ from: 'a', to: 'b', rel });
  it('names a one-step holder by its relation', () => {
    expect(howLine([[e('eligible')]], 'up')).toBe('Eligible — one step');
    expect(howLine([[e('direct')]], 'down')).toBe('Given directly');
  });
  it('counts the steps in between and the number of paths', () => {
    expect(howLine([[e('direct'), e('direct')], [e('direct'), e('direct'), e('contains')]], 'up')).toBe('Indirect — 1 step in between, 2 paths');
    expect(howLine([[e('direct'), e('direct'), e('direct')]], 'up')).toBe('Indirect — 2 steps in between');
  });
  it('says so when nothing drawn links it', () => {
    expect(howLine([], 'up')).toMatch(/Not linked/);
  });
});

describe('accessGraphFindings', () => {
  const node = (key, extra = {}) => ({ key, kind: key.split(':')[0], label: key.split(':')[1], ...extra });
  const graph = {
    focus: 'resource:f',
    nodes: [node('resource:f'), node('principal:ines'), node('resource:sd'), node('principal:scan', { type: 'ServicePrincipal' }),
      node('principal:mira'), node('resource:c'), node('resource:fe'), node('principal:far')],
    edges: [
      { from: 'principal:ines', to: 'resource:f', rel: 'direct' },
      { from: 'principal:ines', to: 'resource:sd', rel: 'direct' },
      { from: 'resource:sd', to: 'resource:f', rel: 'direct' },
      { from: 'principal:scan', to: 'resource:f', rel: 'direct' },
      { from: 'principal:mira', to: 'resource:f', rel: 'eligible' },
      { from: 'principal:far', to: 'resource:c', rel: 'direct' },
      { from: 'resource:c', to: 'resource:fe', rel: 'direct' },
      { from: 'resource:fe', to: 'resource:f', rel: 'direct' },
    ],
  };
  const notes = accessGraphFindings(graph, layoutGraph(graph));

  it('notes an account that gets it more than one way, and points at it', () => {
    expect(notes).toContainEqual({ key: 'principal:ines', text: 'ines gets it 2 ways.' });
  });
  it('notes non-human accounts, eligible holders and a long chain', () => {
    expect(notes.map(x => x.text)).toEqual([
      'ines gets it 2 ways.',
      '1 service principal or managed identity gets it.',
      '1 holder is only eligible (not active yet).',
      'The longest route is 3 steps, from far.',
    ]);
  });
  it('a system card is no step on a route: it neither lengthens one nor is named as its start', () => {
    const withSys = (g) => ({
      ...g,
      nodes: [...g.nodes, { key: 'system:up:e', kind: 'system', label: 'Entra ID' }],
      edges: [...g.edges, ...g.nodes.filter(n => n.kind === 'principal').map(n => ({ from: 'system:up:e', to: n.key, rel: 'inSystem' }))],
    });
    const sysNotes = accessGraphFindings(withSys(graph), layoutGraph(withSys(graph)));
    expect(sysNotes.at(-1)).toEqual({ key: 'principal:far', text: 'The longest route is 3 steps, from far.' });
    // Two steps plus a system card is three columns, but still two steps: no note.
    const two = { focus: 'resource:f', nodes: [node('resource:f'), node('resource:g'), node('principal:a')],
      edges: [{ from: 'principal:a', to: 'resource:g', rel: 'direct' }, { from: 'resource:g', to: 'resource:f', rel: 'direct' }] };
    const twoLayout = layoutGraph(withSys(two));
    expect(twoLayout.upCols).toBe(3);
    expect(accessGraphFindings(withSys(two), twoLayout)).toEqual([]);
  });
  it('says nothing about a plain graph', () => {
    const plain = { focus: 'resource:f', nodes: [node('resource:f'), node('principal:a')], edges: [{ from: 'principal:a', to: 'resource:f', rel: 'direct' }] };
    expect(accessGraphFindings(plain, layoutGraph(plain))).toEqual([]);
  });
});

describe('the list behind a stacked card', () => {
  it('asks the anchor for one side and one relation', () => {
    expect(clusterListUrl({ anchor: 'principal:a b', side: 'down', rel: 'governed' }))
      .toBe('/api/access-graph/principal/a%20b/cluster?side=down&rel=governed');
  });
  it('is titled by its side and relation', () => {
    expect(clusterListTitle({ side: 'up', rel: 'owner' }, 'Finance')).toBe('Who has Finance — Owner');
    expect(clusterListTitle({ side: 'down', rel: 'direct' }, 'Ines')).toBe('What Ines gives — Direct');
    expect(clusterListTitle({ side: 'up', rel: 'manager' }, 'Carla Cash')).toBe('Who reports to Carla Cash');
  });
  it('each row opens the detail page of its kind', () => {
    expect(clusterListItems([{ key: 'resource:r', kind: 'resource', id: 'r', label: 'Sales', type: 'BusinessRole' }]))
      .toEqual([{ key: 'resource:r', label: 'Sales', kind: 'item', entityKind: 'access-package', entityId: 'r', resourceType: 'BusinessRole' }]);
  });
});

describe('where the centre belongs', () => {
  it('a context reads as its type, opens the context page, and can be the centre', () => {
    const ctx = { kind: 'context', type: 'Department' };
    expect(typeLabel(ctx)).toBe('Department');
    expect(typeLabel({ kind: 'context' })).toBe('Context');
    // A catalog is named as the app names it, not as the source does.
    expect(typeLabel({ kind: 'context', type: 'AccessPackageCatalog', category: 'Catalog' })).toBe('Role portfolio');
    expect(nodeLook({ kind: 'context', type: 'AccessPackageCatalog', category: 'Catalog' }).type).toBe('Role portfolio');
    expect(typeLabel({ kind: 'context', type: 'Department', category: 'OrganizationalUnit' })).toBe('Department');
    // What its members are reads apart the two halves of one unit (a project's people and its resources).
    expect(typeLabel({ kind: 'context', type: 'OrgUnit', holds: 'Identity' })).toBe('Org Unit · people');
    expect(typeLabel({ kind: 'context', type: 'OrgUnit', holds: 'Principal' })).toBe('Org Unit · accounts');
    expect(typeLabel({ kind: 'context', type: 'OrgUnit', holds: 'Resource' })).toBe('Org Unit · resources');
    expect(typeLabel({ kind: 'context', type: 'Department', holds: 'System' })).toBe('Department');
    const person = nodeLook({ kind: 'identity' });
    expect(holdsOf({ kind: 'context', holds: 'Identity' }).look).toEqual({ icon: person.icon, chip: person.chip });
    expect(holdsOf({ kind: 'context', holds: 'Resource' }).look.icon).toBe(nodeLook({ kind: 'resource', type: 'Folder' }).icon);
    expect(holdsOf({ kind: 'resource', holds: 'Identity' })).toBeNull();
    expect(holdsOf({ kind: 'context' })).toBeNull();
    expect(holdsOf(null)).toBeNull();
    expect(nodeLook(ctx).icon).not.toBe(nodeLook({ kind: 'resource' }).icon);
    expect(detailTarget(ctx)).toBe('context');
    expect(['resource', 'principal', 'identity', 'context'].every(kind => canCentre({ kind }))).toBe(true);
    expect(canCentre({ kind: 'cluster' })).toBe(false);
    expect(API_KIND.context).toBe('context');
  });
  it('a manager one step out reads as "Reports to", a direct grant as "Given directly"', () => {
    const e = (rel) => [[{ from: 'a', to: 'b', rel }]];
    expect(howLine(e('manager'), 'down')).toBe('Reports to — one step');
    expect(howLine(e('inContext'), 'down')).toBe('In context — one step');
    expect(howLine(e('direct'), 'down')).toBe('Given directly');
  });
  it('only the belong-relations are marked as such', () => {
    expect(Object.keys(REL_STYLES).filter(r => REL_STYLES[r].belongs)).toEqual(['inContext', 'manager']);
  });
});

describe('a context at the centre', () => {
  it('names its four parts', () => {
    expect(sideCaptions('context:c', [])).toEqual({ top: 'WHO ANSWERS FOR IT', left: 'WHERE IT SITS', right: 'MEMBERS', bottom: 'SUB-UNITS' });
  });
  it('anything else says where it belongs only when the centre itself belongs somewhere', () => {
    expect(sideCaptions('resource:f', [{ from: 'resource:f', to: 'context:c', rel: 'inContext' }]).down).toBe('WHAT IT GIVES · WHERE IT BELONGS');
    expect(sideCaptions('resource:f', [{ from: 'resource:x', to: 'context:c', rel: 'inContext' }]).down).toBe('WHAT IT GIVES');
    expect(sideCaptions('resource:f', []).up).toBe('WHO ENDS UP WITH IT');
    // An account's direct reports, alone or next to the person behind it.
    const reports = { from: 'principal:r', to: 'principal:c', rel: 'manager' };
    expect(sideCaptions('principal:c', [reports]).up).toBe('DIRECT REPORTS');
    expect(sideCaptions('principal:c', [reports, { from: 'identity:i', to: 'principal:c', rel: 'account' }]).up).toBe('WHO ENDS UP WITH IT · DIRECT REPORTS');
    // Its own manager is a line out of it, not a report.
    expect(sideCaptions('principal:c', [{ from: 'principal:c', to: 'principal:m', rel: 'manager' }]).up).toBe('WHO ENDS UP WITH IT');
  });
  it('Accountable and Responsible are drawn apart from membership, and readable', () => {
    expect(relText('accountable')).toBe('Accountable');
    expect(relText('responsible')).toBe('Responsible');
    expect(REL_STYLES.accountable.light).not.toBe(REL_STYLES.inContext.light);
    expect(REL_STYLES.responsible.dash).not.toBe(REL_STYLES.accountable.dash);
  });
  it('a stacked card names its kind: accounts, persons, contexts or resources', () => {
    expect(clusterLabel({ memberKind: 'identity', count: 12 })).toBe('12 persons');
    expect(clusterLabel({ memberKind: 'context', count: 30, opened: true })).toBe('30 more contexts');
    expect(typeLabel({ kind: 'cluster', memberKind: 'identity' })).toBe('Persons');
    expect(typeLabel({ kind: 'cluster', memberKind: 'resource' })).toBe('Resources');
    expect(typeLabel({ kind: 'cluster', memberKind: 'unknown' })).toBe('Resources');
  });
  it('the list asks for one kind, and is titled after the context', () => {
    expect(clusterListUrl({ anchor: 'context:c1', side: 'up', rel: 'inContext', memberKind: 'resource' }))
      .toBe('/api/access-graph/context/c1/cluster?side=up&rel=inContext&kind=resource');
    expect(clusterListTitle({ side: 'up', rel: 'inContext' }, 'Finance')).toBe('In Finance');
  });
});

describe('a synced pair', () => {
  it('reads as the same account, in a style of its own', () => {
    expect(relText('synced')).toBe('Synced copy');
    expect(howLine([[{ rel: 'synced' }]], 'down')).toBe('Synced copy — one step');
    expect(REL_STYLES.synced.belongs).toBeUndefined();
    const others = Object.entries(REL_STYLES).filter(([k]) => k !== 'synced').map(([, s]) => `${s.light}|${s.dash}`);
    expect(others).not.toContain(`${REL_STYLES.synced.light}|${REL_STYLES.synced.dash}`);
  });
});
