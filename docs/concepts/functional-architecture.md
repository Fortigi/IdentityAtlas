---
type: concept
prereq: start/glossary.md
outcome: You can trace an access path back to its sources and tell where a correction belongs.
hide:
  - toc
---

# Functional architecture

**Why can Maya read the payroll folder?** A directory knows her groups. A file server knows which groups can read the folder. The project list tells you who can judge whether she still needs access.

The [first diagram](#from-data-to-understanding) follows the evidence. The [second](#how-identity-atlas-fits-together) shows where each part of Identity Atlas fits. Follow any blue link to open its guide.

## From data to understanding

<div class="ia-map" role="group" aria-label="From evidence to a payroll access path" markdown="1">

<div class="ia-band" markdown="span">:material-domain: **Business context** · [Teams and projects](../ui/contexts.md) · [Application owners](../architecture/context-owner-access.md) · [Risk](risk-scoring-model.md)</div>

<div class="ia-grid ia-four" markdown="1">

<div markdown="span">:material-clipboard-check-outline: **Intended**<br>[Business roles](governance-model.md)<br>What was assigned through a role?</div>
<div markdown="span">:material-database-outline: **Actual**<br>[Permissions](../sync/fileshare.md)<br>Who has access at the source?</div>
<div markdown="span">:material-history: **History**<br>[Audit history](../architecture/audit-history.md)<br>When did a grant change?</div>
<div markdown="span">:material-chart-line: **Activity**<br>[Entra sign-ins](../sync/entra-id.md#which-object-types-to-select)<br>Which account signed in?</div>

</div>

<div class="ia-down" aria-hidden="true" markdown="span">:material-arrow-down:</div>

<div class="ia-stage" markdown="1">

<div class="ia-title" markdown="span">Connect the records</div>

<div class="ia-grid ia-three" markdown="1">

<div markdown="span">[Ontology](ontology.md)<br>Give groups, accounts and grants a common meaning.</div>
<div markdown="span">[Account linking](../architecture/account-linking.md)<br>Find the person behind each account.</div>
<div markdown="span">[Effective access](../architecture/effective-access-engine.md)<br>Follow memberships and grants to the resource.</div>

</div>

</div>

<div class="ia-down" aria-hidden="true" markdown="span">:material-arrow-down:</div>

<div class="ia-title" markdown="span">One path in the identity graph</div>

<div class="ia-grid ia-path" markdown="1">

<div markdown="span">:material-account-outline: **Maya**<br>Person</div>
<div class="ia-edge" markdown="span">uses</div>
<div markdown="span">:material-card-account-details-outline: **mchen**<br>[AD account](../sync/ldap.md)</div>
<div class="ia-edge" markdown="span">belongs to</div>
<div markdown="span">:material-account-group-outline: **Payroll readers**<br>Group</div>
<div class="ia-edge" markdown="span">can read</div>
<div markdown="span">:material-folder-outline: **Payroll**<br>Folder</div>

</div>

<div class="ia-band" markdown="span">[Who else has access?](../ui/reading-the-matrix.md) · [How did Maya get access?](../ui/effective-access.md) · [What changed?](../ui/detail-pages.md#timeline)</div>

</div>

In this example, the [AD crawler](../sync/ldap.md) finds the group membership. The [file share crawler](../sync/fileshare.md) finds the read permission. The [matrix](../ui/build-a-matrix.md) shows Maya's account has **indirect** access through the group.

A sign-in tells you Maya used her account. It cannot tell you whether she opened the payroll folder. To decide whether she still needs access, compare the grant with her role and ask the project owner.

## How Identity Atlas fits together

Read from the bottom up. Crawlers and uploads supply the records. The middle layer connects them. The web app and assistants give people different ways to explore the result.

<div class="ia-map ia-system" role="group" aria-label="Functional layers and access controls" markdown="1">

<div class="ia-stack" markdown="1">

<div class="ia-grid ia-two" markdown="1">

<div markdown="span">:material-monitor: **[Web app](../ui/overview.md)**<br>Browse, analyse and review</div>
<div markdown="span">:material-robot-outline: **[MCP server](../reference/mcp-server.md)**<br>Experimental · read-only</div>

</div>

<div class="ia-band" markdown="span">:material-code-tags: **[Shared API](../api/index.md)** · Queries and permitted changes</div>

<div class="ia-grid ia-three ia-functions" markdown="1">

<div markdown="span">:material-graph-outline: **Understand**<br>[Matrix](../ui/build-a-matrix.md)<br>[Relationships](../ui/detail-pages.md#relationships)<br>[Reports](../ui/custom-reports.md)</div>
<div markdown="span">:material-check-decagram-outline: **Validate**<br>[Review results](../ui/access-review-adoption.md)<br>[Interviews](../architecture/context-interviews.md)<br>[Unit report](../ui/unit-report.md)</div>
<div markdown="span">:material-clipboard-edit-outline: **Act**<br>[Record a correction](../architecture/change-requests.md)<br>Fix the source and verify the next import.</div>

</div>

<div class="ia-up" aria-hidden="true" markdown="span">:material-arrow-up:</div>

<div class="ia-layer" markdown="span">:material-vector-polyline: **Correlate**<br>[Data model](data-model.md) · [Ontology](ontology.md) · [Account linking](../architecture/account-linking.md) · [Contexts](../ui/contexts.md) · [Risk scoring](../risk-scoring/overview.md)</div>

<div class="ia-up" aria-hidden="true" markdown="span">:material-arrow-up:</div>

<div class="ia-layer" markdown="span">:material-tray-arrow-down: **Collect**<br>[Crawlers](../architecture/crawler-architecture.md) · [CSV import](../sync/csv-import.md) · [Custom connector](../sync/custom-connector.md) · [Ingest API](../architecture/ingest-api.md)</div>

<div class="ia-up" aria-hidden="true" markdown="span">:material-arrow-up:</div>

<div class="ia-layer" markdown="span">:material-database-outline: **[Sources](../sync/overview.md)**<br>[Directories](../sync/entra-id.md) · [Identity governance](../sync/omada.md) · [SharePoint](../sync/sharepoint.md) · [File shares](../sync/fileshare.md) · [Project lists](../ui/contexts.md)</div>

</div>

<div class="ia-rail" markdown="span">:material-shield-lock-outline: **Access controls**<br>[Sign-in](../admin/authentication.md)<br>[Roles and permissions](../reference/permissions.md)<br>[Owner scope](../architecture/context-owner-access.md)<br>[MCP permissions](../architecture/mcp-authorization.md)</div>

</div>

**Where does the correction happen?** If Maya has left the project, the directory administrator can remove her from the group in AD. After the next [sync](../sync/scheduling.md), check the matrix again. A second group may still grant her access.

Identity Atlas can [record a change request](../architecture/change-requests.md) when an analyst marks a member from an imported list as former. That decision does not remove a directory membership or send a ticket. [Ownership surveys](../architecture/ownership-survey.md) are a design proposal. The diagrams show what you can use today.

## Explore the implementation

- [Read the core ontology](../architecture/core-ontology.md) to see which relationships the model allows.
- [Build a crawler](../sync/building-a-crawler.md) to bring another system into the model.
- [Follow a group grant](../architecture/group-grant-expansion.md) to see how an indirect assignment reaches a member.
