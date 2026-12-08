-- Identity Atlas — who opened a saved matrix, and when.
--
-- A deployment collects saved matrices by the hundred, and nothing recorded
-- whether anybody still looked at one: the row only knows who made it and who
-- last CHANGED it. "Can this go?" had no answer short of asking around.
--
-- One row per (saved matrix, person), the same shape as MatrixShareAccesses
-- (062) — which already answers this question for a share's recipients. It is a
-- table of its own rather than columns on SavedMatrixFilters on purpose:
-- opening a matrix must not read as a CHANGE to it. A column there would move
-- nothing in updatedBy/updatedAt, but it would add an event to the matrix's
-- history trail (069) on every open.
--
-- `userKey` is the opener's email / UPN / name — the same actor string a save
-- is attributed to — or 'unknown' on an auth-disabled install.
--
-- Forward-only: a matrix nobody has opened since this migration has no rows,
-- which the list shows as "not since tracking began", not as "never".

CREATE TABLE "SavedMatrixOpens" (
    "id"            BIGSERIAL PRIMARY KEY,
    "savedFilterId" UUID NOT NULL REFERENCES "SavedMatrixFilters" ("id") ON DELETE CASCADE,
    "userKey"       TEXT NOT NULL,
    "firstOpenedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "lastOpenedAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
    "openCount"     INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "uq_SavedMatrixOpens_filter_user" UNIQUE ("savedFilterId", "userKey")
);
