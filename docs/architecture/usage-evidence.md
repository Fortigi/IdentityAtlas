# Usage evidence: activity and usage attribution (proposal)

!!! note "Status: proposal, nothing built"
    This page proposes how the core ontology should describe **usage**: what a source saw
    happen (activity), and which access that explains (attribution). It covers
    [#1870](https://github.com/Fortigi/IdentityAtlas/issues/1870) and
    [#1876](https://github.com/Fortigi/IdentityAtlas/issues/1876), and is written to sit
    next to the history work of [#1871](https://github.com/Fortigi/IdentityAtlas/issues/1871).
    The Turtle below is a draft: `ontology/core.ttl` only changes together with the
    migration and ingest entity that implement it (`npm run ontology:check` compares the two).
    Open decisions are listed at the end.

## The question

An access review today sees *that* someone holds something. It cannot see whether they use
it. Usage answers three questions a reviewer keeps asking:

1. **Is it used at all?** A grant, a group or a whole site nobody touches.
2. **Is all of it used?** Someone holds *Edit* and only ever reads.
3. **Which grant is the one in use?** Someone reaches a library through two groups and a
   direct grant: which of the three can go?

The first two need **activity**: who did what to which resource, and when. The third needs
**attribution**: matching that activity to the access paths that could have allowed it.

## What exists

- `PrincipalActivity` (migration 017) holds sign-ins only: one row per account, or per
  account and application, with the latest timestamps. Only the Entra ID crawler fills it.
  It is declared out of scope in `ontology/validation.json`.
- Nothing records activity **on a resource** (a file changed, a site visited), nothing
  records **what kind** of activity it was (read or write), and nothing records **what a
  source could see**, so "no activity" and "not measured" look the same.
- The effective-access engine models every permission as a resource `Capability @ Place`
  (`Edit @ Finance site`, `Modify @ \\server\Finance`) and keeps every path by which an
  account holds it. It treats the capability as opaque: nothing says that *Edit* allows a
  write and *Read* does not.

## Four additions

| | Addition | Kind | Written by |
|---|---|---|---|
| A | `ActivityObservations` | new table, new ingest entity | crawlers |
| B | `ActivityCoverage` | new table, new ingest entity | crawlers |
| C | `enabledActivities` on permission resources | new column on `Resources` | crawlers |
| D | `UsageAttributions` | new table, derived | Identity Atlas itself |

A new line in the header of `core.ttl`, next to the one about KNOWLEDGE:

> Beside the graph, ACTIVITY (`ia:Activity`): what a source SAW happen, as observations with
> the period they cover. An observation is evidence, never access: it creates no assignment,
> needs none to exist, and changes none. What it says about an assignment is derived
> (`ia:UsageAttribution`) and can be recomputed.

### A. Activity observations

One row is **what one source saw, for one actor and one target, of one kind, in one
period**. Not an event log: a crawler counts events into rows.

| Column | Type | Meaning |
|---|---|---|
| `id` | uuid | Deterministic from the key below. |
| `systemId` | integer → Systems | The source that saw it. |
| `principalId` | uuid → Principals, null | The actor. Null when the source does not say who. |
| `resourceId` | uuid → Resources, null | The target. Null when there is none (a sign-in to the directory). |
| `actorRef` | text, null | The source's own name for the actor (a SID, a UPN) when it could not be matched yet. |
| `activityType` | text, closed list | `SignIn`, `Read`, `Write`, `Delete`, `Execute`, `Administer`. |
| `activityDetail` | jsonb, null | The source's own words with their counts: `{"FileModified": 3, "FileUploaded": 1}`. |
| `outcome` | text, closed list | `Success` or `Failure` (refused, failed sign-in). |
| `observationKind` | text, closed list | `Events`, `LastKnown` or `Summary`, see below. |
| `periodStart`, `periodEnd` | timestamptz, null | The period the row covers. Null for `LastKnown`. |
| `firstObservedAt`, `lastObservedAt` | timestamptz | First and last time it happened inside the period, by the source's clock. |
| `eventCount` | bigint, null | How often. Null when the source gives no count. |
| `measuredAt` | timestamptz | When the crawler read it. |

At least one of `principalId`, `actorRef`, `resourceId` is set. That gives the three shapes
[#1870](https://github.com/Fortigi/IdentityAtlas/issues/1870) asks for:

| Shape | Actor | Target | Example |
|---|---|---|---|
| Account activity | yes | no | An account signed in. |
| Resource activity | no | yes | Files in a folder changed last week; nobody knows who. |
| Account on resource | yes | yes | Tessa edited files in the Invoices library. |

**Three kinds of observation, never added together:**

- `Events`: counted from an event stream (an audit log) for a fixed period. Periods of one
  source never overlap, so sending a period again replaces it: collecting twice counts once.
- `LastKnown`: the source keeps only a latest moment ("last modified by", "last sign-in").
  One row per actor, target and type, updated in place. No count, no period.
- `Summary`: the source's own total over its own window (a usage report over 30 days). Kept
  with that window; it cannot be split or summed with `Events`.

**The target is the nearest resource Identity Atlas models.** A file event lands on its
library or folder, never on a file: Identity Atlas does not model files, and file names are
not kept. It is stored once, at that level. "Activity in this site" is a query that walks
`Contains` down, not a second copy stored on the site, so nothing is counted twice.

**Six activity types, on purpose few.** They are the vocabulary attribution reasons with
("a write needs a permission that allows writing"). What the source called it
(`FileUploaded`, event 4663 `WriteData`) stays in `activityDetail`, the same split as
`origin` / `originDetail` on an assignment. Creating is a `Write`; sharing and changing
permissions are `Administer`.

### B. Coverage

**No observation is not the same as no activity.** A row in `ActivityCoverage` says what a
source was able to see, and only inside it does silence mean something.

| Column | Type | Meaning |
|---|---|---|
| `systemId` | integer → Systems | The source. |
| `resourceId` | uuid → Resources, null | The part of the source it holds for (one share, one site). Null = the whole system. |
| `activityType` | text | Which activity. |
| `observationKind` | text | Through which kind of observation. |
| `coveredFrom`, `coveredTo` | timestamptz | The period the source could see. |
| `actorsKnown` | boolean | Whether the source names who did it. |
| `note` | text, null | Why it is limited: "audit log keeps 180 days", "auditing is off on this share". |

A reviewer then reads one of four things for a grant, and the screen must keep them apart:

| What is shown | When |
|---|---|
| Used, last on … | An observation is attributed to it. |
| Not used since … | No observation, and coverage for that activity since that date. |
| Not measured | No coverage: the source does not report this, or not for this place. |
| Measured without names | Coverage with `actorsKnown = false`: the resource is active, but nobody can say who. |

### C. What a permission allows

A permission resource gets `enabledActivities`: the activity types holding it allows, for
example `{Read}` for *Read*, `{Read, Write, Delete}` for *Edit*, all six for *Full Control*.
The crawler sets it, because only the crawler knows what a level means, custom levels
included (`Contribute without Delete` is `{Read, Write}`).

This is the one change on the access side, and without it attribution cannot tell which of
two grants allowed a write. It is a real column, not `extendedAttributes`, because the
attribution query joins on it for every observation.

It also answers question 2 on its own: a grant that allows `Write` whose holder only shows
`Read` is a candidate to lower.

### D. Usage attribution (derived)

For one account, one target and one activity type, the access paths that could have
allowed it. Computed by Identity Atlas, never ingested, safe to throw away and rebuild.

| Column | Type | Meaning |
|---|---|---|
| `principalId`, `resourceId`, `activityType` | | The activity being explained (the sum of its observations). |
| `grantResourceId` | uuid → Resources, null | A permission that could have allowed it. Null in the single row that says "nothing explains this". |
| `viaResourceId` | uuid → Resources, null | The group the account holds it through. Null when held directly. |
| `evidence` | text, closed list | `Observed`, `Inferred`, `Possible` or `Unknown`, the words of #1876. |
| `candidateCount` | integer | How many paths could have allowed it. |
| `graphBasis` | text, closed list | `AtEventTime` when the access that existed then is known from history; `Current` when today's access was used instead. |
| `firstObservedAt`, `lastObservedAt`, `eventCount` | | Copied from the observations it explains. |
| `ruleId`, `ruleVersion`, `computedAt` | | Which rule concluded it. |

A path is a candidate when the account held the permission (directly or through a group),
the permission applies at the target (it sits on the target or on a place above it that
passes it down), it is not denied, and its `enabledActivities` include the activity type.
The engine's access routes already produce the first three.

| Evidence | When | What may be said |
|---|---|---|
| `Observed` | The source itself names the permission used (an Azure activity-log entry, a PIM activation). | "Used." |
| `Inferred` | Exactly one candidate path. | "This is the grant that allowed it." |
| `Possible` | Several candidate paths. | "One of these allowed it." None is marked as *the* one. |
| `Unknown` | No candidate path, or no usable history. | "Activity we cannot explain", a finding in itself: access through something not modelled. |

Rules that keep this honest:

- A grant counts as **unused** only when no observation is attributed to it, *not even as
  `Possible`*, inside its coverage.
- A grant that only ever appears as `Possible` next to another is **redundant, not unused**:
  removing either changes nothing for the user; removing both does.
- `Current` instead of `AtEventTime` lowers `Inferred` to `Possible` for anything that
  changed since. Today's access is never passed off as the access of that day.
- A group is used *for* something. Activity on the finance site says nothing about what the
  same group grants elsewhere.

## Draft Turtle

```turtle
# ─── Activity: what a source saw happen ──────────────────────────────────────
ia:Activity a owl:Class ;
    rdfs:label "Activity" ; rdfs:isDefinedBy <https://identityatlas.io/ontology> ;
    rdfs:comment "A table of what sources saw happen, kept apart from the graph: evidence of use. It creates no access and needs none." .

ia:ActivityObservation a owl:Class ; rdfs:subClassOf ia:Activity ;
    rdfs:label "Activity observation" ; rdfs:isDefinedBy <https://identityatlas.io/ontology> ;
    rdfs:comment "What one source saw, for one actor (principalId, or actorRef until matched; absent when the source names nobody) and one target (resourceId: the nearest modelled resource; absent for activity without a target), of one activity type and outcome, of one observation kind, in one period. Counted, not an event log. Stored once at the target; totals for the places above it are derived through Contains." ;
    ia:table "ActivityObservations" ; ia:identifierColumn "id" ; ia:identifierSqlType "uuid" ;
    ia:ingestEntity "activity-observations" .

ia:ActivityCoverage a owl:Class ; rdfs:subClassOf ia:Activity ;
    rdfs:label "Activity coverage" ; rdfs:isDefinedBy <https://identityatlas.io/ontology> ;
    rdfs:comment "What a source was able to see: which activity type, through which observation kind, for which period, for the whole system or one resource and what it contains, and whether it names the actor. Without coverage, the absence of observations means nothing." ;
    ia:table "ActivityCoverage" ; ia:identifierColumn "id" ; ia:identifierSqlType "uuid" ;
    ia:ingestEntity "activity-coverage" .

ia:UsageAttribution a owl:Class ; rdfs:subClassOf ia:Activity ;
    rdfs:label "Usage attribution" ; rdfs:isDefinedBy <https://identityatlas.io/ontology> ;
    rdfs:comment "Derived, never ingested: for the activity of one account on one resource, a permission (grantResourceId), held directly or through a group (viaResourceId), that could have allowed it, with how sure that is (evidence) and on which state of the graph it rests (graphBasis). Recomputed from observations and the graph; it never changes an assignment." ;
    ia:table "UsageAttributions" ; ia:identifierColumn "id" ; ia:identifierSqlType "uuid" .

ia:ActivityType a owl:Class ;
    rdfs:label "Activity type" ; rdfs:isDefinedBy <https://identityatlas.io/ontology> ;
    rdfs:comment "What was done, in the few words attribution reasons with. The source's own word is kept in activityDetail." .
ia:ActivityType_SignIn a owl:NamedIndividual, ia:ActivityType ; ia:typeValue "SignIn" ;
    rdfs:comment "Authenticated, to the system or to one application." .
ia:ActivityType_Read a owl:NamedIndividual, ia:ActivityType ; ia:typeValue "Read" ;
    rdfs:comment "Opened, viewed, downloaded or listed content." .
ia:ActivityType_Write a owl:NamedIndividual, ia:ActivityType ; ia:typeValue "Write" ;
    rdfs:comment "Created or changed content." .
ia:ActivityType_Delete a owl:NamedIndividual, ia:ActivityType ; ia:typeValue "Delete" ;
    rdfs:comment "Removed content." .
ia:ActivityType_Execute a owl:NamedIndividual, ia:ActivityType ; ia:typeValue "Execute" ;
    rdfs:comment "Ran something: a job, a deployment, a management operation." .
ia:ActivityType_Administer a owl:NamedIndividual, ia:ActivityType ; ia:typeValue "Administer" ;
    rdfs:comment "Changed who may do what: permissions, sharing, ownership, settings." .

ia:ActivityOutcome a owl:Class ;
    rdfs:comment "Whether it succeeded. A refused attempt is evidence too, of a different thing." .
ia:ActivityOutcome_Success a owl:NamedIndividual, ia:ActivityOutcome ; ia:typeValue "Success" .
ia:ActivityOutcome_Failure a owl:NamedIndividual, ia:ActivityOutcome ; ia:typeValue "Failure" .

ia:ObservationKind a owl:Class ;
    rdfs:comment "How the source knows. Rows of different kinds are never added together." .
ia:ObservationKind_Events a owl:NamedIndividual, ia:ObservationKind ; ia:typeValue "Events" ;
    rdfs:comment "Counted from an event stream for a fixed period. Periods of one source do not overlap; sending one again replaces it." .
ia:ObservationKind_LastKnown a owl:NamedIndividual, ia:ObservationKind ; ia:typeValue "LastKnown" ;
    rdfs:comment "The source keeps only the latest moment. No count, no period." .
ia:ObservationKind_Summary a owl:NamedIndividual, ia:ObservationKind ; ia:typeValue "Summary" ;
    rdfs:comment "The source's own total over its own window." .

ia:AttributionEvidence a owl:Class ;
    rdfs:comment "How sure it is that a permission allowed observed activity." .
ia:AttributionEvidence_Observed a owl:NamedIndividual, ia:AttributionEvidence ; ia:typeValue "Observed" ;
    rdfs:comment "The source itself names the permission that was used." .
ia:AttributionEvidence_Inferred a owl:NamedIndividual, ia:AttributionEvidence ; ia:typeValue "Inferred" ;
    rdfs:comment "The only path that could have allowed it." .
ia:AttributionEvidence_Possible a owl:NamedIndividual, ia:AttributionEvidence ; ia:typeValue "Possible" ;
    rdfs:comment "One of several paths that could have allowed it." .
ia:AttributionEvidence_Unknown a owl:NamedIndividual, ia:AttributionEvidence ; ia:typeValue "Unknown" ;
    rdfs:comment "No modelled path explains it, or the history needed is missing." .

ia:GraphBasis a owl:Class ;
    rdfs:comment "Which state of the access graph an attribution was computed on." .
ia:GraphBasis_AtEventTime a owl:NamedIndividual, ia:GraphBasis ; ia:typeValue "AtEventTime" .
ia:GraphBasis_Current a owl:NamedIndividual, ia:GraphBasis ; ia:typeValue "Current" .

ia:enabledActivities a owl:DatatypeProperty ; rdfs:domain ia:Resource ; ia:sqlType "ARRAY" ;
    ia:valueScheme ia:ActivityType ;
    rdfs:label "enabled activities" ; rdfs:isDefinedBy <https://identityatlas.io/ontology> ;
    rdfs:comment "On a permission resource: the activity types that holding it allows. Set by the crawler, which alone knows what a permission level means. Absent on resources that are not permissions, and where the source cannot say." .
```

Column properties (`activityType`, `outcome`, `periodStart` …) follow the existing
one-property-per-column rule and are left out here for length.

## What each source can give

| Source | Observation | Kind | Actor known | Needs |
|---|---|---|---|---|
| SharePoint: audit log (`FileAccessed`, `FileModified`, `FileUploaded`, `FileDeleted`, `PageViewed`, sharing events) | account on library / site: `Read`, `Write`, `Delete`, `Administer` | `Events` | yes | Auditing on; Graph `AuditLogsQuery-SharePoint.Read.All`. Kept 180 days. |
| SharePoint: item "modified" / "modified by" | account on library: `Write` | `LastKnown` | last writer only | Nothing extra: the crawler's current permissions. |
| SharePoint: site usage report | site: `Read`, `Write` | `Summary` | no | Graph `Reports.Read.All`; two days behind. |
| File share: folder and file timestamps | folder: `Write` | `LastKnown` | no | Nothing extra. Never used for `Read`: access times are unreliable. |
| File share: security log (5145 share access, 4663 object access) | account on folder: `Read`, `Write`, `Delete` | `Events` | yes | Auditing switched on per share, and a way to read the log (see below). |
| Entra ID: sign-in activity and sign-in log (today's `PrincipalActivity`) | account: `SignIn`; account on application: `SignIn` | `LastKnown`, `Events` | yes | As today. |
| Azure RM: activity log | account on scope: `Execute`, `Administer` | `Events` | yes, and often `Observed` attribution | Later. |

**Reading a file server's security log.** The file-share crawler runs on Linux and reads
shares over SMB; it cannot read a Windows event log. The proposal is a small scheduled
script on the file server that counts 5145 / 4663 events per account, folder and day into a
CSV in a hidden share, which the crawler reads like any other file. It keeps the crawler's
single way in (SMB, one read account) and leaves the raw events on the server.

**`PrincipalActivity` moves in, in a second step.** Its rows are observations of type
`SignIn` (per account: no target; per application: the application as target). First the
new tables are built beside it and filled by SharePoint and file shares; then
`PrincipalActivity` is migrated and kept as a view so its readers
(`app/api/src/lib/principalActivity.js`) do not change.

## Privacy

Activity is behaviour of named people, a heavier kind of personal data than a list of
permissions. The model keeps it small on purpose: counts per period, at the level of a
library or folder, never file names, never single events. Retention is a setting. Who may
see it follows who may see the account, with one extra rule worth deciding (below): a
context owner sees whether a grant is used, not a colleague's activity over time.

## What it makes possible

The lab usage plan (`tools/crawlers/sharepoint/dev/lab-usage-plan.json`) plants one case
per conclusion. Each persona carries an `expect` line; these are the tests of the model.

| Case in the lab | Conclusion | Needs |
|---|---|---|
| Direct Full Control on the contracts library, edited daily | Looks like a mistake, is in use: keep, or replace by the role group. | A + C + D |
| Direct Full Control on the credentials archive, holder active elsewhere, never opens it | Unused sensitive grant: remove. | A + B + D |
| Edit on the finance site, only reads invoices | Lower to Read. | A + C + D |
| Second site administrator who only reads | Administrator right never exercised. | A + C + D |
| Support employee reads the board minutes, readable by every employee | The over-wide grant is exploited, not theoretical: raise the priority. | A + D |
| Sales lead reads contracts that only her administrator right explains | Use resting on an administrator right alone. | A + D |
| Three sites nobody opens | Idle resources: archive candidates, with their owners. | A + B |

## Next to history

History ([#1871](https://github.com/Fortigi/IdentityAtlas/issues/1871)) and usage share two
things, and should use the same words for them:

- **Two clocks.** When it happened according to the source (`firstObservedAt`,
  `lastObservedAt`, `periodStart`; in history: `occurredAt`, `validFrom`) and when Identity
  Atlas learned it (`measuredAt`; in history: recorded time). Proposal: both features call
  the second one `measuredAt`.
- **The graph at a moment.** Attribution wants the access that existed when the activity
  happened. History is what provides it. Until it does, attribution runs on `Current` and
  says so (`graphBasis`), which is exactly the downgrade #1876 asks for.

Usage does not wait for history: observations and coverage are independent of it, and
attribution starts on `Current`.

## Open decisions

1. **The six activity types.** Is `Read / Write / Delete / Execute / Administer / SignIn`
   the right cut, or should `Create` and `Share` be their own types? (Proposed: no; they are
   in `activityDetail`.)
2. **`enabledActivities` as a core column on `Resources`**, set by every crawler that emits
   permissions. This is the only change to an existing core table.
3. **Period size.** Proposed: the crawler chooses, a calendar month by default and a day
   where volume allows. `lastObservedAt` gives the exact last date either way; days only
   add a finer chart. At 200,000 accounts, daily rows are roughly 30 times the monthly ones.
4. **Who may see activity.** Proposed: analysts see observations; context owners see only
   the conclusion per grant (used / not used since / not measured).
5. **Reading the file-server log through an export file** instead of giving the crawler a
   second protocol (WinRM / event-log RPC).
6. **`measuredAt` as the shared word** with the history feature.

## Build order

1. Lab usage: personas act in SharePoint and on the file shares (generator + plan), so there
   is something to collect.
2. A + B: migration, ingest entities `activity-observations` and `activity-coverage`,
   `core.ttl`, guard for the closed lists.
3. SharePoint crawler: `LastKnown` from "modified by" first (no new permission), then
   `Events` from the audit log.
4. File-share crawler: `LastKnown` from timestamps, then `Events` from the export file.
5. C: `enabledActivities` from both crawlers.
6. D: attribution on `Current`, for these two sources; "used / not used since / not
   measured" on the assignment in the access graph and in a report.
7. Fold `PrincipalActivity` in; Entra application sign-ins become the third attribution
   source (#1876's own example).
8. `AtEventTime`, when history lands.
