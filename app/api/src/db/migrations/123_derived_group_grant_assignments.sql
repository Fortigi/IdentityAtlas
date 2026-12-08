-- Identity Atlas — assignments derived from a grant a group holds (#1785).
--
-- When a source grants a role to a GROUP (an Azure role assignment, a CSV grant,
-- an app role on a group), the source stores one row: the group holds it. The
-- people in that group hold it too, through the group, but no source sends a
-- row per member except the Entra crawler for its own app roles and group
-- nesting. So in the matrix a group-held Azure role had no cell for anyone in
-- the group.
--
-- The API now derives those rows itself, after every ingest
-- (src/ingest/groupGrantExpansion.js): each member, through declared Direct
-- memberships at any depth, gets an Indirect row on the resource. This column
-- marks such a row as the API's, not a source's:
--   * no crawler reconcile, full sync or delete-by-key removes a derived row
--     (they belong to no crawler run), and no crawler can write the flag;
--   * the derivation only ever deletes or rewrites derived rows;
--   * a crawler that later sends the same key takes the row over (the flag
--     goes back to false).
--
-- ADD COLUMN with a constant default is a catalog change only (PostgreSQL 11+),
-- so it is instant on a large table. The partial index covers only derived rows
-- and is what lets the derivation find its own rows without a scan.

ALTER TABLE "ResourceAssignments" ADD COLUMN IF NOT EXISTS "derived" boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "ix_RA_derived"
    ON "ResourceAssignments" ("resourceId", "principalId")
    WHERE "derived";
