/**
 * Synced accounts: one account kept in two directories.
 *
 * An account synced from Active Directory into Entra ID shows up twice: once from
 * the AD crawler, once from the Entra crawler. They are not two accounts of one
 * person (like a regular and an admin account), and not one account either: each
 * can hold permissions the other cannot see. Identity Atlas keeps both principals
 * and ties them with a PrincipalRelationships row:
 *
 *   principalId = the copy (Entra account) ─SyncedFrom→ relatedPrincipalId = the source (AD account)
 *
 * The match is on exact anchors, never on names:
 *   • the copy's onPremisesImmutableId = the source's sourceAnchor (base64 of
 *     mS-DS-ConsistencyGuid, else objectGUID — what Entra Connect / Cloud Sync use)
 *   • else the copy's onPremisesSecurityIdentifier = the source's objectSid
 * Only a copy whose source says it is still synced (onPremisesSyncEnabled) counts:
 * a once-synced account converted to cloud-only keeps its immutableId but is no
 * longer a copy of anything. Both sides must be live and in different systems.
 *
 * Rows this job derived carry extendedAttributes.derivedBy = 'synced-accounts' and
 * are the only ones it removes or rewrites: a SyncedFrom row a source states
 * itself (through /ingest/principal-relationships) is left alone.
 *
 * Not system-scoped: the two halves of a pair come from different systems by
 * definition. One set-based statement over the whole table, run after every crawl
 * (postCrawlJobs.js), so it costs two scans of Principals, not a query per account.
 */

export const DERIVED_BY = 'synced-accounts';

export const DERIVE_SYNCED_ACCOUNTS_SQL = `
WITH copies AS (
  SELECT c.id, c."systemId",
         NULLIF(c."extendedAttributes"->>'onPremisesImmutableId', '')        AS anchor,
         NULLIF(c."extendedAttributes"->>'onPremisesSecurityIdentifier', '') AS sid
    FROM "Principals" c
   WHERE c."deletedAt" IS NULL
     AND c."extendedAttributes"->>'onPremisesSyncEnabled' = 'true'
), candidates AS (
  SELECT c.id AS "copyId", s.id AS "sourceId", c."systemId", 'sourceAnchor' AS "matchedOn", 1 AS prio
    FROM copies c
    JOIN "Principals" s ON s."extendedAttributes"->>'sourceAnchor' = c.anchor
   WHERE c.anchor IS NOT NULL AND s."deletedAt" IS NULL AND s."systemId" IS DISTINCT FROM c."systemId"
  UNION ALL
  SELECT c.id, s.id, c."systemId", 'objectSid', 2
    FROM copies c
    JOIN "Principals" s ON s."extendedAttributes"->>'objectSid' = c.sid
   WHERE c.sid IS NOT NULL AND s."deletedAt" IS NULL AND s."systemId" IS DISTINCT FROM c."systemId"
), pairs AS (
  SELECT DISTINCT ON ("copyId") "copyId", "sourceId", "systemId", "matchedOn"
    FROM candidates
   ORDER BY "copyId", prio, "sourceId"
), removed AS (
  DELETE FROM "PrincipalRelationships" pr
   WHERE pr."relationshipType" = 'SyncedFrom'
     AND pr."extendedAttributes"->>'derivedBy' = '${DERIVED_BY}'
     AND NOT EXISTS (SELECT 1 FROM pairs p
                      WHERE p."copyId" = pr."principalId" AND p."sourceId" = pr."relatedPrincipalId")
  RETURNING 1
), written AS (
  INSERT INTO "PrincipalRelationships"
         ("principalId", "relatedPrincipalId", "relationshipType", "systemId", "extendedAttributes")
  SELECT "copyId", "sourceId", 'SyncedFrom', "systemId",
         jsonb_build_object('derivedBy', '${DERIVED_BY}', 'matchedOn', "matchedOn")
    FROM pairs
  ON CONFLICT ("principalId", "relatedPrincipalId", "relationshipType") DO UPDATE
     SET "extendedAttributes" = EXCLUDED."extendedAttributes",
         "systemId"           = EXCLUDED."systemId",
         "modifiedDateTime"   = now() AT TIME ZONE 'utc'
   WHERE "PrincipalRelationships"."extendedAttributes"->>'derivedBy' = '${DERIVED_BY}'
     AND ("PrincipalRelationships"."extendedAttributes" IS DISTINCT FROM EXCLUDED."extendedAttributes"
          OR "PrincipalRelationships"."systemId" IS DISTINCT FROM EXCLUDED."systemId")
  RETURNING (xmax = 0) AS inserted
)
SELECT (SELECT count(*) FROM pairs)::int                              AS "pairs",
       (SELECT count(*) FROM written WHERE inserted)::int              AS "added",
       (SELECT count(*) FROM written WHERE NOT inserted)::int          AS "changed",
       (SELECT count(*) FROM removed)::int                             AS "removed"`;

/**
 * Put each half of a synced pair that belongs to nobody yet under the person its
 * other half belongs to. A synced copy IS the same account, so this needs no
 * matching rule and no Account Linking configuration: certainty 100, signal
 * 'syncedAccount'. An account an analyst ever rejected from a person (a
 * 'rejected' IdentityMembers tombstone) is never attached again; a pair whose
 * halves already sit under two different persons is left for the analyst.
 */
export const ATTACH_SYNCED_ACCOUNTS_SQL = `
WITH pairs AS (
  SELECT "principalId" AS account, "relatedPrincipalId" AS partner
    FROM "PrincipalRelationships" WHERE "relationshipType" = 'SyncedFrom'
  UNION
  SELECT "relatedPrincipalId", "principalId"
    FROM "PrincipalRelationships" WHERE "relationshipType" = 'SyncedFrom'
), candidates AS (
  SELECT DISTINCT ON (pa.account)
         pa.account AS "principalId", m."identityId", m."accountType", m."accountTypePattern"
    FROM pairs pa
    JOIN "IdentityMembers" m
      ON m."principalId" = pa.partner AND m."analystOverride" IS DISTINCT FROM 'rejected'
   WHERE NOT EXISTS (SELECT 1 FROM "IdentityMembers" x WHERE x."principalId" = pa.account)
   ORDER BY pa.account, m."isPrimary" DESC NULLS LAST, m."identityId"
), attached AS (
  INSERT INTO "IdentityMembers"
         ("identityId", "principalId", "isPrimary", "accountType", "accountTypePattern",
          "accountEnabled", "displayName", "linkSignals", "linkConfidence")
  SELECT c."identityId", c."principalId", false, c."accountType", c."accountTypePattern",
         p."accountEnabled", p."displayName", to_jsonb('syncedAccount'::text), 100
    FROM candidates c
    JOIN "Principals" p ON p.id = c."principalId" AND p."deletedAt" IS NULL
  ON CONFLICT ("identityId", "principalId") DO NOTHING
  RETURNING "identityId"
), recount AS (
  UPDATE "Identities" i
     SET "accountCount" = COALESCE(i."accountCount", 0) + n.added
    FROM (SELECT "identityId", count(*)::int AS added FROM attached GROUP BY "identityId") n
   WHERE i.id = n."identityId"
  RETURNING 1
)
SELECT (SELECT count(*) FROM attached)::int AS "attached",
       (SELECT count(*) FROM recount)::int  AS "identities"`;

const firstRow = (res) => res?.rows?.[0] || {};

/**
 * Derive the SyncedFrom pairs from the anchors.
 * @param {{query: Function}} runner - db module or an in-transaction pg client
 * @returns {Promise<{pairs:number, added:number, changed:number, removed:number}>}
 */
export async function deriveSyncedAccounts(runner) {
  const row = firstRow(await runner.query(DERIVE_SYNCED_ACCOUNTS_SQL));
  return { pairs: row.pairs || 0, added: row.added || 0, changed: row.changed || 0, removed: row.removed || 0 };
}

/**
 * Attach unlinked halves of synced pairs to their partner's person.
 * @returns {Promise<{attached:number, identities:number}>}
 */
export async function attachSyncedAccounts(runner) {
  const row = firstRow(await runner.query(ATTACH_SYNCED_ACCOUNTS_SQL));
  return { attached: row.attached || 0, identities: row.identities || 0 };
}
