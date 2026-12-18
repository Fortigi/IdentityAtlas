// Access graph — the SQL that reads one ring of edges around a set of nodes.
//
// Each loader takes the node ids on the frontier and a side: 'up' reads the
// edges that END at them (who gets them), 'down' the edges that START at them
// (what they give). Current state only: a soft-deleted assignment, resource or
// account is history and is not drawn. Indirect assignments are not read: they
// are derived from the paths the graph draws, and the summary counts them.
//
// The row → edge rules are in ./edges.js; the walk is in ./build.js.

import * as db from '../db/connection.js';
import { OWNERSHIP_RELATIONSHIP_TYPES } from './edges.js';
import { CONTEXT_TARGET_TYPES } from '../ingest/validation.js';
import { HOLDINGS_MAX } from './holdings.js';
import { toPhotoDataUri } from '../auth/resolveMe.js';

// A holder of an assignment is an account, or a resource when no account has
// the id or the assignment names a group (the rule of GET
// /resources/:id/assignments, kept identical here).
const HOLDER_KIND = `CASE WHEN hr.id IS NOT NULL THEN 'resource' ELSE 'principal' END`;
const HOLDER_JOINS = `
  LEFT JOIN "Principals" p ON p.id = ra."principalId"
  LEFT JOIN "Resources" hr ON hr.id = ra."principalId" AND hr."deletedAt" IS NULL
       AND (p.id IS NULL OR ra."principalType" ILIKE '%group%')`;
const HOLDER_LIVE = `(hr.id IS NOT NULL OR (p.id IS NOT NULL AND p."deletedAt" IS NULL))`;
const OWNERSHIP_TYPES_SQL = OWNERSHIP_RELATIONSHIP_TYPES.map(t => `'${t}'`).join(', ');

// Direct / Eligible assignments, ownership records left out (see owners below).
// `viaRole`: a business role the holder has Contains the resource, so the role
// delivers this row (Entra stores an access package's group membership as a
// plain Direct one). The rule is the matrix's coverage matview, read as is.
export async function loadAssignments(ids, side) {
  if (!ids.length) return [];
  const col = side === 'up' ? 'ra."resourceId"' : 'ra."principalId"';
  const r = await db.query(`
    SELECT ra."principalId", ra."resourceId", ra."assignmentType", ra.governed,
           ${HOLDER_KIND} AS "holderKind",
           EXISTS (SELECT 1 FROM "vw_UserPermissionAssignmentViaBusinessRole" cov
                    WHERE cov."userId" = ra."principalId" AND cov."resourceId" = ra."resourceId"
                      AND cov."businessRoleId" <> ra."resourceId") AS "viaRole"
      FROM "ResourceAssignments" ra
      JOIN "Resources" r ON r.id = ra."resourceId" AND r."deletedAt" IS NULL
      ${HOLDER_JOINS}
     WHERE ${col} = ANY($1::uuid[])
       AND ra."deletedAt" IS NULL
       AND ra."assignmentType" IN ('Direct', 'Eligible')
       AND (r."resourceType" IS NULL OR r."resourceType" NOT LIKE '%Ownership')
       AND ${HOLDER_LIVE}`, [ids]);
  return r.rows;
}

// Owners: a holder of an ownership record, joined to the resource it is about.
export async function loadOwners(ids, side) {
  if (!ids.length) return [];
  const col = side === 'up' ? 'rr."parentResourceId"' : 'ra."principalId"';
  const r = await db.query(`
    SELECT ra."principalId" AS "ownerId", ${HOLDER_KIND} AS "ownerKind",
           rr."parentResourceId" AS "ownedId"
      FROM "ResourceRelationships" rr
      JOIN "Resources" o ON o.id = rr."childResourceId" AND o."deletedAt" IS NULL
      JOIN "Resources" owned ON owned.id = rr."parentResourceId" AND owned."deletedAt" IS NULL
      JOIN "ResourceAssignments" ra ON ra."resourceId" = o.id AND ra."deletedAt" IS NULL
      ${HOLDER_JOINS}
     WHERE rr."relationshipType" IN (${OWNERSHIP_TYPES_SQL})
       AND ${col} = ANY($1::uuid[])
       AND ${HOLDER_LIVE}`, [ids]);
  return r.rows;
}

// The resource an ownership record is about (a GroupOwnership → its group), or null.
export async function loadOwnedResource(id) {
  const r = await db.query(`
    SELECT rr."parentResourceId" AS id
      FROM "ResourceRelationships" rr
      JOIN "Resources" owned ON owned.id = rr."parentResourceId" AND owned."deletedAt" IS NULL
     WHERE rr."childResourceId" = $1
       AND rr."relationshipType" IN (${OWNERSHIP_TYPES_SQL})
     LIMIT 1`, [id]);
  return r.rows[0]?.id ?? null;
}

// Resource ↔ resource relationships touching the ids, either end. Which way
// each one points is decided in edges.js (relationshipEdge), so both sides
// read the same rows and filter after.
export async function loadRelationships(ids) {
  if (!ids.length) return [];
  const r = await db.query(`
    SELECT rr."parentResourceId", rr."childResourceId", rr."relationshipType",
           pr."resourceType" AS "parentType", pr."governanceResource" AS "parentGovernance",
           cr."resourceType" AS "childType"
      FROM "ResourceRelationships" rr
      JOIN "Resources" pr ON pr.id = rr."parentResourceId" AND pr."deletedAt" IS NULL
      JOIN "Resources" cr ON cr.id = rr."childResourceId" AND cr."deletedAt" IS NULL
     WHERE (rr."parentResourceId" = ANY($1::uuid[]) OR rr."childResourceId" = ANY($1::uuid[]))
       AND rr."relationshipType" NOT IN (${OWNERSHIP_TYPES_SQL})`, [ids]);
  return r.rows;
}

// A person's accounts: 'up' from accounts to their person, 'down' the reverse.
export async function loadAccounts(ids, side) {
  if (!ids.length) return [];
  const col = side === 'up' ? 'im."principalId"' : 'im."identityId"';
  const r = await db.query(`
    SELECT im."identityId", im."principalId"
      FROM "IdentityMembers" im
      JOIN "Principals" p ON p.id = im."principalId" AND p."deletedAt" IS NULL
     WHERE ${col} = ANY($1::uuid[])`, [ids]);
  return r.rows;
}

// Synced pairs (copy → source) with either half among the ids, both halves live.
export async function loadSynced(ids) {
  if (!ids.length) return [];
  const r = await db.query(`
    SELECT pr."principalId", pr."relatedPrincipalId"
      FROM "PrincipalRelationships" pr
      JOIN "Principals" c ON c.id = pr."principalId" AND c."deletedAt" IS NULL
      JOIN "Principals" s ON s.id = pr."relatedPrincipalId" AND s."deletedAt" IS NULL
     WHERE pr."relationshipType" = 'SyncedFrom'
       AND (pr."principalId" = ANY($1::uuid[]) OR pr."relatedPrincipalId" = ANY($1::uuid[]))`, [ids]);
  return r.rows;
}

// Where one node belongs: the contexts it is a member of (by name), the
// manager of an account or a person, and who reports to it.
const MANAGER_SQL = {
  principal: `SELECT m.id FROM "Principals" p
                JOIN "Principals" m ON m.id = p."managerId" AND m."deletedAt" IS NULL
               WHERE p.id = $1`,
  identity: `SELECT m.id FROM "Identities" i
               JOIN "Identities" m ON m.id = i."managerIdentityId"
              WHERE i.id = $1`,
};
// A context belongs to its parent context; anything else to the contexts it is a member of.
// Who reports to an account or a person: the other end of managerId. Capped
// well above anything real, so a source that files everyone under one manager
// cannot pull a whole tenant into one graph.
export const REPORTS_MAX = 20000;
const REPORTS_SQL = {
  principal: `SELECT p.id FROM "Principals" p
               WHERE p."managerId" = $1 AND p."deletedAt" IS NULL
               ORDER BY p."displayName" LIMIT ${REPORTS_MAX + 1}`,
  identity: `SELECT i.id FROM "Identities" i
              WHERE i."managerIdentityId" = $1
              ORDER BY i."displayName" LIMIT ${REPORTS_MAX + 1}`,
};
const PARENT_CONTEXT_SQL = `SELECT c."parentContextId" AS id FROM "Contexts" c
                             WHERE c.id = $1 AND c."parentContextId" IS NOT NULL`;
export async function loadBelongs(kind, id) {
  const memberType = CONTEXT_TARGET_TYPES.find(t => t.toLowerCase() === kind);
  const [contexts, manager, reports] = await Promise.all([
    kind === 'context' ? db.query(PARENT_CONTEXT_SQL, [id]) : db.query(`
      SELECT cm."contextId" AS id
        FROM "ContextMembers" cm
        JOIN "Contexts" c ON c.id = cm."contextId"
       WHERE cm."memberType" = $1 AND cm."memberId" = $2
       ORDER BY c."displayName"`, [memberType, id]),
    MANAGER_SQL[kind] ? db.query(MANAGER_SQL[kind], [id]) : { rows: [] },
    REPORTS_SQL[kind] ? db.query(REPORTS_SQL[kind], [id]) : { rows: [] },
  ]);
  return { contexts: contexts.rows.map(r => r.id), manager: manager.rows[0]?.id ?? null, reports: reports.rows.map(r => r.id) };
}

// The left ring of contexts: their live members, their child contexts, and who
// is Accountable or Responsible for them.
export async function loadContextRing(ids) {
  if (!ids.length) return { members: [], children: [], roles: [], same: [] };
  const [members, children, roles, same] = await Promise.all([
    db.query(`
      SELECT cm."contextId", cm."memberType", cm."memberId"
        FROM "ContextMembers" cm
        LEFT JOIN "Principals" p ON cm."memberType" = 'Principal' AND p.id = cm."memberId"
        LEFT JOIN "Resources"  r ON cm."memberType" = 'Resource'  AND r.id = cm."memberId"
       WHERE cm."contextId" = ANY($1::uuid[])
         AND p."deletedAt" IS NULL AND r."deletedAt" IS NULL`, [ids]),
    db.query(`
      SELECT c.id, c."parentContextId"
        FROM "Contexts" c
       WHERE c."parentContextId" = ANY($1::uuid[])`, [ids]),
    db.query(`
      SELECT cr."contextId", cr."principalId", cr."identityId", cr.role
        FROM "ContextRoles" cr
        LEFT JOIN "Principals" p ON p.id = cr."principalId"
       WHERE cr."contextId" = ANY($1::uuid[])
         AND p."deletedAt" IS NULL`, [ids]),
    // The same unit held as another kind of member, either side of the link.
    db.query(`
      SELECT r."contextId", r."relatedContextId", a."targetType" AS "contextKind", b."targetType" AS "relatedKind"
        FROM "ContextRelationships" r
        JOIN "Contexts" a ON a.id = r."contextId"
        JOIN "Contexts" b ON b.id = r."relatedContextId"
       WHERE r."relationshipType" = 'SameUnitAs'
         AND (r."contextId" = ANY($1::uuid[]) OR r."relatedContextId" = ANY($1::uuid[]))`, [ids]),
  ]);
  return { members: members.rows, children: children.rows, roles: roles.rows, same: same.rows };
}

// GrantsAccessTo: holding the parent implies the child. The only relationship a
// holding's "through" follows: Contains runs the other way for a nested group.
const GRANTS_ACCESS_TO = 'GrantsAccessTo';
const GRANT_LINKS_MAX = 50000;

// { rows, links }. rows: one per current assignment of the account, with the
// business roles that deliver it, the groups of hers it comes through when
// Indirect, for an ownership record the resource the record is about, and for
// a provisioned copy (SyncedFrom) the group it is a copy of.
// links: the GrantsAccessTo links reachable from what she holds directly, for
// holdings.js to name the chain an Indirect holding comes through.
export async function loadHoldingRows(principalId) {
  const r = await db.query(`
    WITH mine AS (
      SELECT ra."resourceId", ra."assignmentType", ra.governed
        FROM "ResourceAssignments" ra
        JOIN "Resources" r ON r.id = ra."resourceId" AND r."deletedAt" IS NULL
       WHERE ra."principalId" = $1 AND ra."deletedAt" IS NULL
    )
    SELECT r.id, r."displayName" AS label, r."resourceType" AS type, s."displayName" AS system,
           m."assignmentType", m.governed,
           (SELECT array_agg(DISTINCT br."displayName")
              FROM "vw_UserPermissionAssignmentViaBusinessRole" v
              JOIN "Resources" br ON br.id = v."businessRoleId"
             WHERE v."userId" = $1 AND v."resourceId" = r.id AND v."businessRoleId" <> r.id) AS roles,
           CASE WHEN m."assignmentType" = 'Indirect' THEN
             (SELECT array_agg(DISTINCT g."displayName")
                FROM "ResourceAssignments" gr
                JOIN mine d ON d."resourceId" = gr."principalId" AND d."resourceId" <> r.id
                JOIN "Resources" g ON g.id = gr."principalId"
               WHERE gr."resourceId" = r.id AND gr."deletedAt" IS NULL)
           END AS through,
           (SELECT jsonb_build_object('id', o.id, 'label', o."displayName", 'type', o."resourceType")
              FROM "ResourceRelationships" rr
              JOIN "Resources" o ON o.id = rr."parentResourceId" AND o."deletedAt" IS NULL
             WHERE rr."childResourceId" = r.id AND rr."relationshipType" IN (${OWNERSHIP_TYPES_SQL})
             LIMIT 1) AS owned,
           (SELECT jsonb_build_object('id', src.id, 'label', src."displayName", 'system', ss."displayName")
              FROM "ResourceRelationships" sr
              JOIN "Resources" src ON src.id = sr."parentResourceId" AND src."deletedAt" IS NULL
              LEFT JOIN "Systems" ss ON ss.id = src."systemId"
             WHERE sr."childResourceId" = r.id AND sr."relationshipType" = 'SyncedFrom'
             LIMIT 1) AS "syncedFrom"
      FROM mine m
      JOIN "Resources" r ON r.id = m."resourceId"
      LEFT JOIN "Systems" s ON s.id = r."systemId"
     ORDER BY r."displayName"
     LIMIT ${HOLDINGS_MAX + 1}`, [principalId]);
  const links = await db.query(`
    WITH RECURSIVE held AS (
      SELECT ra."resourceId"
        FROM "ResourceAssignments" ra
       WHERE ra."principalId" = $1 AND ra."deletedAt" IS NULL AND ra."assignmentType" = 'Direct'
    ), links AS (
      SELECT rr."parentResourceId" AS parent, rr."childResourceId" AS child
        FROM "ResourceRelationships" rr
        JOIN held h ON h."resourceId" = rr."parentResourceId"
       WHERE rr."relationshipType" = '${GRANTS_ACCESS_TO}'
      UNION
      SELECT rr."parentResourceId", rr."childResourceId"
        FROM links l
        JOIN "ResourceRelationships" rr ON rr."parentResourceId" = l.child
       WHERE rr."relationshipType" = '${GRANTS_ACCESS_TO}'
    )
    SELECT l.parent, l.child, p."displayName" AS "parentLabel"
      FROM links l
      JOIN "Resources" p ON p.id = l.parent AND p."deletedAt" IS NULL
     LIMIT ${GRANT_LINKS_MAX}`, [principalId]);
  return { rows: r.rows, links: links.rows };
}

// A row's stored photo bytes as the data URI a node carries (no photo → none).
function withPhoto({ photo: _bytes, photoContentType: _type, ...row }) {
  const photo = toPhotoDataUri({ photo: _bytes, photoContentType: _type });
  return photo ? { ...row, photo } : row;
}

// A person's photo: that of their primary account, else of any account of theirs that has one.
const IDENTITY_PHOTO = `
  LEFT JOIN LATERAL (
    SELECT p.photo, p."photoContentType"
      FROM "IdentityMembers" im JOIN "Principals" p ON p.id = im."principalId"
     WHERE im."identityId" = i.id AND p.photo IS NOT NULL AND p."deletedAt" IS NULL
     ORDER BY (p.id = i."primaryPrincipalId") DESC, p.id
     LIMIT 1) ph ON true`;

// Name, type and system (name, id and type) of every node the walk reached, and the profile photo
// of accounts and persons that have one (48×48, so cheap to carry inline).
export async function loadNodes({ resource = [], principal = [], identity = [], context = [] }) {
  const [res, pri, idn, ctx] = await Promise.all([
    resource.length ? db.query(`
      SELECT r.id, r."displayName" AS label, r."resourceType" AS type, s."displayName" AS system,
             s.id AS "systemId", s."systemType"
        FROM "Resources" r LEFT JOIN "Systems" s ON s.id = r."systemId"
       WHERE r.id = ANY($1::uuid[])`, [resource]) : { rows: [] },
    principal.length ? db.query(`
      SELECT p.id, p."displayName" AS label, p."principalType" AS type, s."displayName" AS system,
             s.id AS "systemId", s."systemType", p.photo, p."photoContentType"
        FROM "Principals" p LEFT JOIN "Systems" s ON s.id = p."systemId"
       WHERE p.id = ANY($1::uuid[])`, [principal]) : { rows: [] },
    identity.length ? db.query(`
      SELECT i.id, i."displayName" AS label, ph.photo, ph."photoContentType"
        FROM "Identities" i${IDENTITY_PHOTO}
       WHERE i.id = ANY($1::uuid[])`, [identity]) : { rows: [] },
    context.length ? db.query(`
      SELECT c.id, c."displayName" AS label, c."contextType" AS type, c."contextCategory" AS category, c."targetType" AS holds
        FROM "Contexts" c
       WHERE c.id = ANY($1::uuid[])`, [context]) : { rows: [] },
  ]);
  return { resource: res.rows, principal: pri.rows.map(withPhoto), identity: idn.rows.map(withPhoto), context: ctx.rows };
}

export const sqlLoaders = { loadAssignments, loadOwners, loadOwnedResource, loadRelationships, loadAccounts, loadSynced, loadBelongs, loadContextRing, loadNodes };
