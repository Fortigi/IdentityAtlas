// Tests for the person-manager-hierarchy plugin: the reporting lines of one
// system's persons. The db module is stubbed and routes by SQL text: the
// Identities column list, the extendedAttributes keys, and the person rows.
//
// The rows are chosen so each rule shows: a manager is a member of their own
// manager's node and not of their own; a person whose manager is filtered out
// moves up to the nearest manager who is in (Gina, under a former manager); a
// person who reports to nobody and manages nobody lands on the root (Ivo).

import { describe, it, expect, vi, beforeEach } from 'vitest';

const P = {
  alice: { id: 'alice', displayName: 'Alice Heron',  managerId: null,    jobTitle: 'CEO',                 department: 'Management',  employmentStatus: 'Active' },
  carla: { id: 'carla', displayName: 'Carla Cash',   managerId: 'alice', jobTitle: 'CTO',                 department: 'Management',  employmentStatus: 'Active' },
  hanna: { id: 'hanna', displayName: 'Hanna Pierce', managerId: 'carla', jobTitle: 'Head of Development', department: 'Development', employmentStatus: 'Active' },
  zelma: { id: 'zelma', displayName: 'Zelma Duniway', managerId: 'carla', jobTitle: 'Engineer',           department: 'Engineering', employmentStatus: 'Active' },
  dev:   { id: 'dev',   displayName: 'Dan Dev',      managerId: 'hanna', jobTitle: 'Developer',           department: 'Development', employmentStatus: 'Active' },
  fred:  { id: 'fred',  displayName: 'Fred Former',  managerId: 'carla', jobTitle: 'Head of Data',        department: 'Data',        employmentStatus: 'Former' },
  gina:  { id: 'gina',  displayName: 'Gina Data',    managerId: 'fred',  jobTitle: 'Analyst',             department: 'Data',        employmentStatus: 'Active' },
  ivo:   { id: 'ivo',   displayName: 'Ivo Alone',    managerId: null,    jobTitle: 'Contractor',          department: 'IT',          employmentStatus: 'Active' },
};
const COLUMNS = ['id', 'displayName', 'managerIdentityId', 'jobTitle', 'department', 'companyName', 'extendedAttributes', 'systemId'];

let query;
async function loadPlugin(rows, { extKeys = ['employmentStatus'] } = {}) {
  vi.resetModules();
  query = vi.fn(async (sql) => {
    if (/information_schema/.test(sql)) return { rows: COLUMNS.map(name => ({ name })) };
    if (/jsonb_object_keys/.test(sql)) return { rows: extKeys.map(k => ({ k })) };
    return { rows };
  });
  vi.doMock('../../db/connection.js', () => ({ query }));
  return (await import('./person-manager-hierarchy.js')).default;
}

const ACTIVE_ONLY = [{ attribute: 'employmentStatus', condition: 'notEquals', value: 'Former' }];
const node = (out, id) => out.contexts.find(c => c.externalId === id);
const membersOf = (out, id) => out.members.filter(m => m.contextExternalId === id).map(m => m.memberId).sort();

describe('person-manager-hierarchy plugin', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('is a plugin over persons that emits manager-hierarchy nodes', async () => {
    const plugin = await loadPlugin([]);
    expect(plugin.name).toBe('person-manager-hierarchy');
    expect(plugin.targetType).toBe('Identity');
    expect(plugin.contextTypes).toEqual(['ManagerHierarchy']);
    expect(plugin.parametersSchema.required).toEqual(['scopeSystemId']);
  });

  it('requires scopeSystemId', async () => {
    const plugin = await loadPlugin(Object.values(P));
    await expect(plugin.run({}, {})).rejects.toThrow(/scopeSystemId/);
  });

  it('reads the persons of the one system, walking the person manager column', async () => {
    const plugin = await loadPlugin(Object.values(P));
    await plugin.run({ scopeSystemId: 10946 }, {});
    const [sql, params] = query.mock.calls.at(-1);
    expect(sql).toMatch(/FROM "Identities" WHERE "systemId" = \$1/);
    expect(sql).toContain('"managerIdentityId" AS "managerId"');
    expect(params[0]).toBe(10946);
  });

  it('makes one node per manager under a root, each under its manager\'s own node, named by job title', async () => {
    const plugin = await loadPlugin(Object.values(P));
    const out = await plugin.run({ scopeSystemId: 1, peopleFilters: ACTIVE_ONLY }, {});
    expect(out.contexts.map(c => c.externalId).sort()).toEqual(['alice', 'carla', 'hanna', 'root']);
    expect(node(out, 'root').displayName).toBe('Reporting lines');
    expect(node(out, 'carla')).toMatchObject({ displayName: 'CTO (Carla Cash)', parentExternalId: 'alice', contextType: 'ManagerHierarchy' });
    expect(node(out, 'hanna').parentExternalId).toBe('carla');
    expect(node(out, 'alice').parentExternalId).toBe('root');
  });

  it('puts the direct reports in the manager\'s node, and the manager in their own manager\'s node', async () => {
    const plugin = await loadPlugin(Object.values(P));
    const out = await plugin.run({ scopeSystemId: 1, peopleFilters: ACTIVE_ONLY }, {});
    // Gina reported to Fred, who is a former employee: she moves up to Carla.
    expect(membersOf(out, 'carla')).toEqual(['gina', 'hanna', 'zelma']);
    expect(membersOf(out, 'alice')).toEqual(['carla']);
    expect(membersOf(out, 'hanna')).toEqual(['dev']);
    // Nobody above Alice, and she manages: she is in no node. Ivo reports to
    // nobody and manages nobody: the root holds him.
    expect(out.members.some(m => m.memberId === 'alice')).toBe(false);
    expect(membersOf(out, 'root')).toEqual(['ivo']);
    expect(out.members.some(m => m.memberId === 'fred')).toBe(false);
    expect(out.stats).toMatchObject({ peopleIncluded: 7, filteredOut: 1 });
  });

  it('without a filter keeps the former manager as a node of their own', async () => {
    const plugin = await loadPlugin(Object.values(P));
    const out = await plugin.run({ scopeSystemId: 1 }, {});
    expect(membersOf(out, 'fred')).toEqual(['gina']);
    expect(membersOf(out, 'carla')).toEqual(['fred', 'hanna', 'zelma']);
    expect(out.stats).toBeUndefined();
  });

  it('makes each manager the Accountable of their node, as a person', async () => {
    const plugin = await loadPlugin(Object.values(P));
    const out = await plugin.run({ scopeSystemId: 1, peopleFilters: ACTIVE_ONLY }, {});
    expect(out.roles.map(r => `${r.contextExternalId}|${r.identityId}|${r.role}`).sort())
      .toEqual(['alice|alice|Accountable', 'carla|carla|Accountable', 'hanna|hanna|Accountable']);
    expect(out.roles.every(r => r.principalId === undefined)).toBe(true);
  });

  it('names the nodes by the chosen attribute, and can leave the name off', async () => {
    const plugin = await loadPlugin(Object.values(P));
    const byDept = await plugin.run({ scopeSystemId: 1, nameFields: ['department'] }, {});
    expect(node(byDept, 'hanna').displayName).toBe('Development (Hanna Pierce)');
    const bare = await plugin.run({ scopeSystemId: 1, includeManagerName: false, rootName: 'Org' }, {});
    expect(node(bare, 'carla').displayName).toBe('CTO');
    expect(node(bare, 'root').displayName).toBe('Org');
  });

  it('refuses a filter on an attribute the persons do not have', async () => {
    const plugin = await loadPlugin(Object.values(P), { extKeys: [] });
    await expect(plugin.run({ scopeSystemId: 1, peopleFilters: ACTIVE_ONLY }, {})).rejects.toThrow(/unknown attribute "employmentStatus"/);
  });

  it('builds nothing when the system has no persons', async () => {
    const plugin = await loadPlugin([]);
    const log = vi.fn();
    expect(await plugin.run({ scopeSystemId: 1 }, { log })).toEqual({ contexts: [], members: [] });
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/No persons/));
  });
});
