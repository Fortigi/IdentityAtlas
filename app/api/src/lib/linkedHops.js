// The second step of a list column: from the object at the other end of a
// relation to one object further — the Accountable of a resource's
// application, the manager of a group's owners. In the column picker that is
// "Applications › Accountable › Name".
//
// A hop is declared per TARGET (what the first relation ends at: an account, a
// person, a context — lib/linkedFields.js), so every relation that ends there
// gets it without its own entry. Each hop is a JOIN from the first object's
// alias to HOP_ALIAS, plus the target that row is read as. The column picker
// offers a hop's core fields only (linkedCoreFields), which keeps one hop to
// one screen.
//
// SAFETY: hop keys, roles and joins are all declared here; a request only
// SELECTS one by key (hopOf), so nothing from the request reaches the SQL.

import { CONTEXT_ROLE_TYPES } from '../ingest/validation.js';
import { LINKED_PERSON_FIELDS } from './linkedFields.js';

/** The alias the hop's row is read through. Distinct from every relation alias in referenceFilters.js. */
export const HOP_ALIAS = 'hop';

// Whoever holds `role` on the context `<from>`: an account or a person
// (ContextRoles holds exactly one of the two), read as ONE row carrying the
// person fields both tables have, so the holder target reads it like any
// other. A tombstoned account reads as an empty row and its values drop out.
//
// The unit's other views count too (SameUnitAs: "Contoso" as its people, its
// accounts and its resources is one unit — contexts/sameUnit.js). The role
// usually sits on one of them only, while a resource is a member of the
// resources view, so without this the column would mostly stay empty.
function roleHolderJoin(role) {
  return (from, to) => {
    const cols = LINKED_PERSON_FIELDS
      .map(({ field }) => `COALESCE(${to}p."${field}", ${to}i."${field}") AS "${field}"`)
      .join(', ');
    return `JOIN "ContextRoles" ${to}r ON ${to}r.role = '${role}'
       AND (${to}r."contextId" = ${from}.id OR EXISTS (SELECT 1 FROM "ContextRelationships" ${to}s
            WHERE ${to}s."relationshipType" = 'SameUnitAs'
              AND ((${to}s."contextId" = ${from}.id AND ${to}s."relatedContextId" = ${to}r."contextId")
                OR (${to}s."relatedContextId" = ${from}.id AND ${to}s."contextId" = ${to}r."contextId"))))
       LEFT JOIN "Principals" ${to}p ON ${to}p.id = ${to}r."principalId" AND ${to}p."deletedAt" IS NULL
       LEFT JOIN "Identities" ${to}i ON ${to}i.id = ${to}r."identityId"
       CROSS JOIN LATERAL (SELECT ${cols}) ${to}`;
  };
}

const HOPS = {
  account: [{
    key: 'manager', label: 'Manager', target: 'account',
    join: (from, to) => `JOIN "Principals" ${to} ON ${to}.id = ${from}."managerId" AND ${to}."deletedAt" IS NULL`,
  }],
  person: [{
    key: 'manager', label: 'Manager', target: 'person',
    join: (from, to) => `JOIN "Identities" ${to} ON ${to}.id = ${from}."managerIdentityId"`,
  }],
  // One hop per role a context can be answered for (Accountable, Responsible).
  context: CONTEXT_ROLE_TYPES.map((role) => ({
    key: role.toLowerCase(), label: role, target: 'holder', join: roleHolderJoin(role),
  })),
};

/** The hops from a target ('account' by default); none for a target without any. */
export function hopsOf(target = 'account') {
  return Object.hasOwn(HOPS, target) ? HOPS[target] : [];
}

/** One hop of a target by key, or null. */
export function hopOf(target, key) {
  return hopsOf(target ?? 'account').find((h) => h.key === key) ?? null;
}
