# Usage evidence: activity and usage attribution (proposal)

!!! note "Status: observations and coverage are built, the rest is a proposal"
    `ActivityObservations` and `ActivityCoverage` (additions A and B) exist: migration 131,
    the ingest entities `activity-observations` and `activity-coverage`, and their
    description in `ontology/core.ttl`. `enabledActivities` (C) exists too: migration 132, a
    JSON list on `Resources`, set by the SharePoint and file share crawlers. Attribution (D)
    is still a proposal. The open decisions at the end were accepted as
    proposed on 2026-12-16.

    This page describes how the core ontology describes **usage**: what a source saw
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

- Before this design, `PrincipalActivity` (migration 017) held sign-ins only: one row per
  account, or per account and application, with the latest timestamps. Only the Entra ID
  crawler filled it, and it was declared out of scope in `ontology/validation.json`. It is
  gone: sign-ins are observations now (see [Sign-ins](#sign-ins)).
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
| `id` | uuid | Derived by the ingest from the key below; never sent. |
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
| `eventCount` | integer, null | How often. Null when the source gives no count. |
| `measuredAt` | timestamptz | When the crawler read it. |

The key of a row is the system, the actor (`principalId` or `actorRef`), the target,
`activityType`, `outcome`, `observationKind` and `periodStart`. At least one of
`principalId`, `actorRef`, `resourceId` is set. That gives the three shapes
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

A reviewer then reads one of four things for a grant, and the screen must keep them apart.
The screen states these as facts and draws no conclusion: no colour, and never "unused".
Something used twice a year shows nothing for months, and measuring may have started
yesterday; whether a gap matters is the reader's call.

| What is shown | When |
|---|---|
| Last seen … | An observation is attributed to it. |
| Nothing seen, measured since … | No observation, and coverage for that activity since that date. |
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

As built: a JSON array on `Resources` (`["Read", "Write"]`), `NULL` when the source does not
say, and an empty array for a permission that allows no activity (*Limited Access*, a
deny). The file share crawler derives it from the access level, the SharePoint crawler from
the permission level's own mask.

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

## Draft Turtle for what is not built yet

The activity classes, their value lists and column properties are in `ontology/core.ttl`
(search for `ia:Activity`); the generated [Core Model Reference](../reference/core-model.md)
lists them, `ia:enabledActivities` included. What follows is the draft for attribution. It enters
`core.ttl` together with the migration that implements it, because `npm run ontology:check`
compares the two.

```turtle
ia:UsageAttribution a owl:Class ; rdfs:subClassOf ia:Activity ;
    rdfs:label "Usage attribution" ; rdfs:isDefinedBy <https://identityatlas.io/ontology> ;
    rdfs:comment "Derived, never ingested: for the activity of one account on one resource, a permission (grantResourceId), held directly or through a group (viaResourceId), that could have allowed it, with how sure that is (evidence) and on which state of the graph it rests (graphBasis). Recomputed from observations and the graph; it never changes an assignment." ;
    ia:table "UsageAttributions" ; ia:identifierColumn "id" ; ia:identifierSqlType "uuid" .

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
```

## What each source can give

| Source | Observation | Kind | Actor known | Needs |
|---|---|---|---|---|
| SharePoint: audit log (`FileAccessed`, `FileModified`, `FileUploaded`, `FileDeleted`, `PageViewed`, sharing events) | account on library / site: `Read`, `Write`, `Delete`, `Administer` | `Events` | yes | Auditing on; Graph `AuditLogsQuery-SharePoint.Read.All`. Kept 180 days. |
| SharePoint: item "modified" / "modified by" | account on library: `Write` | `LastKnown` | last writer only | Nothing extra: the crawler's current permissions. |
| SharePoint: site usage report | site: `Read`, `Write` | `Summary` | no | Graph `Reports.Read.All`; two days behind. |
| File share: folder and file timestamps | folder: `Write` | `LastKnown` | no | Nothing extra. Never used for `Read`: access times are unreliable. |
| File share: security log (5145 share access, 4663 object access) | account on folder: `Read`, `Write`, `Delete` | `Events` | yes | Auditing switched on per share, and a way to read the log (see below). |
| Entra ID: sign-in activity and sign-in log | account: `SignIn`; account on application: `SignIn` | `LastKnown` | yes | `AuditLog.Read.All`. |
| Azure RM: activity log | account on scope: `Execute`, `Administer` | `Events` | yes, and often `Observed` attribution | Later. |

**Reading a file server's security log.** The file-share crawler runs on Linux and reads
shares over SMB; it cannot read a Windows event log. The proposal is a small scheduled
script on the file server that counts 5145 / 4663 events per account, folder and day into a
CSV in a hidden share, which the crawler reads like any other file. It keeps the crawler's
single way in (SMB, one read account) and leaves the raw events on the server.

### Sign-ins

Sign-ins are observations of type `SignIn`; the separate `PrincipalActivity` table is gone
(migration 133 copied its rows). There are two shapes, both of kind `LastKnown`:

| Row | Target | Outcome | `lastObservedAt` | `activityDetail` |
|---|---|---|---|---|
| The account's own latest sign-in | none | `Success` | The newest moment the source reports, whichever way the account signed in. | `source`, plus the source's separate timestamps under fixed names: `lastSignInDateTime` (interactive), `lastNonInteractiveSignInDateTime`, `lastSuccessfulSignInDateTime`, and for an application `lastApplicationAuthSignInDateTime` and `lastDelegatedClientSignInDateTime`. |
| The last sign-in of an account **to** an application | the application's service principal | one row for `Success`, one for `Failure` | The last such sign-in the crawler saw in the sign-in log. | `source`. |

The separate timestamps are kept because readers differ on purpose. Lists and reports read
"last sign-in" as `lastObservedAt`: an account that only signs in non-interactively is in
use. The risk engine reads the interactive (or else the successful) timestamp only, as it
always did; widening that would move risk scores that are already stored. One module holds
every such reading: `app/api/src/lib/signInActivity.js`.

Two things changed with the move. An application that only signs in as itself (application
authentication) now has a last sign-in in lists and reports; before, only its interactive
and non-interactive sign-ins counted there. And the count of sign-ins per application is no
longer kept: it was a total over a moving window on a row that outlives the window, and
nothing read it.

Sign-ins per day (kind `Events`, from the same sign-in log) are a later step. They multiply
the number of rows by the days kept, so they need a retention rule first.

## Where it shows

User and resource pages have an **Activity** tab, read from `ActivityObservations` and
`ActivityCoverage` only.

- **User** (`GET /api/user/:id/activity` and `GET /api/user/:id/activity/resources`): the
  sign-ins, then one row per resource and activity type: last seen, how often (only where
  the source counted), refused, measured on.
- **Resource** (`GET /api/resources/:id/activity`): coverage first (declared on the resource
  itself, else on the nearest resource that contains it, else for the whole system), then one
  row per account and activity type. Activity on what the resource contains (`Contains`
  edges) counts for the resource. A logged name without a matching account is shown as that
  name, not hidden.

The wording follows the vocabulary rule: a count appears only where events were counted, and
an empty list reads as "not used since" only where coverage is declared. Both lists stop at
500 rows and say so.

The **Timeline** tab of a user and of a resource has a "Usage" switch, off by default
(`?usage=1` on the timeline endpoints). Switched on, each observation row in the window
becomes one event at its `lastObservedAt`: "Read: <resource>" on an account, "<account>
read" on a resource (with "further down" for what it contains). A counted row says how
often; a `LastKnown` row says that earlier use is not recorded; a refused attempt reads as
refused. Usage events are added after the changes are cut to the limit and are not in the
added / removed / changed counts. A context owner never gets them.

A context owner gets the sign-ins only. The two new endpoints are not in the owner access
list (`auth/ownerAccess/endpoints.js`), so they answer 403 there, and the pages do not ask.

## Used, not used, not measured

The first, small form of attribution (D), worked out when the list is read and not stored
(`app/api/src/usage/grantUsage.js`). On the list of everything an account holds
(`GET /api/access-graph/principal/:id/holdings`), each permission that says where it applies
(`targetNodeId`) and what it allows (`enabledActivities`) carries `usage`:

| Answer | When | Shown as |
|---|---|---|
| `used` | The account was seen doing something the permission allows, at the place it applies to or below it (`Contains`). | "Last seen <day>", for what, how often where counted. What it allows on top, was measured and was not seen follows as "Nothing seen of …, measured since …". |
| `notUsed` | Nothing seen, and the source would have seen it. | "Nothing seen", "Measured since <day measuring started>"; what could not be measured is named as such. |
| `notMeasured` | Nothing seen and nothing says the source could have seen it. | "Not measured". |

What keeps "not used" honest:

- Only coverage of kind `Events` can show absence. A `LastKnown` source knows the latest
  writer of a library, not that nobody else wrote before.
- Only coverage with `actorsKnown` counts: without a name, activity cannot be laid next to
  one account's grant.
- A refused attempt is not use.
- Activity past an inheritance break is not use of a permission set above it. The crawlers
  put `propagates = false` on the `Contains` edge to a folder, site or list that stopped
  inheriting; a permission from higher up does not reach there.
- "Since" is the latest start among the kinds of activity that were measured: the day from
  which the absence holds for all of them.

What this form does not do yet, and D will:

- It does not tell which of several grants allowed an activity. Every grant that could
  explain it reads as used, so two overlapping grants both read "Used" (D calls the second
  one redundant).
- It reads today's access (`Current`), not the access of the day of the activity.
- Sign-ins to applications are not laid next to app roles yet.
- A group's own row (a group holding a permission) has no answer; the answer is on the
  account's row, also when it holds the permission through a group.

This is the one piece of usage a context owner sees: the conclusion per grant, on a list
they may already read. No activity of a colleague is shown with it.

### Who holds access here

The same answer from the other end (`app/api/src/usage/holderUsage.js`,
`GET /api/resources/:id/holder-usage`), shown on a resource's **Activity** tab between
"What is measured here" and "Who was active". One tab, because both lists answer one
question: who can get in here, and what was seen. "Who was active" also shows people
without a grant here (activity found through a group not loaded, or a name the source
logged without an account).

- On a **place** (a share, a folder, a site, a list): one row per account and permission
  that applies there. That is every permission set on the place itself and every one it
  inherits from above, with "Set on <where>" for an inherited one. Inheritance follows what
  the crawlers recorded: it stops at a `Contains` edge with `propagates = false`, and a
  grant with `propagationScope = 'self'` does not reach below the place it is set on.
- On a **permission**'s own page: its holders only, at the place it is set on.

The answer is **relative to the place**: "seen" means seen at this place or below it. A
permission set on a share reads "Last seen …" on the share for somebody who only ever opens
one folder, and "Nothing seen" on every other folder.

Only accounts are listed. A group that holds a permission is on the permission's page as
its holder; the group's members are listed here with "Through a group", because the
crawlers store what a member holds through a group as that member's own (`Indirect`) row.
Coverage is the nearest declaration above the place and, unlike access, does not stop at an
inheritance break: it is about what the source measured, not about who may get in.

The list is by name, not by answer, and nothing is coloured: it states what was seen and
draws no conclusion. It can be filtered on the answer, searched and exported. It stops at
1,000 rows (by name) and says so. A context owner who may open the resource gets the
Activity tab with this list only; the two other parts are the activity of named colleagues
and stay closed. The answer per row is built by the same function as on the account's
list, so the two cannot disagree.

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
7. Fold `PrincipalActivity` in (done: see [Sign-ins](#sign-ins)); Entra application sign-ins
   become the third attribution source (#1876's own example).
8. `AtEventTime`, when history lands.
