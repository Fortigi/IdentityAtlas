---
type: concept
prereq: start/glossary.md
outcome: You can trace an access path back to its sources and tell where a correction belongs.
hide:
  - toc
---

# Functional architecture

The diagram shows how the parts of Identity Atlas work together. Read it from the bottom up. Each source is evidence of something: the access someone should have, the access that exists, how it changed over time, or what was used. Crawlers and uploads bring those records in. The ontology gives them a shared meaning. The controls on the right determine what each reader can see and do.

Select a label to open the relevant guide. The [numbered notes](#scope-and-status) distinguish proposed features, experiments and work done in other systems. For the short version of why these sources are combined, see [From data to understanding](from-data-to-understanding.md).

<div class="ia-view" markdown="1">

<input type="checkbox" id="large-layers"><label for="large-layers">Enlarge diagram</label>

<div class="ia-scroll" role="region" aria-label="Functional architecture of Identity Atlas" tabindex="0" markdown="1">

<div class="ia-size" markdown="1">

<div class="ia-plate ia-system-map" markdown="1">

<div class="ia-caption" markdown="span">**Identity Atlas — Functional Architecture**</div>

<div class="ia-layers" markdown="1">

<div class="ia-interfaces" markdown="1">

<div class="ia-item" markdown="span">:material-monitor: <span>**[Web interface](../ui/overview.md)**<br>Analysis and delegated views</span></div>

<div class="ia-item" markdown="span">:material-graph-outline: <span>**[MCP interface](../reference/mcp-server.md)**<br>Read-only access for AI assistants²</span></div>

</div>

<div class="ia-item ia-api" markdown="span">:material-code-tags: <span>**[Shared API layer](../api/index.md)**<br>Data, analysis, reviews and permitted changes</span></div>

<div class="ia-functions" markdown="1">

<div class="ia-function ia-blue" markdown="1">

<div class="ia-item" markdown="span">:material-brain: <span>**[Understand](../ui/effective-access.md)**<br>Make sense of access in context.</span></div>

<div class="ia-analysis" markdown="1">

<div class="ia-item ia-cylinder" markdown="span">:material-graph-outline: <span>**[Identity graph](data-model.md)**<br>People, accounts, roles, permissions and resources</span></div>

<div class="ia-item" markdown="span">:material-table-large: <span>**[Matrix](../ui/reading-the-matrix.md)**<br>Who has what</span></div>

<div class="ia-item" markdown="span">:material-chart-box-outline: <span>**[Visualisations](../ui/detail-pages.md#relationships)**<br>Relationships and contexts</span></div>

<div class="ia-item" markdown="span">:material-file-chart-outline: <span>**[Reporting](../ui/custom-reports.md)**<br>Standard and custom reports</span></div>

<div class="ia-item" markdown="span">:material-account-search-outline: <span>**[Role mining²](governance-model.md#the-improvements-step-role-mining-without-guessing)**<br>Find ways to improve a role</span></div>

</div>

</div>

<div class="ia-function ia-green" markdown="1">

<div class="ia-item" markdown="span">:material-shield-check-outline: <span>**[Validate](governance-model.md#doing-a-review)**<br>Check the evidence with owners.</span></div>

<div class="ia-item" markdown="span">:material-account-group-outline: <span>**[Access reviews](../ui/access-review-adoption.md)**<br>Examine review decisions</span></div>

<div class="ia-item" markdown="span">:material-clipboard-account-outline: <span>**[Ownership surveys¹](../architecture/ownership-survey.md)**<br>Confirm who is accountable</span></div>

<div class="ia-item" markdown="span">:material-clipboard-check-outline: <span>**[Composition reviews²](governance-model.md#reviewing-what-a-business-role-contains)**<br>Review roles and permissions</span></div>

</div>

<div class="ia-function ia-amber" markdown="1">

<div class="ia-item" markdown="span">:material-lightning-bolt-outline: <span>**[Act](../architecture/change-requests.md)**<br>Record and follow up on decisions.</span></div>

<div class="ia-item" markdown="span">:material-ticket-outline: <span>**[Create tickets³](#scope-and-status)**<br>Route work to the service desk</span></div>

<div class="ia-item" markdown="span">:material-pencil-outline: <span>**[Correct data](../architecture/change-requests.md)**<br>Record a source correction</span></div>

<div class="ia-item" markdown="span">:material-account-minus-outline: <span>**[Revoke access³](#scope-and-status)**<br>Change the grant at its source</span></div>

<div class="ia-item" markdown="span">:material-bell-outline: <span>**[Notifications³](#scope-and-status)**<br>Follow up with the owner</span></div>

</div>

</div>

<div class="ia-level ia-aqua ia-seven" markdown="1">

<div class="ia-item" markdown="span">:material-cog-outline: <span>**[Correlate](ontology.md)**<br>Connect and enrich the records.</span></div>

<div class="ia-item" markdown="span">:material-graph-outline: <span>**[Ontology](ontology.md)**</span></div>

<div class="ia-item" markdown="span">:material-link-variant: <span>**[Account linking](../architecture/account-linking.md)**</span></div>

<div class="ia-item" markdown="span">:material-layers-outline: <span>**[Resource linking¹](#scope-and-status)**</span></div>

<div class="ia-item" markdown="span">:material-sitemap-outline: <span>**[Context derivation](../ui/contexts.md#derive-from-data)**</span></div>

<div class="ia-item" markdown="span">:material-shield-check-outline: <span>**[Effective access](../architecture/effective-access-engine.md)**</span></div>

<div class="ia-item" markdown="span">:material-alert-outline: <span>**[Risk scoring](../risk-scoring/overview.md)**</span></div>

<div class="ia-item" markdown="span">:material-chart-bar: <span>**[Usage attribution¹](#scope-and-status)**</span></div>

</div>

<div class="ia-level ia-violet" markdown="1">

<div class="ia-item" markdown="span">:material-tray-arrow-down: <span>**[Collect](../architecture/ingest-api.md)**<br>Bring data into the model.</span></div>

<div class="ia-item" markdown="span">:material-cog-outline: <span>**[Automated collection](../architecture/crawler-architecture.md)**<br>Crawlers and connectors</span></div>

<div class="ia-item" markdown="span">:material-upload-outline: <span>**[One-time upload](../sync/csv-import.md)**<br>CSV files</span></div>

<div class="ia-item" markdown="span">:material-clock-outline: <span>**[History](../architecture/audit-history.md)**<br>Every sync keeps what changed <em class="ia-proof">Over time</em></span></div>

</div>

<div class="ia-level ia-neutral" markdown="1">

<div class="ia-item" markdown="span">:material-database-outline: <span>**[Sources](../sync/overview.md)**<br>Internal and external systems.</span></div>

<div class="ia-item" markdown="span">:material-account-group-outline: <span>**[HR](data-model.md)**<br>People, contracts <em class="ia-proof">Business context</em></span></div>

<div class="ia-item" markdown="span">:material-card-account-details-outline: <span>**[IGA / IAM](governance-model.md)**<br>Roles, grants <em class="ia-proof">Should be</em></span></div>

<div class="ia-item" markdown="span">:material-sitemap-outline: <span>**[Directories](../sync/ldap.md)**<br>AD, Entra ID <em class="ia-proof">As is</em></span></div>

<div class="ia-item" markdown="span">:material-folder-outline: <span>**[Resources](../sync/sharepoint.md)**<br>Sites, shares <em class="ia-proof">As is</em></span></div>

<div class="ia-item" markdown="span">:material-office-building-outline: <span>**[Context](../ui/contexts.md)**<br>Projects, teams <em class="ia-proof">Business context</em></span></div>

<div class="ia-item" markdown="span">:material-file-document-outline: <span>**[Logs](../sync/entra-id.md#which-object-types-to-select)**<br>Activity <em class="ia-proof">Usage</em></span></div>

</div>

</div>

<div class="ia-authority ia-blue" markdown="1">

<div class="ia-item" markdown="span">:material-shield-outline: <span>**[Authorisation management](../reference/permissions.md)**</span></div>

<div class="ia-item" markdown="span">:material-lock-outline: <span>**[Authentication](../admin/authentication.md)**</span></div>

<div class="ia-item" markdown="span">:material-account-group-outline: <span>**[Roles & permissions](../reference/permissions.md)**</span></div>

<div class="ia-item" markdown="span">:material-handshake-outline: <span>**[Delegation](../architecture/context-owner-access.md)**</span></div>

<div class="ia-item" markdown="span">:material-target: <span>**[Scoped access](../architecture/mcp-authorization.md)**</span></div>

<div class="ia-item" markdown="span">:material-cog-outline: <span>**[Consistent enforcement](../reference/permissions.md)**</span></div>

</div>

<div class="ia-questions" markdown="1">

<div class="ia-item" markdown="span">:material-comment-question-outline: <span>**Questions we can answer**</span></div>

<div class="ia-query" markdown="span">[Who has access to this resource?](../ui/effective-access.md)</div>

<div class="ia-query" markdown="span">[Why does this person have access?](../ui/reading-the-matrix.md)</div>

<div class="ia-query" markdown="span">[What changed over time?](../ui/detail-pages.md#timeline)</div>

<div class="ia-query" markdown="span">[Which accounts look inactive?](../sync/entra-id.md#which-object-types-to-select)</div>

<div class="ia-query" markdown="span">[Which unit does this belong to?](../ui/contexts.md)</div>

</div>

<div class="ia-legend" markdown="span">¹ Proposed or in design  ·  ² Experimental  ·  ³ Handled in another system</div>

</div>

</div>

</div>

</div>

**Why can Maya read the payroll folder?** The [Active Directory crawler](../sync/ldap.md) finds her account in the Payroll readers group. The [file share crawler](../sync/fileshare.md) finds the group's read permission on the folder. The [matrix](../ui/build-a-matrix.md) shows that Maya has indirect access. A sign-in alone cannot tell you whether she opened the folder.

## Scope and status

- **¹ Proposed or in design.** Cross-system resource matching, attributing activity to a particular grant and [ownership surveys](../architecture/ownership-survey.md) are shown for context. Today you can [group resources by name](../architecture/resource-cluster-algorithm.md) and [import application sign-ins](../sync/entra-id.md#which-object-types-to-select).
- **² Experimental.** The [MCP server](../reference/mcp-server.md) and [composition reviews](../reference/experimental-features.md#composition-review), including role improvement suggestions, require their respective switches. The [access graph](../reference/experimental-features.md#access-graph) is an optional view of the relationships in the model.
- **³ External follow-up.** Identity Atlas reports on [certification decisions](governance-model.md#doing-a-review) made in the source system. It can [record a correction](../architecture/change-requests.md) for a former member of an imported list. Your team handles ticket routing, revocation and notifications outside Identity Atlas.

If Maya leaves the project, an administrator can remove her from the group in AD. After the next [sync](../sync/scheduling.md), check the matrix again. A second group may still grant access.

## Explore the implementation

- [Read the core ontology](../architecture/core-ontology.md) to see which relationships the model allows.
- [Build a crawler](../sync/building-a-crawler.md) to bring another system into the model.
- [Follow a group grant](../architecture/group-grant-expansion.md) to see how an indirect assignment reaches a member.
