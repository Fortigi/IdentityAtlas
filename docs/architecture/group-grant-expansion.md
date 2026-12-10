# Group-grant expansion

When a source grants something to a **group**, the people in that group have it
too. Identity Atlas stores that for them, once, for every source. This page
says how and why.

Code: `app/api/src/ingest/groupGrantExpansion.js`. Column: `ResourceAssignments.derived`
(migration 123). Issue: [#1785](https://github.com/Fortigi/IdentityAtlas/issues/1785).

## The problem it solves

The matrix reads **stored** assignments only ([Matrix internals](matrix.md)). A
source that grants a role to a group stores one row: the group holds it. Azure
RM does this for every role assigned to a group, and so do the CSV and SQL
connectors. With nothing stored for the members, a member of a group that holds
*Contributor* on a subscription had no cell on that row, so an application
owner could not see who had access to their resource through a group.

The Entra crawler had already solved this for its own data: it writes an
`Indirect` row per member for app roles held by a group, and for group nesting.
Every other source would have needed its own copy of that code. This is the one
copy, in the data layer.

## When it runs

After every ingest, as the first step of the post-ingest refresh
(`routes/ingest/matrixViews.js → refreshAfterIngest`), **before** the matrix views
are rebuilt, so the rebuild already shows the result. Because it runs after
*any* crawler, it does not matter which system ingested last: the Azure grant
and the Entra memberships are joined whenever either changes.

It runs in one transaction, under an advisory lock, as set-based SQL:

| Step | What |
|---|---|
| holders | live groups (`GROUP_RESOURCE_TYPES`) that hold a live, source-sent `Direct` grant |
| members | every account in a holder through `Direct` memberships at any depth. A recursive `UNION` ends membership cycles |
| desired | one `Indirect` row per (resource, account), the holding groups in `extendedAttributes.viaGroupIds` |
| apply | delete derived rows no longer desired, rewrite changed ones, insert missing ones |

A failure is logged and the previous derivation stays; the views still refresh.

## Rules

- **Only `Direct` edges count**, for the grant and every membership hop. An
  `Eligible` membership or grant is not access today. Derived and `Indirect`
  rows are never followed.
- **No doubling.** An account that already holds the resource `Direct` or
  `Indirect` in a row a source sent gets no derived row. That keeps the Entra
  crawler's own app-role and nesting rows as they are. A direct member of a
  group therefore does not also get an `I` on that group, the same as before.
- **Governed** when the grant or any membership on the way is governed: access
  through a governed group is governed. One row per (resource, account).
- **`effect` and `propagationScope`** are copied from the grant, a deny winning,
  so the [effective-access engine](effective-access-engine.md) folds a group's
  Azure role down the scope tree for each member. `matrix/inheritedAccess.js`
  still skips the group itself (it has no column); its members are holders of
  their own.
- **Nothing invented.** A group the directory does not know (deleted in Entra,
  role still in Azure) is not a holder: its grant stays visible as the group's
  own row, with nobody derived under it.
- **`viaGroupIds`** lives in `extendedAttributes`, not a column: it is
  provenance for display, never filtered or joined on. The hover card on an `I`
  recomputes the full route anyway.

## Who owns a derived row

`derived = true` marks a row as the API's, not a source's:

- **No source reconcile removes it.** `reconcileBounds` (full sync, sessions,
  staged finalize, timestamp reconcile) and delete-by-key all exclude it. The
  rules live in `ingest/derivedAssignments.js`.
- **No crawler can write the flag** (`SERVER_MANAGED_COLUMNS`).
- **A source that sends the same key takes the row over**: every upsert path
  sets `derived = false` on conflict.
- **The derivation only ever deletes or rewrites derived rows.** A soft-deleted
  source row with the same key is revived as derived.

The very first run on an install records no per-row history, like a system's
initial load: those rows describe access that already existed.

## Scale

Rows added = for each live `Direct` grant held by a group, its transitive
account members, minus pairs a source already stored. For an Entra-only tenant
that is close to zero: Entra already stores app roles and nesting per member.
For Azure RM it is (members of each holding group) × (roles that group holds),
counted once per role assignment and not per scope beneath it, because scope
inheritance stays query-time in the engine.

The run is bounded by `GROUP_GRANT_EXPANSION_MAX_ROWS` (default 20,000,000).
Above it the run changes nothing and logs how many rows it would have been.

**Not yet measured at scale.** The recursive walk and the diff are set-based
and use the `ix_RA_derived` partial index, but have not been timed on the
40-million-row rehearsal set.
