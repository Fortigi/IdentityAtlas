# Audit History & Historical Queries

Identity Atlas v5 uses a shared `_history` audit table populated by PostgreSQL triggers. Every insert, update, and delete on tracked tables is recorded as a JSONB snapshot — giving you a complete, queryable change history without any application-level code.

!!! note "v4 to v5 change"
    v4 used SQL Server system-versioned temporal tables (`FOR SYSTEM_TIME` syntax). v5 replaced these with a single `_history` table and trigger-based recording after the migration to PostgreSQL. The concept is the same — automatic change tracking — but the query syntax is different.

---

## How It Works

A generic PostgreSQL trigger function (`fg_record_history`) fires on INSERT, UPDATE, and DELETE. It writes one row to `_history` per actual change:

| Column | Type | Description |
|--------|------|-------------|
| `id` | `bigserial` | Auto-incrementing primary key |
| `tableName` | `text` | Name of the source table (e.g. `Principals`, `Resources`) |
| `rowId` | `text` | The `id` value of the changed row |
| `operation` | `char(1)` | `I` = insert, `U` = update, `D` = delete |
| `changedAt` | `timestamptz` | Timestamp of the change |
| `rowData` | `jsonb` | Full row snapshot after the change (or the deleted row for `D`) |
| `prevData` | `jsonb` | Previous row state (NULL for inserts) |

### Tracked Tables

| Table | Tracked | Row key strategy |
|-------|---------|------------------|
| `Principals` | Yes | surrogate `id` |
| `Resources` | Yes | surrogate `id` |
| `ResourceAssignments` | Yes | composite `resourceId\|principalId\|assignmentType` |
| `ResourceRelationships` | Yes | composite `parentResourceId\|childResourceId\|relationshipType` |
| `IdentityMembers` | Yes | composite `identityId\|principalId` |
| `AssignmentPolicies` | Yes | surrogate `id` |
| `Systems` | Yes | surrogate `id` |
| `ActivityObservations`, `ActivityCoverage` | **No** — rewritten by every crawl; sign-in moments alone would generate excessive audit noise, and the rows are their own time series |
| `RiskScores` | **No** — recalculated on each scoring run |

!!! note "Composite-key tables (migration 018)"
    Some relationship tables have no surrogate `id` column — the primary key is a tuple of foreign keys. Migration 018 (April 2026) updated `fg_record_history()` to synthesise a deterministic `a|b|c` row key for these tables so their changes land in `_history`. Before 018, those inserts and deletes were silently skipped, which is why the Recent Changes timeline on v5 installations only backfills from the date that migration ran, not from initial data load.

### No-op Filtering

The UPDATE trigger uses a `WHEN (OLD IS DISTINCT FROM NEW)` clause, so re-ingesting unchanged rows during a sync does not generate audit entries. This is critical because the crawler upserts every row on every run.

---

## Query Patterns

### Full change history for a single entity

```sql
-- All versions of a principal, newest first
SELECT "changedAt", operation, "rowData", "prevData"
FROM "_history"
WHERE "tableName" = 'Principals'
  AND "rowId" = 'principal-guid-here'
ORDER BY "changedAt" DESC;
```

### Changes within a time range

```sql
-- All resource assignment changes in the last 30 days
SELECT "rowId", operation, "changedAt", "rowData"
FROM "_history"
WHERE "tableName" = 'ResourceAssignments'
  AND "changedAt" >= now() - interval '30 days'
ORDER BY "changedAt" DESC;
```

### Detecting what changed in an update

```sql
-- Compare rowData vs prevData to see what fields changed
SELECT
  "changedAt",
  "prevData"->>'department' AS old_department,
  "rowData"->>'department'  AS new_department
FROM "_history"
WHERE "tableName" = 'Principals'
  AND "rowId" = 'principal-guid-here'
  AND operation = 'U'
  AND "prevData"->>'department' IS DISTINCT FROM "rowData"->>'department'
ORDER BY "changedAt" DESC;
```

### Deleted entities

```sql
-- Resources that were deleted (no longer in the current table)
SELECT "rowId", "changedAt", "rowData"->>'displayName' AS name
FROM "_history"
WHERE "tableName" = 'Resources'
  AND operation = 'D'
ORDER BY "changedAt" DESC;
```

### Point-in-time reconstruction

To reconstruct the state of an entity at a specific point in time, find the most recent history row at or before that timestamp:

```sql
-- What did this principal look like on January 15, 2026?
SELECT "rowData"
FROM "_history"
WHERE "tableName" = 'Principals'
  AND "rowId" = 'principal-guid-here'
  AND "changedAt" <= '2026-01-15 23:59:59+00'
ORDER BY "changedAt" DESC
LIMIT 1;
```

---

## How the UI Uses History

The entity detail pages (User Detail, Resource Detail, Business Role Detail) query `_history` to build a **Version History** section that shows diffs between sync runs. The API endpoint compares consecutive `rowData` / `prevData` snapshots and highlights changed fields.

---

## Retention

By default, history is retained indefinitely. For environments with high churn, add a periodic cleanup job:

```sql
-- Delete history older than 2 years
DELETE FROM "_history"
WHERE "changedAt" < now() - interval '2 years';
```

The Admin page provides a **History Retention** setting (the History Retention section under **Admin → Data**) to configure automatic cleanup. See [Admin → Data](../admin/data-tab.md#deleted-data-history-retention).

---

## Adding History to a New Table

To track a new table, create triggers that call the existing `fg_record_history` function:

```sql
-- INSERT: record, except during a system's initial load (see below)
CREATE TRIGGER trg_history_ins
AFTER INSERT ON "MyNewTable"
FOR EACH ROW
WHEN (current_setting('identity_atlas.initial_load', true) IS DISTINCT FROM 'on')
EXECUTE FUNCTION fg_record_history();

-- DELETE: always record
CREATE TRIGGER trg_history_del
AFTER DELETE ON "MyNewTable"
FOR EACH ROW EXECUTE FUNCTION fg_record_history();

-- UPDATE: only when something actually changed
CREATE TRIGGER trg_history_upd
AFTER UPDATE ON "MyNewTable"
FOR EACH ROW
WHEN (OLD IS DISTINCT FROM NEW)
EXECUTE FUNCTION fg_record_history();
```

The trigger function is generic — it works with any table that has an `id` column.

### A system's initial load

The rows a system brings in on its **first** sync are not recorded as individual
"created" events (migration 073). Until one of a system's syncs has completed —
when refresh-views stamps `Systems."lastSyncDateTime"` — the ingest engine sets
`identity_atlas.initial_load = 'on'` with `SET LOCAL` in each batch's transaction,
and the INSERT trigger skips those rows. Updates and deletes are still recorded,
every later sync records its inserts, and nothing outside the ingest engine sets
the flag.

The load itself is recorded instead, once per table and system: an anchor event
with `rowId = 'initial-load:<systemId>'`, operation `I`, `rowData =
{"initialLoad": true, "systemId": …}` and no `prevData`. It is written by the
first batch of the load and never again. No entity has that rowId, so entity
timelines never show it, and the matrix scope timeline's as-of reconstruction
ignores it. What it does do is keep `historyStart` (`matrix/scopeHistory.js`) at
the load time: with no per-row inserts, the anchor is the table's first event.

Why an anchor rather than a row per insert: for imported data a per-row creation
event was never true. A principal that has existed in the source for nine years
was not created on the day it was imported. "This system's rows arrived at T" is
what is true, and one event states exactly that. It follows that rows of a
system loaded *later* also have no insert event, so a scope timeline point
between two systems' loads counts the later system's rows as present — they
were, in the source.

The reason to skip the rows at all is volume: at 41 million assignments the
initial load's history was 25.7 of 34.9 GB and cost more insert time than all of
`ResourceAssignments`' indexes together ([Scale Rehearsal](scale-rehearsal.md)).

`test/demo-dataset/Simulate-History.sql`, which back-dates history to give the
demo a timeline, synthesises the insert events it back-dates for rows that have
none.
