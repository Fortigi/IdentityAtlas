// person-manager-hierarchy plugin.
//
// The reporting lines of one system's PERSONS: "Identities"."managerIdentityId",
// the manager an HR source (Odoo, Omada) states for each person. One context per
// manager; its members are the persons who report to them; the manager is its
// Accountable. The same tree the manager-hierarchy plugin builds over accounts
// ("Principals"."managerId"), built here over persons, so an HR source's
// reporting lines sit beside its department tree.
//
// The walk itself is manager-hierarchy's (manager-hierarchy.helpers.js): same
// node naming, same root, same "manager is a member of their own manager's node".
// What differs is only what is read and who holds the role. There is no layout
// and no drag-to-move here: those are kept per account (ManagerHierarchyOverrides).

import * as db from '../../db/connection.js';
import {
  resolveNameFields,
  buildSelectParts,
  buildManagerIds,
  buildManagerContexts,
  buildMemberRows,
  buildManagerRoles,
  MANAGER_HIERARCHY_CONTEXT_TYPE,
  PERSON_MANAGER_HIERARCHY_ALGORITHM,
} from './manager-hierarchy.helpers.js';
import { resolvePopulation, withPopulationFields, applyPopulation } from './manager-hierarchy.population.js';
import { LAYOUT_PARAMETERS } from './manager-hierarchy.options.js';

const NO_OVERRIDES = new Map();
const NO_EXCLUDES = [];

// The real "Identities" columns a node name or a filter may read. The manager
// column itself is read separately, as "managerId".
export async function identityColumns() {
  const rows = (await db.query(
    `SELECT column_name AS name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'Identities'`
  )).rows;
  return new Set(rows.map(r => r.name));
}

// The extendedAttributes keys the system's persons carry (quote/backslash keys
// cannot be used as a SQL alias and are dropped).
export async function identityExtendedKeys(systemId) {
  const rows = (await db.query(
    `SELECT DISTINCT jsonb_object_keys("extendedAttributes"::jsonb) AS k
       FROM "Identities" WHERE "systemId" = $1 AND "extendedAttributes" IS NOT NULL`,
    [systemId]
  )).rows;
  return new Set(rows.map(r => r.k).filter(k => !/["\\]/.test(k)));
}

/** @type {import('./types.js').ContextPlugin} */
export default {
  name: PERSON_MANAGER_HIERARCHY_ALGORITHM,
  displayName: 'Reporting lines (persons)',
  description:
    'Builds a tree of persons from the manager their HR source states (Identities.managerIdentityId). One node per ' +
    'manager; members are the persons who report to them; the manager is the node\'s Accountable. Nodes are named ' +
    'from person attributes (default: job title) with the manager\'s name.',
  targetType: 'Identity',
  contextCategory: 'OrganizationalUnit',
  contextTypes: [MANAGER_HIERARCHY_CONTEXT_TYPE],
  parametersSchema: {
    type: 'object',
    required: ['scopeSystemId'],
    properties: {
      scopeSystemId: {
        type: 'integer',
        description: 'Systems.id of the source whose persons to walk (the HR system).',
      },
      rootName: { type: 'string', default: 'Reporting lines', description: 'Display name of the root node.' },
      nameFields: {
        type: 'array',
        items: { type: 'string' },
        default: ['jobTitle'],
        description: 'Person attribute(s) used to name each manager node: a column (jobTitle, department, companyName…) or an extendedAttributes key.',
      },
      nameSeparator: { type: 'string', default: ' · ', description: 'Separator used when joining several nameFields.' },
      includeManagerName: { type: 'boolean', default: true, description: 'Append the manager\'s name, e.g. "CTO (Carla Cash)".' },
      peopleFilters: {
        type: 'array',
        items: LAYOUT_PARAMETERS.peopleFilters.items,
        description: 'Who is in the tree: a person must pass every rule, e.g. employmentStatus notEquals Former. Empty: every person of the system.',
      },
    },
  },
  async run(params, ctx) {
    const scopeSystemId = parseInt(params.scopeSystemId, 10);
    if (!Number.isFinite(scopeSystemId)) throw new Error('scopeSystemId is required and must be an integer');
    const rootName = (params.rootName || 'Reporting lines').slice(0, 500);
    const naming = {
      separator: typeof params.nameSeparator === 'string' ? params.nameSeparator : ' · ',
      includeManagerName: params.includeManagerName !== false,
    };

    const validCols = await identityColumns();
    const validExtKeys = await identityExtendedKeys(scopeSystemId);
    naming.resolved = resolveNameFields(params.nameFields ?? ['jobTitle'], validCols, validExtKeys);
    const population = resolvePopulation(params, validCols, validExtKeys);

    const { selectParts, queryParams } = buildSelectParts(withPopulationFields(naming.resolved, population), scopeSystemId, 'managerIdentityId');
    const allRows = (await db.query(
      `SELECT ${selectParts.join(', ')} FROM "Identities" WHERE "systemId" = $1`, queryParams
    )).rows;
    const { rows, stats } = applyPopulation(allRows, population);
    const withStats = (out) => (stats ? { ...out, stats } : out);
    if (rows.length === 0) {
      ctx.log?.(`No persons in scope for system ${scopeSystemId} — nothing to do.`);
      return withStats({ contexts: [], members: [] });
    }

    const byId = new Map(rows.map(r => [r.id, r]));
    const { managerIds } = buildManagerIds(rows, byId, NO_EXCLUDES, NO_OVERRIDES);
    const rootExt = 'root';
    const contexts = [
      {
        externalId: rootExt,
        displayName: rootName,
        contextType: MANAGER_HIERARCHY_CONTEXT_TYPE,
        description: `Reporting lines of the persons of system ${scopeSystemId}, generated by the person-manager-hierarchy plugin.`,
      },
      ...buildManagerContexts(managerIds, byId, rootExt, naming),
    ];
    const members = buildMemberRows(rows, managerIds, NO_OVERRIDES, rootExt);
    const roles = buildManagerRoles(managerIds, byId, contexts, 'identityId');
    ctx.log?.(`Built ${contexts.length} contexts, ${members.length} member rows, ${roles.length} Accountables.`);
    return withStats({ contexts, members, roles });
  },
};
