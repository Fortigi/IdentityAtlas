# Context upload — your own lists as context trees

**Status:** built (first slice). Organisation units and applications only; no
activity / hours import, no sources page, no knowledge graph.

An analyst often has a list the tool cannot crawl: a spreadsheet of customers
with an account manager and the people who work for each, or an application
register with owners and the groups each application uses. *New context tree →
Upload a list* turns such a file into a context tree, and uploading the same list
again updates that tree instead of creating a second one.

## The one decision: an upload is a source

An uploaded list is modelled as a **source system**, not as a fourth context
variant. Everything the tool already does for an imported tree then applies
unchanged:

| Concern | How an upload gets it |
|---|---|
| Where the tree is listed | `variant = 'synced'`, `scopeSystemId` = the list's system → the tree panel shows it under *Imported · Klanten (upload)* |
| Template | `contextType` `OrgUnit` / `LogicalApplication`; the ingest normalisation derives `contextCategory` |
| Owner → Accountable | `ownerUserId` = the owner cell; the synced-owner reconcile (`ingest/contextOwners.js`) states it as the Accountable |
| Members | `ContextMembers`, `addedBy = 'sync'`, through the ingest's context-members path |
| Re-import updates in place | context `id` = deterministic GUID of (list system, tree, key) → same ids every run |
| Removing what left the file | the ingest's full-sync delete, bounded to the list's own contexts by `scopeSystemId` |
| History | the `_history` triggers record every change, as for any source |
| Read-only tree | imported trees are not edited in place; the source (the file) is |
| Deleting | the one thing an upload does differently: see "Deleting a list" |

Each list is one `Systems` row: `systemType = 'Upload'`, no tenant,
`displayName = '<list name> (upload)'`. `systemType` is an open vocabulary
(no closed list in the ingest or the ontology), so no vocabulary change is
needed; `Upload` never appears in `assignmentType` or `resourceType`.

### Why not a fourth variant

A `variant = 'uploaded'` would need its own reconcile, its own read-only rule,
its own owner handling and its own tree-panel group — a second copy of each
synced mechanism, kept in step by hand (decision principle A4: reuse the
variant + reconciliation pattern). The only thing an upload adds that a crawler
does not have is *the upload run itself*, which gets its own small table.

## `ContextUploads` (migration 098)

One row per upload run of a list — the history of a list's uploads.

| Column | Meaning |
|---|---|
| `systemId` | the list (FK `Systems`, cascade) |
| `rootContextId` | the root context of the list's (first) tree |
| `fileName` | the file as uploaded |
| `template` | `OrganizationalUnit` \| `LogicalApplication` |
| `keyColumn`, `mapping` | the confirmed mapping (jsonb) — the next re-import starts from it |
| `rowCount` | data rows in the file |
| `created`, `updated`, `unchanged`, `removed` | context counts for the run |
| `unmatchedMembers` | member values that matched nothing |
| `uploadedBy`, `uploadedAt` | who and when |

The context page reads the first and the latest row of its system and shows
*"Uploaded from klanten.xlsx on 3 Oct 2026 by …; last updated by upload on …"*,
and the same facts in *More details*.

Migration 098 also adds an expression index on `lower(email)` of `Principals`:
member matching and the owner reconcile compare e-mail addresses
case-insensitively, and without it each would be a sequential scan.

## Flow

```
POST /api/contexts/uploads/analyze   multipart file (+ listId)
   → parse (csv / xlsx) → column profile → heuristic guess → optional AI refinement
   ← { uploadDraftId, columns[], guess, aiUsed, existingList? }

POST /api/contexts/uploads/preview   { uploadDraftId, mapping }
   ← counts (create / update / unchanged / not in this file), member match
     stats, the first 50 unmatched values, validation errors

POST /api/contexts/uploads/apply     { uploadDraftId, mapping, removeMissing }
   → system (ingest systems path) → contexts (ingest contexts path)
   → members (ingest context-members path) → SameUnitAs links + Responsible
     roles (the add-only context-links ingest internals) → member counts
   → ContextUploads row
   ← result + rootContextId

GET  /api/contexts/uploads           the lists, each with its latest upload

GET    /api/contexts/uploads/:listId/contents   what deleting the list would remove
DELETE /api/contexts/uploads/:listId            delete the list
```

All six need `data.write.contexts`.

The file is kept server-side between the steps as a draft: written to
`<UPLOAD_ROOT>/context-uploads/<uuid>.<ext>` with a small JSON sidecar, re-read
by each step (parsing is cheap; nothing is held in memory between requests),
deleted after apply and swept after two hours. There is no small size cap —
the large-file policy holds — but a list over 50,000 data rows is refused with
a sentence saying so.

### Write path

The apply step builds ingest records and runs them through the same internals
`POST /api/ingest/*` uses (`runIngest` in `routes/ingest/handlers.js`, and the
row inserters of `routes/ingest/contextLinks.js`). There is no parallel writer.

- **Contexts.** One batch holds every tree of the list (the full-sync delete is
  scoped to the system, so a batch per tree would delete the other tree).
  Ids are computed with the ingest's own `deterministicGuid`, namespaced per
  tree, and sent with `parentContextId` already resolved.
  The batch is always a full sync scoped to `{ variant: 'synced', scopeSystemId }`
  — a delta would keep a stored value for a cell the file has emptied
  (`COALESCE`). With `removeMissing = false` (default) the contexts not in the
  file are kept by sending them back unchanged, and reported as *not in this
  file*; with `true` they are left out, so the full sync removes them.
- **Members.** One full-sync batch for the list. The ingest bounds that delete
  to memberships of contexts the system owns and never touches an analyst's
  own memberships. A kept context's existing memberships are sent along, so
  keeping a context also keeps its members. (An upload whose member columns
  match nobody at all sends an empty batch, which the ingest treats as "nothing
  to say": the previous memberships then stay.)
- **Batch size.** The ingest takes 50,000 records per batch; two trees of a
  large list, or its memberships, can be more, and then go as one ingest
  session (start / continue / end), which reconciles at its end exactly as one
  batch would.
- **Root.** `externalId = '__root__'`, `displayName` = the list name. Rows go
  under it, or under their parent row when a parent column is mapped.

## Deleting a list

An imported tree is normally not deleted here: the next crawl would bring it
back. An uploaded list has no crawl — only a person uploading the file makes it
again — so its tree offers *Delete this list…* next to *Re-import…*. That is
what makes an upload safe to try: import, look, and delete when the result is
not what was hoped for.

A list is deleted whole, never one tree of it: its contexts of every kind
(the people tree and the linked resources tree), then its `Systems` row, in one
transaction (`deleteList` in `contexts/upload/lists.js`). Everything that hangs
on a context goes with it through the foreign keys' `ON DELETE CASCADE`:
memberships, Accountable / Responsible roles, `SameUnitAs` links, and what
people recorded on the units (members added by hand, interviews and their
claims, "marked former" decisions, workbench investigations). The upload runs
(`ContextUploads`) go with the system. A change request that named one of the
units stays, without the link. The accounts, people and resources the list
pointed at are not touched, and `_history` keeps the record of what was there.

Because other people's work can sit on the units, the confirmation is built
from `GET …/contents`: it counts the trees, units and memberships and names
each kind of recorded work that would go. Both statements carry the test
`systemType = 'Upload'` themselves, so the route cannot be aimed at a
crawler's contexts.

## Mapping

| Field | Meaning |
|---|---|
| `template` | `OrganizationalUnit` or `LogicalApplication` |
| `listName` | root name and system name |
| `nameColumn` | the context's display name |
| `keyColumn` | its `externalId`; defaults to the name column. Re-import matches on it |
| `ownerColumn` | → `ownerUserId` (e-mail, employee id or external id; the reconcile resolves) |
| `responsibleColumn` | → Responsible roles, add-only |
| `parentColumn` | parent key → hierarchy under the root |
| `memberColumns[]` | `{ column, kind: Identity\|Principal\|Resource, shape: list\|long, role, responsibility }` — at most two kinds; `role` and `responsibility` see *Roles* |
| `attributeColumns[]` | → `extendedAttributes`, key = the header as written |
| `findResources` | `null` (off) or `{ byName }`: find each unit's resources by its key — see *Finding resources by key* |
| `levels[]` | `{ column, groups }`, at most 3, outermost first: arrange the units by these columns — see *Arranging the units* |
| `factColumns[]` | at most 6 columns shown at the top of each unit's page; each is kept as an attribute too |

One kind of member per context (the context rule). A second member column of
another kind makes a second tree, *"Klanten · Resources"*, with the same keys,
each pair linked `SameUnitAs`.

**Shapes.** `list`: one cell holds several values split on `;`, `,` or a line
break — except a cell that is one name written `Surname, Given` (one comma,
at most four words before it, one word after it: `Dijkstra, Ruben`,
`van der Berg, Jan`, `Jansen, J.`), which stays one value. `long`: several rows share a key, one member per row; the other columns
are read from the first row of the key.

**SharePoint cells** (`contexts/upload/cellValues.js`). A person or lookup
column exported from SharePoint reads `Alice Example;#27;#Bob Sample;#16`:
such a cell splits on `;#` and the lookup ids are dropped. A person claim
(`i:0#.f|membership|alice@example.com`) and `Name <address>` become the
address. The owner cell is read the same way but never split on a comma
(`Example, Alice` is one owner). The column profile reports such a column as
shape `lookup`, and an unlabelled multi-valued one is guessed as accounts.

**Matching order** (first unique hit wins; a value matching two candidates is
ambiguous and unmatched):

- accounts: e-mail / UPN, then `employeeId`, then `externalId`, then the name;
- people: e-mail, then `employeeId`, then the name;
- resources: `externalId`, then exact display name when unique.

**The name** (`lib/nameMatch.js`, shared with the owner resolution of the
contexts ingest). Both sides are normalised: accents dropped, case and extra
whitespace ignored, one trailing ` | Org` or ` (Org)` dropped, `Last, First`
read as `First Last`, dots / hyphens / underscores read as spaces. A
normalised-equal name matches when exactly one **user** account has it (else
exactly one principal of any type) — reported as *by name*. Failing that, a
**near miss**: Jaro-Winkler ≥ 0.93 on the normalised names and at least 0.03
ahead of the runner-up — reported as *fuzzy*, and every fuzzy match is listed in
the preview as *value → account* (the first 50) before anything is written. A
runner-up closer than that is ambiguous, never a guess. Name candidates come
from a trigram lookup per value (`<%` word similarity: the displayName index
of migration 013 for accounts, the search index of migration 091 for people).

**Owners.** The preview matches the owner column the same way and reports
resolved / by name / fuzzy / not found with samples. On apply every matched
owner is written as the unit's Accountable (insert-only, `addedBy 'sync'`),
next to the contexts ingest's own resolution (`ingest/contextOwners.js`:
externalId, employeeId, e-mail, then the normalised name). The ingest does
**not** take near misses: deciding one needs a runner-up per owner across the
whole directory, which for a crawl of thousands of owners against hundreds of
thousands of accounts is not a cheap set-based step; its name step is an index
lookup per still-unresolved owner plus an equality test.

## Arranging the units

A list often says more than who is in each unit: whether a project is still
going (*Status*), when it started, which department owns it. "Arrange the units
by" turns such columns into the tree (`contexts/upload/levels.js`):

- Each level puts a unit under a **group** named after its value in that
  column. `groups` renames values: `{ "Closed": "Finished", "Cancelled":
  "Finished" }` puts both in one group. An empty cell goes to *No <column>*.
- The groups are contexts of the list like the units, in every tree of the
  list, keyed by their path: `__level__:Finished › Platform`. A re-import
  finds them again; a unit that changes group keeps its own id and only moves.
  A key in the file cannot start with `__level__:`.
- A group carries the column it groups by in `extendedAttributes.groupedBy`.
  It has no members of its own, so its page lists the units under it
  (`GET /api/contexts/:id/grouped-units`): each with its member count, who is
  Accountable and Responsible for it, and the role names of its members.
- Only units at the top of the list's own hierarchy are arranged; a unit with a
  parent in the list stays under it. A level cannot be the parent column.
- A group no unit is in any more is not kept, whatever "remove units not in the
  file" says: it is derived from the file, there is nothing of its own to keep.
  It is not counted as *not in this file* either.
- Groups have no members, owner or resources; finding resources by key skips
  them. The preview counts the units without them and lists the groups apart.

**The guess** (`arrangeGuess.js`), for a list of organisational units without
a parent column: the first *status* column (status, state, phase, fase…) with at
most 12 values, folded into *Active* and *Finished* when a value says the unit
is done (closed, cancelled, afgerond, gesloten, retired…; every other value is
*Active*); then a *department* column (department, afdeling, division…) with at
most 30 values. The details shown on each unit: the status, the date columns and
the department. The analysis returns each column's values with their row counts
(at most 50 distinct, else none) for the wizard's group editor, and the limits
the mapping check holds (`limits: { levels, facts }`).

**Details on each unit.** `GET /api/contexts/:id` of a unit of an uploaded list
returns `uploadFacts`, the `factColumns` of the list's latest upload; the page
shows those attributes under its title. A date cell with no time is stored as
the day (`2026-01-05`), so it no longer reads as midnight UTC in another time
zone.

## What the units are

"The units are" sets the `contextType` of the units (`mapping.unitKind`):
departments, teams, projects, programmes or other units, the generic unit type. The list
root and the groups of "Arrange the units by" stay generic units. The choices come
from the API (`unitKinds` in the analysis, declared once in
`app/api/src/contexts/unitKinds.js`); a mapping saved before this question has
none, and gets the guess.

The ontology splits the organisational units in two families (`ontology/core.ttl`):
**formal units** (Department, Team, CostCenter, OU, ManagerHierarchy,
AdministrativeUnit and the generic unit), the standing organisation, and **work units**
(Project, Program), work with a start and an end. `npm run ontology:check`
fails when the types flagged `workUnit` in the context-type registry
(`tools/crawlers/shared/classifications/context-types.json`, which `unitKinds.js` derives
`WORK_UNIT_TYPES` from) and the ontology's `ia:WorkUnit` subclasses disagree. `GET /api/contexts/:id` returns the family as `unitFamily`
(`formal`, `work`, or null for anything that is not an organisational unit), so
the UI holds no copy of the list.

**The guess** (`guessUnitKind` in `arrangeGuess.js`): a list name with
*programm* in it is programmes, with *project* in it projects; otherwise a list
with a status column and a date column is projects; else other units.

**The page of a work unit** opens on what its people hold of its own resources
(`GET /api/contexts/:id/unit-access`, `contexts/unitAccess.js`): the people down
with their role in the project, the resources of its resource half (the context
linked by *Same unit*) across, how each person holds each resource (the
strongest of direct, through a group, eligible; and whether a business role
gives it), and per resource how many people outside the project hold it too.
A resource nobody holds, inside the project or out (a folder whose rights sit on its
permission entries), is left out, and the page says how many. The People list sits open under it. A work unit without a resource half gets
the team overview, as a formal unit does.

## Finding resources by key

A project administration names each project by a code (`PRJ-25026`), and the
groups, sites and shares made for a project carry that code in their name —
spelled the way whoever made them spelled it. With `findResources` on, the
upload adds a resources tree (*"Projects · Resources"*) next to the people tree,
each pair linked `SameUnitAs` like any second tree, and puts in each unit the
resources found for its key (`contexts/upload/resourceKeys.js`):

| Step | Rule | Example for `PRJ-25026` |
|---|---|---|
| **by key** | The key's runs of letters and digits, glued together, equal one run of the resource's name or external id, or up to three neighbouring runs glued together. Case and accents ignored. A key shorter than four characters is never searched for. | matches `PRJ-25026 IGA`, `prj_25026_iga`, `SG-PRJ25026-Members`, `PRJ 25026`; not `PRJ-250260`, `PRJ-25O26` (letter O), `XPRJ25026` |
| **by number** | Only when every key of the list is one shared letter prefix plus four digits or more: a run that *is* the number. | `25026-IGA` |
| **by name** (opt-in, `byName`) | For resources that carried no key: every significant word of the resource name (not *PRJ, team, members, owners, site, …*, not a year) occurs in the unit name, a word of five letters or more allowed one small spelling difference (Jaro-Winkler ≥ 0.92). A single word only when it is the unit's whole name. A name that fits two units goes to neither (ambiguous). | `PRJ-Kafka-Platform` → *Kafka event streaming platform* |

A resource that holds two keys belongs to both units (a shared group is real).
Ownership resources (`GroupOwnership`, …, `lib/ownershipTypes.js`) and deleted
ones are never matched: an ownership resource is named after what it owns.

Candidates are fetched by index, never by scanning every resource: per key its
longest run (preferring one with a digit — the `25026` of `PRJ-25026`) as a
trigram `ILIKE` on the displayName index of migration 013, and per unit name a
`<%` / `%` trigram lookup; at most 200 candidates per value. The rules above
then decide in JS.

The preview counts what was found by key, by number and by name, the units that
found nothing and the ambiguous names, and lists the first 50 of each — the
matches by name open, as a judgement the analyst checks before importing.

Finding resources makes a resources tree, which counts as one of the list's two
kinds of member: it fits next to one other kind, or fills a resources column's
own tree.

## Roles: what members do, and who answers for the unit

A project list names people per role: *Project sponsor*, *Project manager*,
*Architect*, *Team members*. Each such column is a member column of people
with two more fields:

- **`role`**: the column's role name (defaults to its header). Every member
  it matches carries it on their membership, `ContextMembers.roleNames`
  (migration 129, a JSON array): a person in two columns of one unit has both,
  *["Project sponsor", "Team member"]*. The People overview shows them, and a
  matrix context condition can keep only one role (`roleNames` on the
  condition; the choices come from `GET /contexts/:id/role-names`). They
  are open-ended, in the source's words: not a responsibility, and they grant
  nothing.
- **`responsibility`**: `Accountable` or `Responsible`. The column's
  matched members also answer for the unit (`ContextRoles`). A column of
  people is written as the person (`identityId`), a column of accounts as the
  account. One column at most is Accountable, and not beside the Owner column;
  a unit with several Accountables in that column takes the first, with a
  warning. Accountable rows are the owner reconcile's own
  (`addedBy 'sourceOwner'`): the contexts ingest drops them on every import
  and the upload writes them again, so a changed column moves the Accountable.
  Responsible rows are add-only, like the Responsible column's.

Matching a role through **people** rather than accounts matters since the AD
sync: every person has an Entra and an AD account, so a name matches two
accounts and is ambiguous; it matches one person.

**The guess.** In an organisation-unit list, two or more columns of names
(not addresses) whose headers name a role (*sponsor, owner, manager, lead,
architect, analyst, officer, advisor, …*, Dutch too) are a roster: each
becomes a people column named after its header, and team columns of names join
them. The first that says *sponsor / owner / opdrachtgever* is Accountable, the
first after it that says *manager / lead / responsible* Responsible. One such
column alone is still the Owner column. The AI refinement keeps the guessed
role and responsibility of a column it keeps.

## The best guess (and the AI)

Deterministic heuristics always produce a complete guess
(`contexts/upload/guess.js`), ported from the Org Info prototype's column
profile and header recognition (`orgtruth/import/profileColumns.js`,
`orgtruth/propose/heuristic.js`, `names.js`): header words in Dutch and English
(*naam/name, eigenaar/owner, leden/members/users/gebruikers,
resources/applicaties/groepen, bovenliggend/parent*), value shapes (e-mail),
and the key = the first unique, fully filled column (a header that says
*id / code / key / nummer* first).

When the report generator's model server is configured
(`NL_REPORTS_LLM_URL`), the guess is offered to it for refinement with a
12-second budget and a JSON schema. Its answer is validated (every column it
names must exist; kinds and templates from the closed lists) and merged field by
field; the fields it changed are returned as `aiFields` so the wizard can mark
them. A slow, failing or invalid answer leaves the heuristic guess untouched.
The AI never blocks an upload and never writes: the analyst's confirmed mapping
is what is applied (decision principle B3).

## Not in this slice

A sources page, a model page, signals, review, the knowledge graph, activity /
hours imports, a downloadable list of unmatched values (the first 50 are shown),
streaming parse.
