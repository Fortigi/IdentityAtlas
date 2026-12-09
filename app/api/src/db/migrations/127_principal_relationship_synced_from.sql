-- Identity Atlas — accounts that are synced copies of one another
--
-- An account synced from Active Directory into Entra ID is one account kept in two
-- directories. Both stay separate principals (each can hold permissions the other
-- cannot see), so the link between them is a principal-to-principal relationship:
-- principalId = the copy (the Entra account), relatedPrincipalId = the account it is
-- synced from (the AD account), relationshipType = 'SyncedFrom'.
--
-- The rows are derived after every crawl by the synced-accounts job from exact
-- anchors; this migration only widens the allowed values. No data changes.

ALTER TABLE "PrincipalRelationships" DROP CONSTRAINT IF EXISTS "PrincipalRelationships_type_check";
ALTER TABLE "PrincipalRelationships" ADD CONSTRAINT "PrincipalRelationships_type_check"
    CHECK ("relationshipType" IN ('Owner', 'Sponsor', 'SyncedFrom'));
