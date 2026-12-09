-- Identity Atlas — Context activity
--
-- When a context was last used and last changed, and by whom. Backs the tag
-- overview ("who made this tag, is anyone still using it?"): a tag is a manual
-- context, and its creator is already on "Contexts"."createdByUser".
--
-- A table of its own rather than columns on "Contexts", because every UPDATE
-- of a context writes a _history row and moves its updatedAt (018). Filtering
-- a list on a tag is not a change to the tag and must not look like one.
--
--   lastUsedAt / lastUsedBy       someone filtered a list, a matrix or a report
--                                 on the context. Stamped at most once an hour
--                                 per context (contexts/activity.js).
--   lastChangedAt / lastChangedBy someone renamed it or changed its members.
--                                 "ContextMembers"."addedBy" only says 'analyst',
--                                 and a removed member leaves no row at all.
--
-- One row per context, written on first use or change; a context that has none
-- has never been used since this migration.

CREATE TABLE "ContextActivity" (
    "contextId"     UUID PRIMARY KEY REFERENCES "Contexts" ("id") ON DELETE CASCADE,
    "lastUsedAt"    TIMESTAMPTZ,
    "lastUsedBy"    TEXT,
    "lastChangedAt" TIMESTAMPTZ,
    "lastChangedBy" TEXT
);
