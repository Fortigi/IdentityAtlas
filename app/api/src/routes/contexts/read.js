// Context read endpoints — GET /api/contexts (roots), /contexts/tree,
// /contexts/:id (detail) and /contexts/:id/members (paginated).
//
// Extracted verbatim from routes/contexts.js (audit finding C1). Mounted by
// routes/contexts.js via router.use() so the public paths are unchanged. No
// behaviour change — pure code move.

import { Router } from 'express';
import * as db from '../../db/connection.js';
import { createParams, likeContains } from '../../db/sqlParams.js';
import { buildSearchWhere, parseExtendedSearch, withMatchedOn } from '../../lib/entitySearch.js';
import { CONTEXT_CATEGORIES } from '../../ingest/validation.js';
import { useSql, UUID_RE, TARGET_TYPES } from './shared.js';
import { loadContextRoles } from './roles.js';
import { OWNER_PRINCIPAL_ORDER } from '../../ingest/contextOwners.js';
import { withResourceMemberFacts } from '../../contexts/resourceMemberFacts.js';
import { memberListColumns, memberOrderBy, memberTags } from '../../contexts/memberListColumns.js';
import { tagStringSql, tagSortSelect, withoutTagSort } from '../../lib/tagSort.js';
import { parseTags } from '../tags/shared.js';
import { parseColumnsParam, attachListColumns } from '../../lib/listColumns.js';
import { UPLOAD_SYSTEM_TYPE, uploadProvenance } from '../../contexts/upload/lists.js';
import { withSameUnit } from '../../contexts/sameUnit.js';
import { loadPeople, loadListedPeople } from '../../contexts/interviews/peopleLoad.js';
import { claimStatusesFor } from './interviews.js';
import { PROFILED_CATEGORIES } from '../../lib/contextCategories.js';
import { overriddenMemberCount } from '../../contexts/interviews/memberOverrides.js';
import { OVERRIDE_COLUMNS, OVERRIDE_JOIN, withOverride } from '../../contexts/interviews/overrideRows.js';
import { orgKnowledgeEnabled } from '../../featureFlags.js';
import { unitFamilyOf } from '../../contexts/unitKinds.js';
import { SOFT_DELETE_TABLES } from '../../ingest/engine.js';

const router = Router();

const VARIANTS = new Set(['synced', 'generated', 'manual']);

// Map targetType → the table name where memberIds live. Used to filter the
// member list to live rows only (stale member rows are left to a background
// reconciler, not this endpoint): the member must exist, and — for the tables
// that carry a soft-delete tombstone (SOFT_DELETE_TABLES) — must not be deleted.
const MEMBER_TABLE = {
  Identity:  'Identities',
  Resource:  'Resources',
  Principal: 'Principals',
  System:    'Systems',
};

// What a member row carries besides its name, per kind of member — the columns
// the context's members table shows (email and job title for people and
// accounts, type and description for resources). A resource's extendedAttributes
// are read only for its owner reference and are not returned: a resource member
// also gets holderCount and its owner (and, when it is a business role, its
// type, last review and counts), from contexts/resourceMemberFacts.js.
export const MEMBER_COLUMNS = {
  Identity:  'm.email, m."jobTitle", m.department',
  Resource:  'm."resourceType", m.description, m.enabled, m."extendedAttributes"',
  Principal: 'm.email, m."jobTitle", m."principalType", m."accountEnabled"',
  System:    'm.description',
};

// How a member row joins its entity. ContextMembers."memberId" is a uuid, and so
// is the id of every member table except Systems (integer). Compare like with
// like: casting both sides to text hides both indexes, and the planner then falls
// back to a nested loop that checks every entity against every member — 4 minutes
// for one page of a 106k-member context at 41M assignments, and a deep page that
// never finished (docs/architecture/scale-rehearsal.md). Systems keep the text
// comparison; the table is tiny and its ids cannot equal a uuid either way.
export function memberJoinOn(targetType) {
  return targetType === 'System'
    ? 'm.id::text = cm."memberId"::text'
    : 'm.id = cm."memberId"';
}

// ─── Owner resolution ────────────────────────────────────────────────
// "Contexts"."ownerUserId" is free text: whatever the source calls the owner of
// a grouping — an IdentityIQ identity id, an employee number, an e-mail. To show
// a person instead of that string it has to be resolved to a Principal, and that
// happens HERE rather than in the browser: a list of 1,500 logical applications
// each firing its own lookup is fine in a demo and a thousand round-trips on real
// data.
//
// The same external id can exist in several systems (the ingest keys principals
// on (systemId, externalId), not on externalId alone), so the tie is broken, in
// order: a live row over a soft-deleted one, the context's own scope system over
// any other, then the id — so the answer is stable between two identical calls.
// Needs ix_Principals_externalId (migration 076); without it this is a
// sequential scan of the whole Principals table per context row.
//
// The tie-break is OWNER_PRINCIPAL_ORDER, shared with the ingest that states a
// synced owner as the context's Accountable (ingest/contextOwners.js), so the
// owner shown here and the Accountable are the same account. (The ingest also
// falls back to a unique employeeId, which this per-row join does not.)
//
// Exported so the tests can pin the shape rather than matching a substring.
export const OWNER_COLUMNS = 'own.id AS "ownerPrincipalId", own."displayName" AS "ownerDisplayName"';

export const OWNER_JOIN = `
        LEFT JOIN LATERAL (
          SELECT p.id, p."displayName"
            FROM "Principals" p
           WHERE p."externalId" = c."ownerUserId"
           ORDER BY ${OWNER_PRINCIPAL_ORDER}
           LIMIT 1
        ) own ON TRUE`;

// ─── GET /api/contexts ───────────────────────────────────────────────
// List all root contexts (parentContextId IS NULL). Optional filters:
// ?targetType, ?variant, ?contextType, ?contextCategory (one of the four
// templates), ?sourceAlgorithm (the producing plugin's name), ?scopeSystemId.
//
// ?search= looks at every level, not only the roots — the logical application
// you are looking for by its CMDB reference usually sits under a catalogue —
// and returns at most SEARCH_LIMIT matches, each with its parent and the
// fields it matched on. ?extendedSearch=true searches every attribute
// (lib/entitySearch.js).
export const SEARCH_LIMIT = 1000;

export function buildContextListWhere(query, bind) {
  const search = String(query.search ?? '').trim().slice(0, 200);
  const clauses = search ? [] : ['c."parentContextId" IS NULL'];
  const eq = (col, val) => clauses.push(`c."${col}" = ${bind(val)}`);
  if (query.targetType && TARGET_TYPES.has(query.targetType)) eq('targetType', query.targetType);
  if (query.variant && VARIANTS.has(query.variant))           eq('variant', query.variant);
  if (query.contextType) eq('contextType', String(query.contextType).slice(0, 100));
  if (CONTEXT_CATEGORIES.includes(query.contextCategory)) eq('contextCategory', query.contextCategory);
  // The algorithm is joined as `a` by every caller of this WHERE.
  if (query.sourceAlgorithm) clauses.push(`a.name = ${bind(String(query.sourceAlgorithm).slice(0, 100))}`);
  if (query.scopeSystemId) {
    const sys = parseInt(query.scopeSystemId, 10);
    if (!Number.isNaN(sys)) eq('scopeSystemId', sys);
  }
  const extended = parseExtendedSearch(query);
  const where = (clauses.join(' AND ') || 'TRUE') + buildSearchWhere('context', 'c', search, { extended }, bind);
  return { where, search, extended };
}

router.get('/contexts', async (req, res) => {
  if (!useSql) return res.json({ data: [], total: 0 });
  try {
    const { params, bind } = createParams();
    const { where, search, extended } = buildContextListWhere(req.query, bind);

    const r = await db.query(`
      SELECT c.id, c.variant, c."targetType", c."contextType", c."contextCategory", c."displayName",
             c.description, c."scopeSystemId", c."sourceAlgorithmId", c."ownerUserId",
             c."createdByUser", c."externalId", c."directMemberCount", c."totalMemberCount",
             c."userRenamed", c."userReparented", c."sourceInstanceKey",
             c."lastCalculatedAt", c."createdAt", c."updatedAt",
             s."displayName" AS "scopeSystemName", s."systemType" AS "scopeSystemType",
             a.name AS "sourceAlgorithmName",
             a."displayName" AS "sourceAlgorithmDisplayName",
             ${search ? 'c."parentContextId", c."extendedAttributes",' : ''}
             ${OWNER_COLUMNS}
        FROM "Contexts" c
        LEFT JOIN "Systems" s ON c."scopeSystemId" = s.id
        LEFT JOIN "ContextAlgorithms" a ON c."sourceAlgorithmId" = a.id${OWNER_JOIN}
       WHERE ${where}
       ORDER BY c."contextType", COALESCE(c."totalMemberCount", 0) DESC, c."displayName"
       ${search ? `LIMIT ${SEARCH_LIMIT}` : ''}
    `, params);

    // The roots say which other trees hold the same units, so the pane draws one tree per unit.
    const data = withMatchedOn('context', search ? r.rows : await withSameUnit(db, r.rows), search, { extended });
    res.json({ data, total: data.length });
  } catch (err) {
    console.error('GET /contexts failed:', err.message);
    res.status(500).json({ error: 'Failed to load contexts' });
  }
});

// ─── GET /api/contexts/tree ──────────────────────────────────────────
// Build a nested tree. With ?root=<id>, returns that subtree. Without,
// returns an array with one entry per root context (every root at top level).
router.get('/contexts/tree', async (req, res) => {
  if (!useSql) return res.json([]);
  try {
    const rootParam = req.query.root;
    let rows;
    if (rootParam) {
      if (!UUID_RE.test(rootParam)) return res.status(400).json({ error: 'Invalid root id' });
      rows = (await db.query(`
        WITH RECURSIVE descendants AS (
          SELECT * FROM "Contexts" WHERE id = $1
          UNION ALL
          SELECT c.* FROM "Contexts" c JOIN descendants d ON c."parentContextId" = d.id
        )
        -- CYCLE guard: a corrupt parent chain (A→B→A) would otherwise recurse
        -- forever. PG stops descending the moment an id repeats on the path.
        CYCLE id SET "isCycle" USING "cyclePath"
        SELECT id, variant, "targetType", "contextType", "contextCategory", "displayName", description,
               "parentContextId", "scopeSystemId", "sourceAlgorithmId", "ownerUserId",
               "directMemberCount", "totalMemberCount", "userRenamed", "userReparented"
          FROM descendants
         ORDER BY "displayName"
      `, [rootParam])).rows;
    } else {
      rows = (await db.query(`
        SELECT id, variant, "targetType", "contextType", "contextCategory", "displayName", description,
               "parentContextId", "scopeSystemId", "sourceAlgorithmId", "ownerUserId",
               "directMemberCount", "totalMemberCount", "userRenamed", "userReparented"
          FROM "Contexts"
         ORDER BY "contextType", "displayName"
      `)).rows;
    }

    if (rows.length === 0) return res.json([]);
    // One subtree: each unit says which contexts hold it as another kind of member.
    if (rootParam) await withSameUnit(db, rows);

    // Build nested structure by parentContextId.
    const byId = new Map();
    rows.forEach(r => byId.set(r.id, { ...r, children: [] }));
    const roots = [];
    byId.forEach(node => {
      if (node.parentContextId && byId.has(node.parentContextId)) {
        byId.get(node.parentContextId).children.push(node);
      } else {
        roots.push(node);
      }
    });

    // Sort by totalMemberCount DESC, then displayName ASC as tiebreaker.
    // Largest subtrees bubble to the top in every level — much more useful
    // than alphabetic for org-sized trees (99 departments, 500 managers).
    const cmp = (a, b) => {
      const at = a.totalMemberCount || 0;
      const bt = b.totalMemberCount || 0;
      if (at !== bt) return bt - at;
      return (a.displayName || '').localeCompare(b.displayName || '');
    };
    const sortRec = n => { n.children.sort(cmp); n.children.forEach(sortRec); };
    roots.sort(cmp);
    roots.forEach(sortRec);

    res.json(roots);
  } catch (err) {
    console.error('GET /contexts/tree failed:', err.message);
    res.status(500).json({ error: 'Failed to load context tree' });
  }
});

// ─── GET /api/contexts/:id ───────────────────────────────────────────
// The detail carries the context's roles (Accountable / Responsible) too: the
// detail page shows the template badge and the People block in one paint, and
// the roles lookup is one indexed read per context. /contexts/:id/roles stays
// for the People block's refresh after an add or remove.
router.get('/contexts/:id', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ attributes: null, members: [], subContexts: [], roles: [] });

  try {
    const attr = await db.queryOne(`
      SELECT c.*, s."displayName" AS "scopeSystemName", s."systemType" AS "scopeSystemType",
             a.name AS "sourceAlgorithmName",
             a."displayName" AS "sourceAlgorithmDisplayName",
             parent."displayName" AS "parentDisplayName",
             ${OWNER_COLUMNS}
        FROM "Contexts" c
        LEFT JOIN "Systems" s           ON c."scopeSystemId" = s.id
        LEFT JOIN "ContextAlgorithms" a ON c."sourceAlgorithmId" = a.id
        LEFT JOIN "Contexts" parent     ON c."parentContextId" = parent.id${OWNER_JOIN}
       WHERE c.id = $1
    `, [req.params.id]);

    if (!attr) return res.status(404).json({ error: 'Context not found' });
    // Formal structure or temporary work (contexts/unitKinds.js): how the page reads it.
    attr.unitFamily = unitFamilyOf(attr);

    // A context of an uploaded list says where it came from: its first and latest upload.
    if (attr.scopeSystemType === UPLOAD_SYSTEM_TYPE) Object.assign(attr, await uploadProvenance(db, attr.scopeSystemId));
    // Members a decision marked former (still counted in directMemberCount: their source lists them).
    const knowledge = await orgKnowledgeEnabled();
    attr.overriddenMemberCount = knowledge ? await overriddenMemberCount(db, req.params.id) : 0;

    const members = knowledge
      ? await loadMembers(req.params.id, attr.targetType, { limit: 50 })
      : plainMembers(await loadMembers(req.params.id, attr.targetType, { limit: 50, includeOverridden: true }));

    const subs = (await db.query(`
      SELECT id, variant, "targetType", "contextType", "contextCategory", "displayName",
             "directMemberCount", "totalMemberCount"
        FROM "Contexts"
       WHERE "parentContextId" = $1
       ORDER BY "displayName"
    `, [req.params.id])).rows;

    const roles = await loadContextRoles(req.params.id);

    res.json({ attributes: attr, members, subContexts: subs, roles });
  } catch (err) {
    console.error('GET /contexts/:id failed:', err.message);
    res.status(500).json({ error: 'Failed to load context details' });
  }
});

// ─── GET /api/contexts/:id/members ───────────────────────────────────
// Paginated members, as their source lists them. Optional ?search filters on the
// member's display name. A member a decision marked former (contexts/interviews/
// memberOverrides.js) is left out of the current members — `overriddenCount` says
// how many — unless ?includeOverridden=true, which lists them too, each with
// `overridden`. What the added sources say about the people of a unit is the
// People overview's (GET /contexts/:id/people, below).
router.get('/contexts/:id/members', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ data: [], total: 0 });

  try {
    const ctx = await db.queryOne(`SELECT "targetType", "contextCategory" FROM "Contexts" WHERE id = $1`, [req.params.id]);
    if (!ctx) return res.status(404).json({ error: 'Context not found' });

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 100, 1), 500);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const search = (req.query.search || '').toString().trim().slice(0, 200);
    const includeDescendants = req.query.include === 'descendants';
    const knowledge = await orgKnowledgeEnabled();
    const includeOverridden = req.query.includeOverridden === 'true' || !knowledge;

    // ?columns= — extra fields and linked items, as on the entity lists (not for a
    // context owner); ?sort=&dir= — any shown column, an added one too.
    const columns = parseColumnsParam(req.query);
    const { rows, total, overriddenCount } = await loadMembers(req.params.id, ctx.targetType, {
      limit, offset, search, withTotal: true, includeDescendants, includeOverridden,
      columns, contextOwner: !!req.user?.contextOwner, sort: req.query.sort, dir: req.query.dir,
    });
    if (!knowledge) return res.json({ data: plainMembers(rows), total, overriddenCount: 0 });
    res.json({ data: rows, total, overriddenCount });
  } catch (err) {
    console.error('GET /contexts/:id/members failed:', err.message);
    res.status(500).json({ error: 'Failed to load context members' });
  }
});

// ─── GET /api/contexts/:id/people ────────────────────────────────────
// The People overview of an organisational unit or a logical application: one
// row per person — the members its source lists, merged with what the added
// sources say about people (role, history, membership claims), with one status
// (current, cameBack, notConfirmed, leftDecided, left), their roles here, the
// claims about them, the open contradictions they are in and what they still
// hold. ?filter=current|former|all|decide, ?search, ?limit (100, max 500),
// ?offset; `counts` holds every filter's count. A reader without
// data.write.contexts (a context owner too) is answered from confirmed claims
// only. Rules: contexts/interviews/people.js; reads: peopleLoad.js.
// While organisation knowledge is off (featureFlags.js) the overview is plain
// membership: every listed member (none left out as marked former), no claims.
export const PEOPLE_DEPS = { db, loadMembers, loadRoles: loadContextRoles };
const plainLoadMembers = async (contextId, targetType, opts) => {
  const out = await loadMembers(contextId, targetType, { ...opts, includeOverridden: true });
  return { ...out, rows: plainMembers(out.rows) };
};
export const LISTED_PEOPLE_DEPS = { db, loadMembers: plainLoadMembers, loadRoles: loadContextRoles };

router.get('/contexts/:id/people', async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
  if (!useSql) return res.json({ data: [], total: 0, counts: { current: 0, former: 0, all: 0, decide: 0 } });
  try {
    const ctx = await db.queryOne(`SELECT id, "targetType", "contextCategory" FROM "Contexts" WHERE id = $1`, [req.params.id]);
    if (!ctx) return res.status(404).json({ error: 'Context not found' });
    if (!PROFILED_CATEGORIES.has(ctx.contextCategory)) {
      return res.status(400).json({ error: 'The people overview is for an organizational unit or a logical application.' });
    }
    res.json(await orgKnowledgeEnabled()
      ? await loadPeople(PEOPLE_DEPS, ctx, req.query, claimStatusesFor(req))
      : await loadListedPeople(LISTED_PEOPLE_DEPS, ctx, req.query));
  } catch (err) {
    console.error('GET /contexts/:id/people failed:', err.message);
    res.status(500).json({ error: 'Failed to load the people' });
  }
});

// ─── Helpers ─────────────────────────────────────────────────────────

// The SQL pieces that scope a member read to this context alone, or to it and
// every descendant. With descendants, $1 expands into "this context plus every
// descendant" via a recursive CTE, and the member rows are de-duplicated on
// memberId (a person could be a direct member of two sub-contexts; we want them
// once) — the DISTINCT adds a small sort cost but keeps counts and paging right.
// The page is sorted outside that de-duplication (loadMembers), so it can sort on
// any column and not only on the id DISTINCT ON needs first.
function memberScopeSql(includeDescendants) {
  if (!includeDescendants) {
    return { contextFilter: `cm."contextId" = $1`, distinct: '', distinctOrder: '', countExpr: '*' };
  }
  return {
    contextFilter: `cm."contextId" IN (
        WITH RECURSIVE subtree AS (
          SELECT id FROM "Contexts" WHERE id = $1
          UNION ALL
          SELECT c.id FROM "Contexts" c JOIN subtree s ON c."parentContextId" = s.id
        )
        -- CYCLE guard: corrupt parent chains must not recurse forever.
        CYCLE id SET "isCycle" USING "cyclePath"
        SELECT id FROM subtree
      )`,
    distinct: 'DISTINCT ON (m.id)',
    distinctOrder: 'ORDER BY m.id',
    countExpr: 'DISTINCT m.id',
  };
}

// While organisation knowledge is off (featureFlags.js) a member list is plain
// membership: every member, none marked former by a decision, no claim facts.
export function plainMembers(rows) {
  return rows.map(r => ({ ...r, overridden: null }));
}

// The search on the member's name, as a clause and its bind (appended to params).
function searchFilter(search, params) {
  if (!search) return '';
  params.push(likeContains(search));
  return ` AND m."displayName" ILIKE $${params.length} ESCAPE '\\'`;
}

// The current members and those a decision marked former, among the matching
// rows (`from`: the FROM … WHERE of the page read, without the override filter).
async function countMembers(from, countExpr, params, includeOverridden) {
  const counts = await db.queryOne(`
    SELECT COUNT(${countExpr}) FILTER (WHERE o.id IS NULL)::int AS current,
           COUNT(${countExpr}) FILTER (WHERE o.id IS NOT NULL)::int AS overridden
      ${from}
  `, params);
  const overriddenCount = counts?.overridden || 0;
  return { total: (counts?.current || 0) + (includeOverridden ? overriddenCount : 0), overriddenCount };
}

// A member's tags, as the list pages show them (lib/tagSort.js), when the page
// shows tags: the tag string, and the tag names to sort on when sorted by tags.
function memberTagSelect(tags, targetType, sort) {
  if (!tags) return '';
  return `, ${tagStringSql('m.id', targetType)} AS "tagString"${tagSortSelect(sort, 'm.id', targetType)}`;
}

// The row with its tags as pills (row.tags) instead of the string and sort column.
function withTagPills(row) {
  const { tagString, ...rest } = withoutTagSort(row);
  return { ...rest, tags: parseTags(tagString) };
}

export async function loadMembers(contextId, targetType, {
  limit = 100, offset = 0, search = '', withTotal = false, includeDescendants = false, includeOverridden = false,
  columns = [], contextOwner = false, sort, dir,
} = {}) {
  const table = MEMBER_TABLE[targetType];
  if (!table) return withTotal ? { rows: [], total: 0, overriddenCount: 0 } : [];

  // Every member table has displayName; the rest of the row is what the members
  // table shows for that kind of member (MEMBER_COLUMNS).
  const params = [contextId];
  const searchClause = searchFilter(search, params);
  const { contextFilter, distinct, distinctOrder, countExpr } = memberScopeSql(includeDescendants);
  // A context is a generated view of current state: a soft-deleted principal or
  // resource is no longer a member, in the list or in the total.
  const liveClause = SOFT_DELETE_TABLES.has(table) ? ' AND m."deletedAt" IS NULL' : '';
  const from = `
      FROM "ContextMembers" cm
      JOIN "${table}" m ON ${memberJoinOn(targetType)}
      ${OVERRIDE_JOIN}
     WHERE ${contextFilter}
       AND cm."memberType" = '${targetType}'${liveClause}
       ${searchClause}`;

  // Extra columns the reader picked (row.columns[<key>]), as the entity lists show
  // them; the sort is over the output names, so it is applied outside the read.
  const listCols = await memberListColumns(targetType, columns, { contextOwner, sort });
  const tags = memberTags(targetType, { contextOwner });
  const dataSql = `
    SELECT * FROM (
      SELECT ${distinct} m.id, m."displayName", ${MEMBER_COLUMNS[targetType]},
             cm."addedBy", cm."addedAt", cm."roleNames", ${OVERRIDE_COLUMNS}${listCols.selectSql}${memberTagSelect(tags, targetType, sort)}
        ${from} ${includeOverridden ? '' : 'AND o.id IS NULL'}
       ${distinctOrder}
    ) page
     ORDER BY ${memberOrderBy(targetType, sort, dir, listCols.keys, { tags })}
     LIMIT ${parseInt(limit, 10)} OFFSET ${parseInt(offset, 10)}
  `;
  const page = (await db.query(dataSql, params)).rows
    .map(r => attachListColumns(withOverride(tags ? withTagPills(r) : r), listCols.keys));
  const rows = targetType === 'Resource' ? await withResourceMemberFacts(page) : page;
  if (!withTotal) return rows;
  return { rows, ...(await countMembers(from, countExpr, params, includeOverridden)) };
}

export default router;
