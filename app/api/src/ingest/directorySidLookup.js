// Resolve Windows security identifiers (SIDs) to the directory objects that carry them.
//
// A Windows access-control list names its trustees by SID, never by objectGUID. The
// LDAP crawler keys every account and group on its objectGUID and keeps the SID in
// extendedAttributes.objectSid, so a crawler that reads ACLs (a file server, an
// on-premises SharePoint, SQL Server logins) has to turn each SID into the row the
// directory crawler already wrote — the same way the Azure RM crawler references
// Entra objectIds instead of writing its own copies of the accounts.
//
// Which directory: the caller's own `Systems.directorySystemId` (systemBoundary.js
// links a dependent to the Active Directory that shares its tenantId). Without that
// link nothing is resolved and `directoryLinked` is false, so the caller can tell
// "this SID is unknown" apart from "there is no directory to ask yet".
//
// db is injected so the logic is unit-testable without a live database.

// S-1-<authority>-<sub>... ; AD SIDs stay far below 18 parts. Checked part by part,
// so there is no nested regex quantifier to backtrack on hostile input.
const SID_PARTS_MAX = 18;
const AUTHORITY = /^\d{1,15}$/;
const SUB_AUTHORITY = /^\d{1,10}$/;
function isSid(s) {
  const parts = s.split('-');
  if (parts.length < 3 || parts.length > SID_PARTS_MAX || parts[0] !== 'S' || parts[1] !== '1') return false;
  return AUTHORITY.test(parts[2]) && parts.slice(3).every((p) => SUB_AUTHORITY.test(p));
}

// The most SIDs one request may ask about. A file server's ACLs name a few thousand
// distinct trustees at most; the cap only stops a malformed request from becoming
// one huge ANY() array.
export const MAX_SIDS_PER_REQUEST = 20000;

/** Validate and de-duplicate the request body. Pure. */
export function normalizeSidQuery(body) {
  const systemId = Number.isInteger(body?.systemId) ? body.systemId : null;
  const raw = Array.isArray(body?.sids) ? body.sids : [];
  const sids = [...new Set(raw.filter((s) => typeof s === 'string').map((s) => s.toUpperCase()).filter(isSid))];
  return { systemId, sids, tooMany: sids.length > MAX_SIDS_PER_REQUEST };
}

/** The directory the caller is linked to, when its key may see it; null otherwise. */
export async function resolveLinkedDirectory(db, callerSystemId, allowedSystemIds = null) {
  if (callerSystemId === null || callerSystemId === undefined) return null;
  const row = await db.queryOne(`SELECT "directorySystemId" FROM "Systems" WHERE "id" = $1`, [callerSystemId]);
  const dir = row?.directorySystemId ?? null;
  if (dir === null) return null;
  if (Array.isArray(allowedSystemIds) && !allowedSystemIds.map(Number).includes(Number(dir))) return null;
  return Number(dir);
}

// Live accounts and groups of one directory whose objectSid is in the list. Accounts
// are Principals, groups are Resources; both are answered, labelled by kind.
export const SID_LOOKUP_SQL = `
  SELECT upper(p."extendedAttributes" ->> 'objectSid') AS sid, p.id::text AS id, 'principal' AS kind,
         p."principalType" AS type, p."displayName" AS "displayName"
    FROM "Principals" p
   WHERE p."systemId" = $2 AND p."deletedAt" IS NULL
     AND upper(p."extendedAttributes" ->> 'objectSid') = ANY($1::text[])
  UNION ALL
  SELECT upper(r."extendedAttributes" ->> 'objectSid'), r.id::text, 'resource',
         r."resourceType", r."displayName"
    FROM "Resources" r
   WHERE r."systemId" = $2 AND r."deletedAt" IS NULL
     AND upper(r."extendedAttributes" ->> 'objectSid') = ANY($1::text[])`;

/**
 * Map each SID the directory knows to its row. A SID held by two rows (a restored
 * object, say) keeps the first one the query returns; the rest of the answer is
 * unaffected.
 * @returns {Promise<{directoryLinked: boolean, directorySystemId: number|null, matches: Object}>}
 */
export async function lookupDirectorySids(db, callerSystemId, sids, allowedSystemIds = null) {
  const directorySystemId = await resolveLinkedDirectory(db, callerSystemId, allowedSystemIds);
  if (directorySystemId === null) return { directoryLinked: false, directorySystemId: null, matches: {} };
  if (sids.length === 0) return { directoryLinked: true, directorySystemId, matches: {} };
  const { rows } = await db.query(SID_LOOKUP_SQL, [sids, directorySystemId]);
  const matches = {};
  for (const r of rows) {
    if (matches[r.sid]) continue;
    matches[r.sid] = { id: r.id, kind: r.kind, type: r.type, displayName: r.displayName };
  }
  return { directoryLinked: true, directorySystemId, matches };
}
