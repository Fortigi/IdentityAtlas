-- Identity Atlas — does a saved matrix still work?
--
-- A saved matrix is a stored question about data that keeps changing under it.
-- The context it filters on gets deleted, the attribute it reads disappears
-- from the source, the department it names is renamed — and the matrix stays in
-- the list looking exactly like one that works. Finding out meant opening each
-- one.
--
-- This holds the outcome of the last check per saved matrix: what could not be
-- resolved (`problems`, the same warnings the matrix itself reports when it
-- drops a condition) and how many subjects and resources it still matches. The
-- list reads it as Works / Broken / Empty.
--
-- `matrixUpdatedAt` is the matrix row's updatedAt as it stood when it was
-- checked. A check is only current while the two are equal; once the matrix is
-- changed the list says "not checked" until the next check, instead of
-- vouching for a filter it never looked at. Compared in SQL, never in the
-- browser: the column keeps microseconds a JavaScript date does not.
--
-- Derived data: it is recomputed after every crawl, when a matrix is saved and
-- on request, so nothing here is worth keeping across a database clean.

CREATE TABLE "SavedMatrixHealth" (
    "savedFilterId"   UUID PRIMARY KEY REFERENCES "SavedMatrixFilters" ("id") ON DELETE CASCADE,
    "checkedAt"       TIMESTAMPTZ NOT NULL DEFAULT now(),
    "matrixUpdatedAt" TIMESTAMPTZ,
    "subjectCount"    INTEGER,
    "resourceCount"   INTEGER,
    "problems"        JSONB NOT NULL DEFAULT '[]'::jsonb
);
