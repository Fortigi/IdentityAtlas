---
type: concept
prereq: start/glossary.md
outcome: You can say which four kinds of evidence Identity Atlas combines, and what it answers with them.
hide:
  - toc
---

# From data to understanding

Identity Atlas combines four kinds of evidence about access: what someone should have, what they have today, how that changed over time, and what a source recorded as used. Business context, such as teams, projects and ownership, explains the differences between them.

Read the diagram from left to right. Select a label to open the relevant guide.

<div class="ia-view" markdown="1">

<input type="checkbox" id="large-evidence"><label for="large-evidence">Enlarge diagram</label>

<div class="ia-scroll" role="region" aria-label="From data to understanding" tabindex="0" markdown="1">

<div class="ia-size" markdown="1">

<div class="ia-plate ia-evidence-map" markdown="1">

<div class="ia-caption" markdown="span">**Identity Atlas — From Data to Understanding**</div>

<div class="ia-context-strip" markdown="1">

<div class="ia-item" markdown="span">:material-office-building-outline: <span>**[Business<br>context](../ui/contexts.md)**</span></div>

<div class="ia-item" markdown="span">:material-account-group-outline: <span>**[HR & contracts](data-model.md)**</span></div>

<div class="ia-item" markdown="span">:material-sitemap-outline: <span>**[Organisation](../ui/contexts.md)**</span></div>

<div class="ia-item" markdown="span">:material-folder-outline: <span>**[Projects](../architecture/context-upload.md)**</span></div>

<div class="ia-item" markdown="span">:material-account-outline: <span>**[Ownership](../architecture/context-owner-access.md)**</span></div>

<div class="ia-item" markdown="span">:material-layers-outline: <span>**[Applications](../ui/contexts.md)**</span></div>

<div class="ia-item" markdown="span">:material-shield-check-outline: <span>**[Risk](../risk-scoring/overview.md)**</span></div>

<div class="ia-strap" markdown="span">Teams, projects and ownership give meaning to the records from each source.</div>

</div>

<div class="ia-flow" markdown="1">

<div class="ia-panel ia-evidence" markdown="1">

<div class="ia-cap" markdown="span">**Evidence inputs**</div>

<div class="ia-signal ia-violet" markdown="1">

<div class="ia-item" markdown="span">:material-clipboard-check-outline: <span>**[Should be](governance-model.md)**<br>Roles, policies and approvals</span></div>

<div class="ia-question" markdown="span">What access was intended, and why?</div>

</div>

<div class="ia-signal ia-blue" markdown="1">

<div class="ia-item" markdown="span">:material-database-outline: <span>**[As is](../sync/overview.md)**<br>Accounts, groups, permissions and resources</span></div>

<div class="ia-question" markdown="span">What access actually exists?</div>

</div>

<div class="ia-signal ia-aqua" markdown="1">

<div class="ia-item" markdown="span">:material-clock-outline: <span>**[Time](../architecture/audit-history.md)**<br>Snapshots, changes and audit history</span></div>

<div class="ia-question" markdown="span">What changed, and when?</div>

</div>

<div class="ia-signal ia-green" markdown="1">

<div class="ia-item" markdown="span">:material-chart-bar: <span>**[Usage](../sync/entra-id.md#which-object-types-to-select)**<br>Sign-ins and application activity</span></div>

<div class="ia-question" markdown="span">What use did the source record?</div>

</div>

</div>

<div class="ia-panel ia-enrich" markdown="1">

<div class="ia-cap" markdown="span">**Correlate & enrich**</div>

<div class="ia-item" markdown="span">:material-graph-outline: <span>**[Ontology](ontology.md)**</span></div>

<div class="ia-item" markdown="span">:material-link-variant: <span>**[Account linking](../architecture/account-linking.md)**</span></div>

<div class="ia-item" markdown="span">:material-layers-triple-outline: <span>**[Resource linking¹](functional-architecture.md#scope-and-status)**</span></div>

<div class="ia-item" markdown="span">:material-cog-outline: <span>**[Context derivation](../ui/contexts.md#derive-from-data)**</span></div>

<div class="ia-item" markdown="span">:material-shield-check-outline: <span>**[Effective access](../architecture/effective-access-engine.md)**</span></div>

<div class="ia-item" markdown="span">:material-alert-outline: <span>**[Risk scoring](../risk-scoring/overview.md)**</span></div>

<div class="ia-item" markdown="span">:material-pulse: <span>**[Usage attribution¹](functional-architecture.md#scope-and-status)**</span></div>

</div>

<div class="ia-panel ia-model" markdown="1">

<div class="ia-cap" markdown="span">**Correlated identity graph**</div>

<div class="ia-network" markdown="1">

<div class="ia-item ia-hub" markdown="span">:material-account-outline: <span>**[Identity](data-model.md)**</span></div>

<div class="ia-item ia-role" markdown="span">:material-account-tie-outline: <span>**[Role](governance-model.md)**</span></div>

<div class="ia-item ia-account" markdown="span">:material-account-circle-outline: <span>**[Account](../architecture/account-linking.md)**</span></div>

<div class="ia-item ia-perm" markdown="span">:material-key-outline: <span>**[Permission](../ui/effective-access.md)**</span></div>

<div class="ia-item ia-resource" markdown="span">:material-layers-outline: <span>**[Resource](../ui/detail-pages.md#a-resource)**</span></div>

<div class="ia-item ia-context" markdown="span">:material-database-outline: <span>**[Context](../ui/contexts.md)**</span></div>

</div>

<div class="ia-strap" markdown="span">A shared model of identities, accounts, access rights, resources and context.</div>

</div>

<div class="ia-panel ia-outputs" markdown="1">

<div class="ia-cap" markdown="span">**Understanding outputs**</div>

<div class="ia-item ia-violet" markdown="span">:material-graph-outline: <span>**[Identity graph](../ui/detail-pages.md#relationships)**<br>Explore people, accounts, roles and resources.</span></div>

<div class="ia-item ia-blue" markdown="span">:material-table-large: <span>**[Matrix](../ui/reading-the-matrix.md)**<br>See who has access and what grants it.</span></div>

<div class="ia-item ia-aqua" markdown="span">:material-message-text-outline: <span>**[Visualisations](../ui/effective-access.md)**<br>Follow the path behind a permission.</span></div>

<div class="ia-item ia-green" markdown="span">:material-chart-bar: <span>**[Reporting](../ui/custom-reports.md)**<br>Compare findings, trends and exceptions.</span></div>

<div class="ia-item ia-lime" markdown="span">:material-shield-check-outline: <span>**[Validation & action](../architecture/change-requests.md)**<br>Review the evidence and record corrections.</span></div>

</div>

</div>

<div class="ia-questions" markdown="1">

<div class="ia-item" markdown="span">:material-comment-question-outline: <span>**Questions we can answer**</span></div>

<div class="ia-query" markdown="span">[Who has access to this resource?](../ui/effective-access.md)</div>

<div class="ia-query" markdown="span">[Why does this person have access?](../ui/reading-the-matrix.md)</div>

<div class="ia-query" markdown="span">[What changed over time?](../ui/detail-pages.md#timeline)</div>

<div class="ia-query" markdown="span">[Which accounts look inactive?](../sync/entra-id.md#which-object-types-to-select)</div>

<div class="ia-query" markdown="span">[Which unit does this belong to?](../ui/contexts.md)</div>

</div>

<div class="ia-legend" markdown="span">¹ Proposed or in design</div>

</div>

</div>

</div>

</div>

To see how the parts that do this work fit together, read the [functional architecture](functional-architecture.md).
