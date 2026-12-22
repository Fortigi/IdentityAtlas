# Shared connector vocabularies

Some of the fields a connector fills are **closed**: the database accepts a fixed set of
values and nothing else. How an assignment is held is one of three values; what kind of
account a principal is, one of eight. Every one of those lists is declared **once**, as a
JSON file under
[`tools/crawlers/shared/vocabularies/`](https://github.com/Fortigi/IdentityAtlas/tree/main/tools/crawlers/shared/vocabularies),
and every connector, wizard dropdown and validator reads it from there.

This page is the reader's map of that folder: which lists exist, what a single entry
carries, and what breaks if one drifts. If you are **adding** a value, follow
[Maintaining the core ontology](../contributing/maintaining-the-ontology.md#where-a-closed-value-list-lives)
instead — it has the step-by-step recipes.

## The lists

| File | Fills | Accepted values |
|---|---|---|
| `principal-types.json` | `Principals.principalType` | `User`, `ServicePrincipal`, `ManagedIdentity`, `WorkloadIdentity`, `AIAgent`, `ExternalUser`, `SharedMailbox`, `MachineAccount` |
| `assignment-types.json` | `ResourceAssignments.assignmentType` | `Direct`, `Indirect`, `Eligible` |
| `assignment-origins.json` | `ResourceAssignments.origin` | `Automatic`, `Requested`, `Discovered` |
| `relationship-types.json` | `ResourceRelationships.relationshipType` | `Contains`, `GrantsAccessTo`, `DelegatesScope`, `HasAppRole`, `HasOwnership`, `HasAppOwnership`, `HasApplicationPermission`, `SyncedFrom` |
| `principal-relationship-types.json` | `PrincipalRelationships.relationshipType` | `Owner`, `Sponsor`, `SyncedFrom` |
| `context-variants.json` | `Contexts.variant` | `synced`, `generated`, `manual` |
| `context-categories.json` | `Contexts.contextCategory` | `OrganizationalUnit`, `LogicalApplication`, `Tag`, `Segment`, `Catalog` |
| `context-target-types.json` | `Contexts.targetType`, `ContextMembers.memberType` | `Identity`, `Resource`, `Principal` |
| `context-role-types.json` | `ContextRoles.roleType` | `Accountable`, `Responsible` |
| `context-relationship-types.json` | `ContextRelationships.relationshipType` | `SameUnitAs` |
| `context-member-added-by.json` | the `addedBy` column of the three context edge tables | `sync`, `algorithm`, `analyst`, `sourceOwner` |
| `certification-decision-outcomes.json` | `CertificationDecisions.decision` | `Approve`, `Deny`, `DontKnow`, `NotReviewed` |
| `certification-redirect-reasons.json` | `CertificationReviewers.redirectReason` | `Delegated`, `Forwarded`, `Reassigned`, `Escalated` |

`resourceType` and `contextType` are deliberately **not** here: both are open, so a
connector may send any value. See [What you get](overview.md) per connector for the ones
the built-in crawlers produce.

## What one entry carries

`vocabulary.schema.json`, in the same folder, shapes every file. An entry is always at
least its stored `value` — the string the database holds and every consumer compares
against — and may carry two kinds of extra field.

**Semantic** fields say what the value *means* to the product, and `principal-types.json`
requires both on every entry:

| Field | What reads it |
|---|---|
| `nonHuman` | Whether the account is nobody's — a service principal, a managed identity, a server's own machine account. Account linking never correlates one to a person and never reports one as an orphan; the [access graph](../reference/experimental-features.md#access-graph) calls them out as non-human holders |
| `riskClass` | Which classifier set [risk scoring](../architecture/llm-and-risk-scoring.md) scores the account with: `human` gets the stale-sign-in and guest checks, `agent` gets structural signals only |

The two are kept apart on purpose. They answer different questions, and collapsing them
into one flag is how `WorkloadIdentity` ended up counting as non-human for the graph but
not for account linking.

**Presentation** fields are optional and only pick the look: `label` (the name of a tab on
the Principals page), `word` (the kind of account in plain words in a members table),
`badge`, `icon` and `chip` (which colour family and glyph a pill or a graph node gets), and
`tab: false` to keep a value out of the per-type tabs. An entry that names none of them
gets the neutral default — its stored value as its own label, the grey pill and the generic
account icon. Nothing is broken by leaving them out.

## Reading a list from a connector

JavaScript readers — the API, the wizards, the ingest validator — import the JSON files
directly. The PowerShell connectors cannot, so they go through one loader,
[`tools/crawlers/shared/Get-CrawlerVocabulary.ps1`](https://github.com/Fortigi/IdentityAtlas/tree/main/tools/crawlers/shared):

```powershell
. (Join-Path $PSScriptRoot '..' 'shared' 'Get-CrawlerVocabulary.ps1')
$principalTypes = Get-CrawlerVocabulary -Name 'principal-types'   # the stored values, in file order
```

It returns the `value` of every entry as a list of strings, in the file's own order (which
for `assignment-types` is meaningful — it is strength-ranked), and remembers each list for
the rest of the run. It is also the **only** place the vocabularies folder is located, so
moving that folder is a change to one line.

A missing, unreadable or empty vocabulary file makes it **throw, naming the full path**, and
the job fails. There is deliberately no built-in fallback list: a connector that answered
from its own copy when the file was unreachable is exactly the drift this folder exists to
remove — a private list once relabelled every type it did not recognise as `User`.

The SQL Database connector is the worked example: it reads `principal-types` and
`assignment-types` this way, while keeping two **deliberately narrower** literals (the
relationship types it writes, the context targets a statement can fill). A subset like that
stays a literal on purpose — widening it would make the connector claim data it never owned
— and CI still checks it has not drifted outside its vocabulary.

## Context-type classifications

A context type is **open**: a connector may store any `contextType`, and nothing rejects a value no list knows. What Identity Atlas knows *about* the types it recognises lives beside the vocabularies, in [`tools/crawlers/shared/classifications/context-types.json`](https://github.com/Fortigi/IdentityAtlas/tree/main/tools/crawlers/shared/classifications): per type, the template it falls under (organisation, application, tag, …) and the label to show; per template, its label, description, order and icon. The ingest stamps a context's template from it, and the Contexts tab draws its tabs, badges and icons from it. A type with no entry is still stored and shows under **Other**. It is a separate folder because its shape differs from a value list, and it has its own schema.

## Why it is one file

Adding `MachineAccount` once took edits in 36 files, and the copies disagreed with each
other for months: a connector's private list quietly relabelled every type it did not know
as `User`, and `WorkloadIdentity` was missing from one non-human list and present in
another. With a single source, adding a value is one JSON edit plus its description in the
[core ontology](../concepts/ontology.md).

A connector's `configSchema` therefore does not restate a list: it points at one with a
`{"$vocab": "<list>"}` marker that the API expands while loading the manifest, so a wizard
dropdown, the schema it validates against and the ingest all offer exactly the same values
— the [midPoint](midpoint.md#objects-mapping-advanced-type-mappings),
[SCIM](scim.md#mapping-user-types-to-principal-types) and [SQL Server](mssql.md#query-settings)
wizards all work this way. CI fails, naming the file, when a remaining hand-kept copy
disagrees with its vocabulary.
