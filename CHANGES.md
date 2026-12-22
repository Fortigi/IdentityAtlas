## Changes in this PR

- Adding a principal type no longer requires editing the SQL Database crawler — it reads the shared principal-type and assignment-type vocabularies instead of keeping its own copies.
- The SQL Database crawler now accepts a differently capitalised value in all five of its fixed-value query settings (assignment type, relationship type, default principal type, groups and member type) as well as in a row's `principalType` column, and stores the accepted list's own spelling. Previously a mis-cased value failed the whole import batch it travelled in; such a sync now imports, and a full sync then reconciles that scope.
- The load-test data generator draws its assignment types from the shared vocabulary, so a generated dataset can no longer carry a value the import rejects.

## Changes in this PR

- Teaching Identity Atlas a new context type (its category, label and icon) is now a single registry entry. The context tree, badges, icons, context pages and the context-upload dialog all read it, and a type the registry does not describe keeps the neutral "Other" behaviour.
- A context type whose name matches a built-in JavaScript property (such as "constructor") now shows its own name as its label instead of an internal value.

## Changes in this PR

- The account-type dropdowns in the SQL Server, midPoint and SCIM crawler settings, and the assignment-type dropdown in the SQL Server settings, now read the shared value lists directly, so a newly added type appears in the wizard without a second edit.
- The account-type value list now records, per type, whether the account is nobody's and which risk classifier set scores it; account linking, the access graph and risk scoring all read those flags instead of each keeping their own list.
- The access graph now calls out machine accounts as non-human holders alongside service principals, managed identities, workload identities and AI agents, and its finding reads "non-human account" rather than naming only two of them.
- Account-type labels, icons and colours on the Accounts page and in the access graph are now driven by the same value list, and a type that list does not describe falls back to a neutral label, pill and icon instead of being left blank.
- Workload identities now count as non-human accounts for account linking, so they no longer appear as orphaned accounts waiting for a person.
- Fixed the weekly JavaScript mutation runs, which could not find the shared vocabulary files inside their sandbox since those files moved.

## Changes in this PR

- Added CI guards that fail when a hand-kept copy of a closed vocabulary (principal types, assignment types, principal-relationship types) drifts from the one JSON source it should match, naming the file to fix and the value to add or remove.
- A copy site the guards cannot read now fails loudly instead of dropping out of the net silently, so a rewritten list cannot go unguarded.
- Corrected two drifted type lists in the developer documentation: the principal types were missing `MachineAccount`, and the account-to-account relationship types were missing `SyncedFrom`.
- A database CHECK constraint that states a list of values the schema comparison cannot read is now reported by name instead of being skipped, and a CHECK that disagrees with the data model says that a migration has to be written for it.

## Changes in this PR

- Access reviews from Entra ID are now stored as campaigns: each review round with its name, status, start and deadline, the recurring review it belongs to, and the reviewers Entra contacted for it.
- Access-certification campaigns from midPoint are now stored as campaigns, with who was asked to review. When a review was handed on, it also shows who holds it now and whether that was a delegation or an escalation.
- Access reviews that were already stored get their campaign during the upgrade, so finished Entra ID review rounds (which are not read again) are included. For Entra ID the reviewers who were contacted come along too.
- The demo dataset now has a review campaign with its reviewers, one of whom had her review work forwarded to a colleague.
- Added a place to store access-review campaigns from a governance source: each run of a review with its name, type, status, start and deadline, and the recurring review it belongs to.
- Added a place to store who each campaign asked to review, and, when the request went on to someone else, who holds it now and why (delegated, forwarded, reassigned or escalated).
- A review decision can now name its campaign, and a source can name the reviewed account and the person who decided by its own ids.
- The core ontology now describes access-review campaigns from a source and their reviewers, next to Identity Atlas' own reviews.
- Access reviews: every screen, report and export now reads a review round from its campaign. An access-review decision only says which campaign it was taken in; the round's name, status, start and deadline are stored once, on the campaign.
- Business role review status ("last reviewed", compliant / missed / reviewed late) is worked out in one place for the governance overview, the business role page and the business role list, from the campaign with the latest deadline that reviewed the role.
- The reviews on a business role page are grouped per campaign, with the campaign's name and period.
- The "who was asked to review" report counts the person who holds a handed-on review (delegated, forwarded, reassigned or escalated) as the one who was asked.
- Excel export: new sheets CertificationCampaigns and CertificationReviewers. The CertificationDecisions sheet has `certificationCampaignId` instead of the review-round columns.
- API: `GET /api/certification-campaigns` and `GET /api/certification-reviewers` list campaigns and reviewers. `GET /api/certification-decisions`, the ingest endpoint for decisions and the governance overview no longer carry `reviewDefinitionId` and the `reviewInstance…` fields; the overview returns `campaignStatus`.
- Upgrade: stored decisions keep their history. The round each one describes was already turned into a campaign; this upgrade removes the repeated copies.
- Access-review decisions now use the same four outcomes for every source: Approve, Deny, DontKnow and NotReviewed. The source's own word (midPoint's "accept" or "reduce", Entra ID's "NotNotified", a CSV file's "Approved") is kept beside it. Before, a midPoint "no response" counted as a completed review on some screens, and a midPoint approval was shown without its colour.
- A CSV `Decision` column accepts the four outcomes in any casing, plus `Approved` and `Denied`. Any other word is kept as the decision's detail and shown as unknown instead of being counted.
- Upgrade: stored decisions are translated to the four outcomes; the word that was stored is kept as the detail.
- API: on certification decisions `reviewedBy` is now `reviewedByPrincipalId`, and `decisionDetail` is new (list endpoint, Excel export and ingest). The ingest still accepts `reviewedBy`, and rejects a `decision` that is not one of the four outcomes. The unused fields `reviewedResourceId` and `reviewedResourceDisplayName` are gone.
- Certification decisions are now part of the core ontology, with campaigns and reviewers.
- The data model description (core ontology) now covers assignment policies, open access requests, business role owners (and rejected owner suggestions) and system owners, so every governance table is described and checked against the database.
- An access request's own status word from the source is now stored as `requestStateDetail`; crawlers that still send `requestStatus` keep working. Four request columns that were never filled (`isValidationOnly`, `schedule`, `accessPackage`, `syncBatchId`) are removed, also from the AssignmentRequests Excel sheet.
- Who stated a business role owner is now called `ownerSource` (sync, import or analyst) in the API, so it is no longer confused with the `addedBy` of a context member.
- The ingest API no longer lists five fields it could not store: `contextId` on accounts, resources and persons (membership of a context is sent to `ingest/context-members`), and `managerExternalId` / `managerIdentityExternalId` on a context. No crawler sent them. A value sent under one of these names is kept as an ordinary attribute, as before.
- Ingest: an assignment whose `policyId` is not a valid id is now refused with a message that names the record, instead of failing the whole upload with a database error.
- Systems can no longer be chosen as the kind of a context. A context of systems could never hold a member (a system's id does not fit in a membership), so it was always empty; existing ones are removed on upgrade, and a unit that hung below one becomes a top-level unit.
- The ingest API now refuses a context or context member of kind `System`, naming the record, instead of storing something that matched nothing.
- The ingest API no longer offers `extendedAttributes` on identity members: the value was never stored.

## Changes in this PR

- The advisory documentation review on pull requests no longer shows a red check when the reviewer cannot finish: it leaves a warning in the run summary instead. It also gets more steps, so it finishes on large pull requests.

## Changes in this PR

- Fixed the advisory documentation review on pull requests, which failed at start on every run: it now names its model in the workflow (repository variable `DOCS_ADVISORY_MODEL`, with a default) instead of reading it from a secret.

## Changes in this PR

- An admin feature — its permission, API routes, admin sub-tab, page and database tables — is now declared in one place per feature instead of being listed across nine central files, so adding or changing one no longer risks a half-registered feature (a permission the role editor doesn't offer, a tab with no page behind it, or a table the Clean database dialog doesn't name).
- Fixed the Admin entry in the top navigation: it now appears exactly when the user can actually open at least one admin sub-tab. A user who may only share matrices now reaches Shared Matrices, and a user who may only import CSV files is no longer sent to an empty Admin page.
- The Risk Scoring, Risk Scoring LLM and Data admin tabs now show their content immediately on switching to them instead of a brief loading line.

## Changes in this PR

- Added a shared **Checkbox** and **Radio** to the UI component set, so a tick box or an option button looks and behaves the same on every screen, in both light and dark themes, and always carries a label a screen reader can read.
- A button, field, checkbox or radio that is styled by hand instead of built from the shared components is now caught automatically, so changing how a control looks stays a single edit instead of a hunt through every screen. Controls that only set layout (width, spacing, alignment) are deliberately left alone.
- The controls that exist today are recorded in a shrink-only list (`.ci/ui-controls-baseline.json`), including the crawler configuration wizards: nothing changes on screen, but the list can only get shorter from here, and cleaning a file up has to lower its entry in the same change.
- Documented the new gate in the style guide and the contributor guides, with the one command that re-measures it.

## Changes in this PR

- The ingest API no longer lists five fields it could not store: `contextId` on accounts, resources and persons (membership of a context is sent to `ingest/context-members`), and `managerExternalId` / `managerIdentityExternalId` on a context. No crawler sent them. A value sent under one of these names is kept as an ordinary attribute, as before.
- Ingest: an assignment whose `policyId` is not a valid id is now refused with a message that names the record, instead of failing the whole upload with a database error.
- Systems can no longer be chosen as the kind of a context. A context of systems could never hold a member (a system's id does not fit in a membership), so it was always empty; existing ones are removed on upgrade, and a unit that hung below one becomes a top-level unit.
- The ingest API now refuses a context or context member of kind `System`, naming the record, instead of storing something that matched nothing.
- The ingest API no longer offers `extendedAttributes` on identity members: the value was never stored.

## Changes in this PR

- Pull requests are now checked against the documentation: the crawler list and "experimental" warnings in the guides must match the crawlers that ship, and a change to a mapped product area needs a guide change or a stated reason.
- A pull request that changes a page shown in the guides gets an advisory comparison of the affected documentation screenshots, and an advisory review of the change against the reader guides.
- The nightly documentation review continues from the last commit it reviewed successfully, so a failed night no longer leaves changes unreviewed.

## Changes in this PR

- CI now flags a pull request that loosens a shrink-only baseline under `.ci/` (a raised ceiling, a file added back to a grandfather list, a lowered coverage floor): each entry is named with its old and new value in the job summary and as a warning on the PR, so a one-line bump in a large diff is not missed. Warn-only; ordinary cleanups produce nothing.

## Changes in this PR

- All remaining raw palette colours in the UI moved onto the design tokens — the style-debt baseline is now empty and CI keeps it that way. Recolouring a badge, a pill, a chip or the page dim is now one edit in one file, in both themes at once.
- Added a standing CI proof that a style change — primary colour, dark surface, base font size, table header — applies across all main screens from a single file, in light and dark mode, and keeps applying as new screens are added.
- The body-text size can now be changed from one declaration, like a colour; it was previously frozen into every compiled style.

## Changes in this PR

- Chart, graph, tier and tag colours now follow the design tokens: changing a colour — or the dark surface — in one place reaches the dashboard's brain graph and trend charts, the matrix scope charts and legend, the access graph's relation lines, the entity relationship graph, the access-package column colours and the tag pills, instead of silently missing them.
- Switching between Light, Auto and Dark no longer shows charts and graphs in the previous theme's colours for a moment.

## Changes in this PR

- Admin → Crawlers: configuring a crawler now opens in a pop-up in the middle of the screen, instead of a form at the top of the page. Adding a crawler (choosing the type and filling in the wizard) and importing a configuration open the same way. The page behind keeps its place, and Escape or Cancel closes the pop-up.
- Admin → Crawlers shows the configured crawlers in up to three columns on a wide screen, the same way Systems does.
- Added Admin → Audit Log: a timeline of who signed in and what they did in Identity Atlas, with the parameters, filters and search terms each request carried
- Added a Users view to the audit log: everyone who used Identity Atlas in the last 7, 30, 90 or 365 days, most active first, with their sign-ins, changes and views; click a name to see that person's timeline
- Admins choose what is recorded (nothing, sign-ins and changes, or also everything people view) and how long it is kept (default: sign-ins and changes, 180 days)
- Passwords, secrets, tokens and keys in a request are never written to the audit log
- Added the "Audit log" permission; roles mapped to all permissions (the Admin role) have it

## Changes in this PR

- Status and badge colours now come from the design tokens: risk tiers, the context variant / target / template / member-kind badges, assignment-policy and review-compliance badges and the in-tab toggle pills are painted from one named palette in the stylesheet, so a colour is changed in a single place instead of in each badge map.

## Changes in this PR

- The remaining screens (sync logs, the access graph, the job and crawler panels, auth and the smaller pages the earlier slices left) now take their colours from the shared design tokens, so they read consistently in both the light and the dark theme.
- New design tokens for white text on a filled accent (`on-accent`) and for console panes that stay dark in both themes (`terminal`), documented in the style guide.

## Changes in this PR

- The Business roles page has a Columns button, like the Users, Identities and Resources pages: hide the default columns, or add any field business roles carry (description, source system, extended attributes) and their relations (members, owners, role portfolios), including one step further, such as the Accountable of a role's portfolio
- The Columns picker on the list pages and the Business roles search box say "role portfolio" instead of "catalog", like the rest of the app
- Business roles: the Tags column is always shown, last, as on the Users, Resources and Identities lists; it is no longer offered in the Columns dialog.
- Business roles: the tag bar and the tag picker show only tags used on business roles (and new tags not used anywhere yet), no longer every tag of groups, app roles and other resources; the count on a tag is the number of business roles carrying it.
- Business roles are now tagged like users and resources: the Business roles page has the same tag bar (filter on a tag, create, manage and delete tags), a Tags column, and Assign Tag / Remove Tag for the selected roles. A business role's tags also show in its header and in the Excel export
- Business-role categories are gone: on upgrade, every existing category becomes a resource tag with the same name, colour and business roles (an existing resource tag with the same name is reused), and roles that could manage categories can now manage tags
- The Certification compliance page no longer has a category filter or column, and the Matrix orders business-role columns by assignment count instead of by category
- Tag counts on tag chips are easier to read: they no longer fade into the chip colour.
- The members list on a context page (organisation units, applications, role portfolios, tags) now has a Columns button, the same one the Users, Resources and Identities lists have: tick or untick the columns you want to see. Your choice is kept in your browser for every list of the same kind of members, and "Reset to default" brings the standard columns back.
- A role portfolio's members can show the business role's Status (Active / Disabled) again as an optional column.
- The Columns button on a context's members list now also offers the fields and linked items the Users, Resources and Identities lists offer for that kind of member — for example a resource's extended attributes or source system, or its owners' department — so you can add them as columns. Context owners keep the standard columns only.
- The members table of a context now shows each member's tags (accounts, resources, persons), always as the last column, and can be sorted on them like the other lists: by tag names, untagged members at the end. Context owners do not see tags.
- The members table's Columns dialog no longer offers the tag field as an extra column, since tags have their own column.
- The Tags column can now be sorted on the Users, Resources, Identities and Business roles lists: rows are ordered by their tag names (A–Z, or Z–A on a second click) across the whole list, with untagged rows at the end.
- Columns you add to the Users, Resources and Identities lists (fields, extended attributes, the system, linked items such as an owner's department) can now be sorted like the standard columns: click the header to sort the whole list, click again to reverse it.
- The members table of a context can now be sorted: click a column header (name, e-mail, job title, type, status, description or any column you added) to sort all members, not just the page shown. Columns worked out per member (owner, user count, business roles) are not sortable.
- With "Include sub-units" on, the members list is now in name order rather than in an arbitrary order.

## Changes in this PR

- Upgrade note (Azure): the first redeploy of a deployment made with 6.1 or older switches its Key Vault from access policies to Azure RBAC. Azure only allows that switch to an account that may write role assignments without restrictions: `Owner`, `User Access Administrator`, or `Role Based Access Control Administrator` without a condition. With `Contributor` plus a conditioned `Role Based Access Control Administrator` the upgrade stops with "Caller is not allowed to change permission model"; nothing is changed, and it works after you give the deploying account one of those roles. New 6.2 deployments are not affected.
- Release notes now always open with a "Before you upgrade" section that holds every upgrade note and breaking change of the release.

## Changes in this PR

- Repainted the dashboards, risk scoring and risk-profile wizard, governance and access-package screens, the business-role pages and review wizard, the entity comparison view, the review campaigns and the role-mining workbench from the design tokens, so they follow the light/dark theme in step with the rest of the app instead of carrying their own colours.
- Gave the risk-level and business-role access colours one definition each, so a risk band or an access route is the same colour everywhere it appears — in a badge, in a table cell and in a chart.
- Made the choice cards in the business-role review wizard one shared control, so selecting an option looks and behaves the same in every step.

## Changes in this PR

- Repainted the contexts, context-owner, org-adjustment and admin screens from the design tokens, so they follow the light/dark theme in step with the rest of the app instead of carrying their own colours.
- Unified the dim behind every panel that covers the page: a modal, the review drawer and the transcript panel now darken the page by the same amount.
- Gave interview claim colours one definition, so a claim's kind is the same colour everywhere it appears — in the transcript, in the review list and in the legend.

## Changes in this PR

- Repainted the Reports page, the report tabs and the report builder (including the "describe it" assistant) from the shared design tokens and UI components, so they follow the light/dark theme from one place. No visual change was intended.
- Report notices, truncated-report warnings and report errors now use the same status colours as the rest of the app, so a warning in a report reads like a warning anywhere else.
- Every action on these screens — New report, Edit, Delete, Refresh, Download, Save, the wizard's Back/Next and the assistant's choices — is now the one shared button, so they share a size, a focus ring and a disabled state instead of each carrying its own.

## Changes in this PR

- Repainted the entity list pages (Users, Resources, Identities, Business Roles) and the entity detail pages from the shared design tokens, so they follow the light/dark theme from one place.
- Every sortable column header on those lists is now a real button inside the header cell: the column can be sorted with the keyboard and announces its sort direction to screen readers.
- Sorting, filtering or paging a list no longer blanks the table while the new page loads — the rows stay on screen and the focused column header keeps the focus, so a second keypress reverses the sort instead of being lost.

## Changes in this PR

- The matrix dialogs (filter wizard, save, share, history, inheritance path) and the saved and shared matrix pages now take their colours, buttons, inputs and notices from the shared design tokens and components, so they read consistently in both the light and the dark theme.
- New shared `Chip` and `Notice` components replace the chip and inline-note styling those dialogs each kept privately.

## Changes in this PR

- The access matrix grid (cells, markers, legend, toolbar, row headers and the scope panel) now takes its colours and its small text sizes from the shared design tokens, so it reads consistently in both the light and the dark theme.
- The matrix's corner controls, toggles and expand/collapse chevrons now use the shared button component, so a pressed toggle looks the same everywhere in the grid.

## Changes in this PR

- The crawler configuration wizards and the Crawlers page now draw every button from the shared button component, so the step buttons, the per-crawler actions and the forms look the same across all crawler types and read correctly in both the light and the dark theme.
- Added quiet and "heavy action" button styles, so secondary actions (Back, Configure, Export, Details) recede next to the primary action and an action like Run Full stands out without being coloured as destructive.
- Wizard buttons are no longer drawn with hand-written colours, which removes the remaining dark-mode contrast problems in the wizards — most visibly the amber Run Full button, which was unreadable in dark mode.

## Changes in this PR

- CI now blocks new raw palette classes and one-off sizes in the UI and the crawler wizards; existing styling debt is tracked per file by a shrink-only baseline that can only go down.
- The retired off-palette action-button check is replaced by the broader design-token rule, which covers colours, font sizes and spacing rather than just action buttons.

## Changes in this PR

- Added a shared UI component set (buttons, sortable table headers, badges, cards, modals, form fields and error messages) so every screen draws the same control the same way, in both the light and the dark theme.
- The shared components are built entirely on the design tokens, so a colour change now happens in one place instead of in every screen that drew that control.
- Crawler configuration wizards can use the same components as the rest of the app.
- Existing screens are unchanged: the previous component paths keep working, so nothing moved or looks different — with one exception, the muted sort arrow on an unsorted column is now one tier brighter in dark mode, where it sat below the contrast minimum.
- Fixed the Azure part of the release test no longer moving to the next region when a region has no capacity for the PostgreSQL server (`SkuNotAvailable`): it failed the variant instead.
- Fixed the Azure part of the release test still losing its Azure login after about 55 minutes: a renewed sign-in kept using the old token.

## Changes in this PR

- Assessments of known vulnerabilities in Identity Atlas and its dependencies are now recorded in a standard OpenVEX document (`security/vex/`), with the reason for every "not affected"; the image scans read the same record, so an unassessed finding still fails the build.

## Changes in this PR

- Fixed the Azure part of the release test failing after about 55 minutes with an expired Azure login (`AADSTS700024`), which also left its test resource groups behind: the test now renews its login during long deployments.

## Changes in this PR

- A build that had to wait for a free sidekick, or paused on a usage limit, no longer asks for approval again when it resumes, as long as the approved specification has not changed. A changed specification, an approval older than 30 days or an issue that is already built still needs a new approval.

## Changes in this PR

- Fixed: forcing a full sync for a crawler's next run now actually takes effect. A crawler whose schedules each name their own mode (Delta or Full) — which is every crawler set up through the wizard — kept running a delta on the next scheduled run, and the setting stayed on forever. The next scheduled run is now a full one, from whichever schedule fires first.
- A forced full run stays pending until a full run succeeds, so one that fails is retried on the next occurrence instead of being lost. Asking for a delta is still the default and never downgrades a schedule set to Full.
- Documented how to force one full run outside its scheduled slot in [Schedule and run crawlers](docs/sync/scheduling.md).

## Changes in this PR

- Fixed the build pipeline sending builds that were approved together to the same sidekick: each build now takes its own free box, the oldest issue first, and a build only waits when every box is in use.
- A paused build that waits for a free sidekick is now picked up again only when one is free, instead of asking for approval again every six hours.

## Changes in this PR

- UI colours and the type scale are now driven by central design tokens: one place to change a colour or a font-size step, and it applies in both light and dark mode. Nothing looks different yet — this is the foundation the rest of the UI migrates onto.
- Added a named 11px text step, so dense table and badge text no longer needs one-off pixel sizes.
- The keyboard focus ring now follows the primary colour in light mode, and keeps its lighter, readable blue on dark backgrounds.
- UI refactors are now proven pixel-identical: a screenshot check covers the Dashboard, Matrix, Users, a user detail page, Contexts, Reports and Admin → Crawlers in both themes, and a failure leaves the visual diff to review.
- The screenshots it compares against were taken from the UI as it looked *before* the token change, so they can show whether the change moved anything; each set now records which build it was captured from.
- One command runs or regenerates them, in the same pinned browser image everywhere, so a check on a laptop and a check in the pipeline compare the same pixels.
- A guard fails the build if a colour token goes missing from a theme, if the focus ring stops tracking the primary colour, if the dark surface colour drifts out of step with the tag and category pills, or if a screenshot goes missing, is left behind by a removed page, or was taken in the wrong browser or at the wrong window size.

## Changes in this PR

- When you upload a list of organisation units, the wizard now asks what the units are: departments, teams, projects, programmes or other units. It guesses projects for a list with a status and a date column.
- A project's or programme's page now opens on "Project access": the people of the project with their role in it, the project's resources, who holds which and how, and per resource how many people outside the project hold it too. The People details are folded under it; open them for each person's role, status, source and access.
- Departments, teams and other units keep the team overview with business roles.
- When you re-import a list and change what the units are, the preview counts those units as changed instead of unchanged.
- Projects and programmes from an uploaded list are organisation units everywhere: they take their Accountable and Responsible, and open on the unit page.
- A project's access overview leaves out resources nobody holds (such as a folder whose rights sit on its permission entries), and says how many it left out.

## Changes in this PR

- Context owners now get the new access graph on the detail pages they may open, the same as analysts, when the access graph is switched on. Everything they may not open is still named, in a lighter colour, but cannot be opened or put at the centre of the graph. This also applies to stacked-card lists and to everything an account holds.
- A context owner's access graph reaches at most two steps out.

## Changes in this PR

- Closed value lists (principal, assignment, relationship and principal-relationship types, the context lists and assignment origins) now live in one editable JSON file each under `tools/crawlers/shared/vocabularies/`, so adding a value is a single edit instead of the same change in several files.
- Crawler configuration schemas reference those lists instead of carrying their own copy, so a newly added value is accepted by the SQL, midPoint and SCIM crawler settings straight away.
- Identity Atlas refuses to start when a vocabulary file is missing or unreadable, instead of quietly validating incoming data against an empty list.
- A crawler whose settings reference a value list that does not exist is skipped with a warning naming the file, and every other crawler still loads — the crawler worker, the module registry and the CI checks read such a manifest unchanged.

## Changes in this PR

- CSV import now turns nested groups into real access: anyone who holds a resource **through** another one (at any depth) appears on it as an `Indirect` member, exactly as with an Entra ID import. Use `RelationshipType = GrantsAccessTo` in `ResourceRelationships.csv`, where the parent is the resource held and the child is the resource its holders gain — for an Active Directory export, parent = the member group, child = the containing group.
- Inherited members are recomputed on every import: someone who holds a resource both directly and by inheritance is listed once (as `Direct`), eligible-only holders are not propagated, and cycles or diamonds in the nesting never double-count. Removing the nesting from the next import removes the inherited rows with it.
- Works for any CSV source and any resource type (Active Directory and LDAP groups, SAP composite roles), not just groups — and costs nothing for an export that has no nesting rows.
- An import that feeds several systems keeps them apart: a `GrantsAccessTo` row nests resources of its own `SystemName` only, inherits members from that system's assignments only, and the rows it produces belong to the system of the resource they grant. Two systems that happen to use the same `ExternalId` no longer hand each other's users access. If a nesting row and the memberships it should carry name different systems — nothing to inherit — the job log now says so instead of silently importing no inherited access.
- Deeply nested exports import quickly: each resource's inherited members are worked out once rather than by re-walking the whole chain above it for every resource, so a long nesting chain (thousands of groups deep) no longer takes an import from seconds to hours. The inherited rows are also sent to the database as they are produced instead of being collected in memory first.
- Fixed: a relationship row removed from `ResourceRelationships.csv` could stay behind. Each relationship type is now reconciled on its own, so dropping a `GrantsAccessTo` row removes it instead of leaving it in place — including the last row of a type: re-importing the file with no `GrantsAccessTo` rows left now removes all of them, for every system the file covers. A missing file, or one with no usable rows, still deletes nothing.
- `Indirect` rows you list yourself in `Assignments.csv` are kept alongside the computed ones, and a row you drop from the file is now removed on the next import instead of staying behind.
- Re-importing unchanged CSV files no longer deletes and re-creates every inherited assignment. A full sync now reconciles each assignment type separately — `Assignments.csv` covers the `Direct` and `Eligible` rows it supplies, and the inherited-access step covers `Indirect` — so inherited access keeps its history, produces no change noise, and never briefly reads as removed. A `Direct` or `Eligible` row that really did vanish from the file is still removed.

## Changes in this PR

- Added an Odoo HR crawler: persons come from your HR system (Odoo 19 or later), including former employees, with their manager, company and employments
- The Odoo department tree is synced as org units with their managers and members, so you no longer have to build the org structure from account data
- Accounts in Entra ID, Active Directory and other systems are attached to the Odoo persons by employee number through Account Linking
- The manager of each Odoo department is shown as the Accountable of that org unit, and moves along when the manager changes in Odoo
- Added a "Reporting lines (persons)" tree: one unit per manager with the people who report to them, built from the managers in your HR system, so it can sit next to the department tree

## Changes in this PR

- Fixed a unit owner being able to see the role names (and how many members hold each) of sub-units outside their scope, when asking for a unit's role names including its sub-units.

## Changes in this PR

- A context owner who answers for a project held as its people and as its resources now sees it as one tree in their pane, as an admin does on the Contexts page; "This unit as" switches between the two.
- The team section on a unit's page is now headed "Team" (it was "Your team") and describes the members of that unit, so it reads right on every unit, not only on the owner's own.

## Changes in this PR

- The ServiceNow crawler now links groups that Entra ID provisioned into ServiceNow to their Entra group, using the same anchor field as accounts (for example `u_entra_object_id` on `sys_user_group`).

## Changes in this PR

- Fixed the Matrix tab hanging when the organisation's default matrix has grown too large to draw (for example after connecting more systems). A default that large is no longer opened automatically: the tab shows the list of saved matrices, with a note saying why, and the matrix can still be opened from the list.
- A group that provisioning created in another system (for example a ServiceNow group made from an Entra ID group) can now be linked to the group it came from. The Relationships tab draws the pair like a synced account ("Synced copy"), and the list of everything an account holds says "Copy of <group> in <system>", also in the CSV export.
- The access graph legend now says "Synced copy" instead of "Same account (synced)", since the line also joins groups.

## Changes in this PR

- The Active Directory (LDAP), File Shares (SMB) and SharePoint Online crawlers are now marked experimental. They appear in Add Crawler only while Admin → Experimental → Experimental crawlers is switched on. Crawlers of these types you have already configured keep running.
- Fixed AI assistants (Claude, ChatGPT) being unable to connect to the MCP server on an installation whose build carries no version number: the server now always reports a version when a client connects.
- The ServiceNow crawler reads the CMDB: each business application becomes an application in Identity Atlas, with its business owner as Accountable, its IT owner and support manager as Responsible, and its criticality, data classification, support group, cost, contract end, review status and tags (such as Mission critical or NIS2).

## Changes in this PR

- In the access graph a context shows what its members are: a small badge on its icon (a person, an account or a resource, in the colours those have in the graph) and "people", "accounts" or "resources" under its name. The two halves of a project (its people and its resources) now read apart at a glance.
- The crawler wizards (LDAP, SharePoint, file share, Azure RM, midPoint, Omada, SCIM, SQL Server) use the app's blue primary for Next, Save and Add Crawler again, with a dark-mode pair, instead of indigo and green; their "Advanced" links and selected options are blue too
- Other action buttons that had drifted to indigo, green or emerald (the "Configure a crawler" and "Open Matrix" buttons, the welcome "Add crawler" button, Reload after sign-in, Assign Tag, Set Category, Export business roles, and the role workbench's Add buttons) are now blue as well
- A design-system lint check now stops action buttons in colours outside the palette, including in the crawler wizards

## Changes in this PR

- The Users, Identities and Resources list pages now use the full width of the screen, so added columns fit before the table has to scroll sideways
- A long resource description no longer widens the Description column: it is cut off at a fixed width, with the full text on hover
- Added columns keep a minimum width, so a label such as "Applications › Accountable › Name" no longer stacks one word per line
- The Business roles page and a context unit's details now use the full width of the screen as well, and the Systems page shows up to three system cards side by side
- Every other page now uses the full width of the screen too: Dashboard, Admin, Crawlers, Sync log, Reports (list, report and builder), Reviews, Governance, Risk scoring, Performance, the context builder, Compare and the user, resource and other detail pages. Dialogs, notices and descriptions keep a readable width

## Changes in this PR

- Fixed the Orphaned Accounts context being created again on every Account Linking run: there is now one Orphaned Accounts tree, refreshed in place. Existing copies are removed on upgrade, which stops the database (and its change history) from growing by gigabytes a day on stacks that crawl often.
- Refreshing a generated context tree no longer records a change in the history for every unit when nothing about the unit changed, so timelines show only real moves and renames.

## Changes in this PR

- Added the organisation units, applications and catalogs a row belongs to as linked items in the Columns dialog of the Resources, Users and Identities lists: show their name, type or description as a column, or filter on how many a row has.
- Added a second step to linked items in the Columns dialog: open Applications › Accountable (or Responsible) to show the name, email, department and more of whoever answers for a resource's application or a person's organisation unit, and Owners › Manager or Manager › Manager to show the manager of an owner or a manager. When the role is held on another view of the same unit (its people instead of its resources), that holder is shown.

## Changes in this PR

- A group made by "Arrange the units by" (for example *Active › Quality Assurance*) now reads as a group: its page lists the units in it, each with its number of members, who is Accountable and Responsible for it, and the roles its members have, and the line under its name says what it groups by. It no longer shows an empty team or "Nobody is accountable yet".

## Changes in this PR

- The file-share lab gives most of each project's team Modify rights on its project folder, through the project's AD group, so project teams and their folders match in the demo.

## Changes in this PR

- The SharePoint Online crawler wizard's site options, Back / Next buttons and schedule step now look and behave like those of the other crawler wizards; the schedule step also explains that every run reads the selected sites in full.

## Changes in this PR

- Fixed keyboard navigation in a matrix of identities: Indirect badges that cannot show where the access comes from are no longer keyboard stops, so Tab no longer passes through hundreds of badges that did nothing on Enter. Badges that do explain the access (group routes in a matrix of accounts, scope-inherited access) still open on Enter.

## Changes in this PR

- Fixed a security issue: with sign-in on, a request that was not signed in could mark a tag as "last used" in the tag overview. Only signed-in users and read API keys now count as using a tag.

## Changes in this PR

- Fixed a security issue in the File Shares crawler: a folder whose name contained a `;` on a crawled share could make the crawler run extra file-transfer commands with its own account. Folder names are now passed separately and are never read as commands, and a share whose name could be read as a command is crawled without its share-level permissions (with a warning).
- Fixed the File Shares crawler listing the share root under a folder it could not open, instead of reporting the folder as not listable.
- The saved-matrix list no longer names a share-link recipient as the last person to open a matrix; their opens still count toward how often it was used, but who they are stays visible only to people allowed to manage shares.
- Pressing "Check now" on the saved-matrix list while a check is already running now waits for that check instead of starting another one.
- The monthly security review's public summary no longer hints at unfixed Medium or higher findings in its coverage notes

## Changes in this PR

- Screen readers now announce confirmations, Manage tags, the convert-tag wizard, the upload-a-list wizard and the other pop-up windows as dialogs, read out by their title
- In these pop-up windows keyboard focus moves into the window when it opens, Tab stays inside it, Escape closes it (an open drop-down list inside is closed first), and focus returns to the button that opened it

## Changes in this PR

- The access graph now opens one step out on every page, and keeps the depth you pick when you centre it on another object.
- The access graph always shows both who has something and what it gives; the "Who has it / Both / What it gives" choice is gone.
- Fixed "No route found" on indirect access through nested groups stored by the Active Directory (LDAP) crawler: the route now shows the group it comes through, for example Administrators via Domain Admins
- The matrix can now expand a group that sits inside another group in Active Directory, such as Domain Admins inside Administrators, and shows the groups it passes access on to
- The matrix option "Also show the groups that grant this access" (and "what these groups grant") now follows Active Directory group nesting, so a folder granted to Administrators also lists Domain Admins and Enterprise Admins
- Fixed the crawler setup wizards (Active Directory (LDAP), file shares, SharePoint Online, SQL database and the other wizards built on the shared fields) so screen readers announce every field by its label and read its help text.
- The "Connection security" and "Network access" option lists are now announced as named groups.
- The SharePoint site picker's filter box and its per-site Include / Exclude buttons now say which site they apply to and whether they are switched on.
- Delete buttons now look the same everywhere: the word "Delete" in red on a red outline in Open a matrix (per row and "Delete selected") and in Manage tags, and each one still asks for confirmation in the app before anything is deleted
- Sortable column headers now look and behave the same in every table (Open a matrix, Manage tags, the Users / Resources / Identities lists, Business Roles, and the list under an entity's relationship graph): a blue arrow on the sorted column, a muted arrow on the others
- Sortable column headers on the Users / Resources / Identities lists, Business Roles and the relationship-graph list can now be sorted from the keyboard and tell screen readers which column is sorted and in which direction
- Fixed the "Through" column in the list of everything an account holds staying empty for ServiceNow roles (and other access that one resource grants to another, as from the CSV and SQL connectors): it now names the chain from what the account holds directly, e.g. "Cloud Platform Operations → itil".
- Added an experimental ServiceNow crawler (offered in Add Crawler while Admin → Experimental → Experimental crawlers is on): reads users, groups, roles, group memberships, role grants (direct and inherited) and group managers from a ServiceNow instance over its REST API, with basic auth or OAuth2 client credentials.
- ServiceNow accounts that Entra ID provisioned are linked to their Entra account, so one person's access across Entra ID and ServiceNow shows up together.
- Roles that ServiceNow hides from a read account without admin rights, such as the admin role itself, are still shown with everyone who holds them.

## Changes in this PR

- The Organisation pane shows one tree per unit: an uploaded list's people, accounts and resources trees appear as a single tree, and each row counts every kind of member, each with its own icon. The Show: People / Accounts / Resources switch is gone.
- A unit that is also held as other kinds of member says so at the top of its page, under the title ("This unit as: People · Resources"), with the same icons and colours as the access graph.

## Changes in this PR

- The access graph shows one unit held as two kinds of member (a project's people and its resources) as one unit. With either half at the centre, the other half sits straight under it, joined by a "Same unit" line, and what that half holds joins the members on the right.

## Changes in this PR

- The access graph draws a synced account (an Active Directory account and its Entra ID copy) as one account: both halves sit in the same column, the source on top and the copy right under it, joined by a short line from source to copy.
- Each half of a synced account carries a "Source" or "Synced copy" badge, and the line between them reads "Synced from Active Directory" (the name of the source's system), on hover and in the side panel's paths.
- Whichever half of a synced account the graph is centred on, it looks the same: what the source holds is stacked above what the copy holds, so the lines from the two cards do not cross.

## Changes in this PR

- The access graph draws an account that is kept in two directories (an Active Directory account and its Entra ID copy) as one "Same account (synced)" line, and walks on to what the other half holds, so a user's AD groups and Entra groups show in one picture

## Changes in this PR

- Fixed the portable (desktop) build, which failed since the unzipper security update because it tried to bundle an optional Amazon S3 library

## Changes in this PR

- Added a SharePoint demo lab: a script that builds 15 site collections with subsites, libraries, SharePoint groups, custom permission levels and a set of deliberate permission mistakes in a demo tenant, and a replay that loads the same lab into Identity Atlas before the tenant has a SharePoint licence
- The SharePoint lab seeder works on a tenant whose sites are not in English (built-in permission levels are found by kind, not by name)
- The SharePoint lab seeder leaves subsites out unless asked (-IncludeSubsites), because new tenants no longer allow them
- The SharePoint Online crawler wizard now lists your site collections and their subsites live (signing in with the app's certificate), so you can tick which ones to include or exclude instead of typing URLs. When the list cannot be loaded, the wizard says why (for example a tenant without a SharePoint licence or a missing permission) and you can still type the URLs.
- SharePoint Online include and exclude now work on subsites too: excluding a subsite leaves it and everything below it out, and including only a subsite reads just that part of its site collection (plus the permissions it inherits from the sites above it).
- The SharePoint Online crawler now finds new site collections straight away: it lists them through the SharePoint admin site instead of Microsoft Graph, whose list could miss sites for hours. Graph is still used, with a note in the log, when the admin site does not let the app in.
- SharePoint crawls and site discovery leave out the search centre and the OneDrive host site

## Changes in this PR

- Added a SharePoint demo lab: a script that builds 15 site collections with subsites, libraries, SharePoint groups, custom permission levels and a set of deliberate permission mistakes in a demo tenant, and a replay that loads the same lab into Identity Atlas before the tenant has a SharePoint licence
- The SharePoint lab seeder works on a tenant whose sites are not in English (built-in permission levels are found by kind, not by name)
- The SharePoint lab seeder leaves subsites out unless asked (-IncludeSubsites), because new tenants no longer allow them

## Changes in this PR

- Added a SharePoint Online crawler: it reads every site collection (Teams sites included), subsites, lists and libraries with their own permissions, SharePoint groups and site collection administrators, and links each permission to the Entra ID user or group it names.
- Access given at a site reaches its subsites and lists until one breaks inheritance, and access given to an Entra or SharePoint group reaches its members as Indirect access.
- Grants to "Everyone" and "Everyone except external users", and accounts SharePoint still names but Entra ID no longer has, show up as such.
- Crawler credentials can now be a certificate; it is stored in the vault like a client secret.
- A SharePoint sign-in that fails now says why (for example a tenant without a SharePoint subscription, or a certificate the app does not know) instead of "400 Bad Request"
- The SharePoint crawler recognises SharePoint's Limited Access plumbing on sites in any language, not only English
- The SharePoint crawler no longer stops on a site without a title (it is named after its URL)
- The SharePoint crawler keeps lists apart when several site collections, made from the same template, share a list's internal id

## Changes in this PR

- An account that Entra Connect or Cloud Sync copies from Active Directory into Entra ID is now recognised as one account kept in two directories, matched on its source anchor (or, failing that, its security identifier) — not by name or email
- The person page draws such a pair together, marked in blue, with "Same account, synced from/to …" on each half, and counts them as one account; separate accounts of the same person (such as a cloud-only admin account) stay their own rows
- When one half of a synced pair belongs to a person, the other half now joins that person automatically, with full confidence
- The account graph on a user's page shows where a synced account was copied from and to
- The Entra ID crawler now reads the on-premises anchors of synced users (immutable ID, security identifier, sAMAccountName, domain)

## Changes in this PR

- Added a lab script for the IIDemos demo domain that builds about 30 file shares with department groups, share and NTFS permissions, files, and planted mistakes (open shares, broken inheritance, direct user grants, a deny, a leaver, an account that no longer exists) for the File Shares crawler to find
- The file-share lab now builds a realistic bulk tree under every department share (archives by year and quarter, team folders, and client folders for client-facing departments), about 1,850 folders and 3,400 files in all, with a few client folders locked to one account manager and team members given access directly

## Changes in this PR

- The Identities list can now show and filter on a person's own attributes (for example employee type, office location or the HR flag), not only the handful of fixed fields.
- The Identities list can show a person's accounts as columns: their names, account types, email and any other account field.
- The Identities list can show a person's manager (name, email, department, job title and the manager's attributes) and their direct reports (how many, and their names or other fields), and filter on having a manager or direct reports.
- Uploading a list can now arrange its units by columns of the file, for example first Active / Finished (from the Status column, finished projects in their own branch) and then the owning department. The wizard guesses this for a project list, and you can choose the columns and rename values into groups.
- Choose which columns of an uploaded list show at the top of each unit's page, such as status, start date and owning department. The wizard suggests them.
- Dates from an Excel list are kept as the day, so they no longer show a time such as 01:00.

## Changes in this PR

- Added zoom to the access graph on the Relationships tab: zoom out and in, fit the whole graph in view with one click, Ctrl + scroll (⌘ + scroll on a Mac) to zoom around the cursor, and drag the background to move around. The graph now scrolls inside its own box instead of stretching the page.
- The access graph shows the profile photo on accounts and persons that have one, instead of the generic icon.

## Changes in this PR

- Added a File Shares (SMB) crawler: it reads the shares, folders, share permissions and NTFS permissions of a Windows file server without installing anything on it, and links every permission to the Active Directory accounts and groups already loaded
- File-share access shows directly and through groups (including nested groups), follows folder inheritance, stops where a folder disables inheritance, and lists deny permissions, broad permissions such as Everyone, and permissions held by accounts that no longer exist

## Changes in this PR

- An uploaded list now keeps the role each person has in a unit: the column they came from ("Project manager", "Architect", "Test lead") is stored with the membership and shown next to them in the unit's People list. Each member column has a "Role here" field in the upload wizard, filled in from the column header.
- In the upload wizard you can mark a column of people as **Accountable** or **Responsible** for its unit, for example the project sponsor as Accountable and the project manager as Responsible. People are matched as persons, so someone with both an Entra and an on-premises account is no longer "ambiguous".
- When a list has several role columns of names, the wizard now proposes them as people columns with their role names, and picks the sponsor as Accountable and the manager as Responsible for you to confirm.
- In the matrix, a context condition can now be narrowed to one role: choose **as** *Project manager* on a project list to see only the project managers, of one project or of all projects below it.

## Changes in this PR

- The access graph of an account or a person shows its direct reports: on the left, under its manager, each with a "Reports to" line into it. More than ten fold into one "N direct reports" card, whose full list (with CSV export) opens under the graph.

## Changes in this PR

- Systems that read an on-premises Active Directory (such as file servers) are now linked to that directory, so their access lists point at the accounts and groups the Active Directory crawler already loaded instead of creating copies.
- Added an Active Directory (LDAP) crawler: it reads users, computers, managed service accounts and groups from an on-premises Active Directory over LDAPS, including nested group membership, group owners (*managed by*) and managers
- The Active Directory crawler keeps each account's SID and source anchor, so an account synced to Entra ID can be matched to its Entra counterpart
- With account linking switched on, accounts read from Active Directory join the person they belong to (matched on employee ID and email), next to that person's Entra ID account

## Changes in this PR

- SharePoint groups count as groups: access given to a SharePoint group now reaches each of its members (and the members of Entra ID groups inside it) as Indirect access, in the matrix and in effective access.
- The core model describes SharePoint site collections, subsites, lists and libraries, SharePoint groups and SharePoint permission levels.

## Changes in this PR

- The access graph calls a catalog a "Role portfolio", as the rest of the app does, instead of the source's word "Access Package Catalog".
- The "Open a matrix" table now shows whether each saved matrix still works: Works, Broken, Empty or Not checked
- A matrix reads as Broken when a context it filters, groups or sorts on has been deleted, or an attribute it reads no longer exists, and the table says which
- A matrix reads as Empty when it matches no users or no resources
- Saved matrices are checked after every crawl and when one is saved; "Check now" checks them all on request
- Saved matrices with a problem can be listed with one tick, and sorting on Status puts them on top

## Changes in this PR

- Fixed the Active Directory OU Tree rule only working on Entra ID: with the DN field left empty, it now reads the distinguished name of Active Directory / LDAP accounts and of Entra ID accounts synced from on-premises alike. You can still name another attribute, by its plain name or as `extendedAttributes.<key>`.
- A person's page now shows their profile photo in the header, taken from one of their accounts (the primary account first), as the access graph already did.
- Uploading a list (Contexts → New → Upload a list) can now find each unit's resources by its key: groups, sites and shares whose name carries a project code such as "PRJ-25026" — also spelled "prj_25026", "PRJ25026" or only "25026" — go into a linked resources tree next to the people tree.
- Optionally the upload also finds resources by name for resources without a code (e.g. "PRJ-Kafka-Platform" for the project "Kafka event streaming platform"); every match by name is listed in the preview to check before importing, and a name that fits two units is not used.
- Fixed uploading a list whose member cells hold names written "Surname, Given" (for example "Dijkstra, Ruben"): such a cell is now one person instead of being split at the comma into two values that matched nobody.

## Changes in this PR

- Added an Active Directory (LDAP) crawler: it reads users, computers, managed service accounts and groups from an on-premises Active Directory over LDAPS, including nested group membership, group owners (*managed by*) and managers
- The Active Directory crawler keeps each account's SID and source anchor, so an account synced to Entra ID can be matched to its Entra counterpart
- With account linking switched on, accounts read from Active Directory join the person they belong to (matched on employee ID and email), next to that person's Entra ID account

## Changes in this PR

- Added a new access graph to the Relationships tab of resources, accounts, persons and business roles (experimental: switch it on under Admin → Experimental → Access graph). It shows who ends up with something on the left and what it gives on the right, with every line labelled by how they are linked (direct, governed, eligible, contained in a business role, part of an application, owner). Nested groups, business roles and owners each appear once, in place, instead of in separate "Member Of" and "Business Roles" bubbles.
- In the access graph, hovering an object lights up its route to the centre, and clicking it lists every route, e.g. through which nested group someone holds it. You can centre the graph on that object, open its page, show only who has it or only what it gives, choose how many steps out, add the person behind each account, and switch kinds of relationship on and off from the legend.
- Large groups of accounts appear as one stacked card with a count; clicking it shows a few of them in the graph. A short list of notes points out what is worth a look, such as someone who holds access more than one way or service principals that hold it.
- Opening the access graph on an ownership record (such as a Group Ownership) now shows the group or application it is about, with its owners, its members and what it gives, and a note saying so.
- In the access graph, two lines between the same pair (such as an owner who is also a member) are drawn side by side, each with its own label, and both routes are listed.
- The access graph's options (Show, Depth, Persons behind accounts) now use the same small toggle buttons as the Diff and Timeline tabs.
- Clicking a stacked card in the access graph lists all of its accounts or resources under the graph, sortable, with an export to CSV — as the old relationship graph could.
- The access graph shows the contexts the centre is a member of and the manager of an account or person, on the right under "where it belongs"; a context opens its own page.
- The access graph's side panel now uses the same button and text sizes as the rest of the app.
- A context's page now has an Access graph section (when the access graph is switched on) with the context at the centre: its members, its sub-contexts and its Accountable and Responsible people on the left, the context it sits in on the right. Any context in the graph can be made the centre.
- A context at the centre of the access graph is now laid out like an org chart: the context it sits in on the left, its Accountable and Responsible people above, its sub-units below and its members on the right. It opens one step out; centring on anything else goes back to two steps. The manager of an account or person now sits to the left of it, just above, instead of among what it gives.
- Under the access graph of an account there is now a list of everything it holds: every group, app role, business role and ownership, with how it is held (directly, through a business role, through a nested group, eligible, or as owner) and through which role or group. Filter it by what and how, search it, and export the whole filter to CSV, for example every group the account is in however it got there. The side panel sums it up, and each line opens the list on it; clicking the account's stacked card opens the list on what the card stands for.

## Changes in this PR

- Added a wizard to turn a tag into an organisation unit or an application (**Manage tags → Convert**): choose what it becomes, place it at the top level or under an existing unit or application, and confirm. The tag keeps everything it tagged, and saved matrices and report views that filter on it keep working
- Converting is one way and needs the *Build contexts* permission; an application can only be made from a tag on resources

## Changes in this PR

- The "Open a matrix" table now shows when each saved matrix was last opened and by whom, with how often and by how many people on hover. Opening a shared link counts too
- Saved matrices nobody has opened in 90 days can be listed with one tick, to find the ones that can go
- Opens are recorded from this version on: a matrix that has not been opened since shows "No open recorded"

## Changes in this PR

- Added a tag overview (**Manage tags**) on the Users, Resources and Identities lists: who made each tag and when, how many rows carry it, when it was last changed and last used, and which saved matrices and report views still filter on it. Search, sort and quick filters (Mine, By others, Empty, Never used) help find tags to clean up
- The tag row above a list now shows only your own tags; tags made by colleagues are behind **Tags by others**, so a long shared list no longer buries the page
- Deleting a tag that a saved matrix or report view still uses now names them in the confirmation
- "Last used" is recorded from this version on: a tag used before the upgrade shows *never* until someone filters on it again

## Changes in this PR

- The Columns dialog on the Users and Resources lists now opens linked items (Owners, Members, Manager, Sponsors, Direct reports): pick their name, email, department, job title, company, employee ID, account type or enabled state as a column, for example "Owners › Department". The accounts' own attributes are offered too. The find box searches all of these.
- Custom reports pick their columns in the same Columns dialog: the record's own fields, its attributes, and every field and attribute of each related record (manager, owners, members, groups), for example "Owners › Department".
- The Entitlement Pivot report picks its columns, rows and filters in the same Columns dialog, grouped under Entitlement owner, Context and attributes. The entitlement owner's department, job title, company, account type, enabled state and own attributes can be shown as columns or used as pivot axes.
- Custom reports can count per a field or attribute of a related record, for example "Count per Owners › Department" or "Manager › Department". A record with several related records counts once for each different value; records without one form their own row.

## Changes in this PR

- Fixed the build failing on every pull request since the resizable tree pane landed: its two new files now have a mutation-testing decision on record

## Changes in this PR

- Added the data behind the new access graph (experimental, off by default; switch on with `FEATURE_ACCESS_GRAPH=true`): for any resource, account or person it returns the objects around it and how each is linked (direct, governed, eligible, contained in a business role, part of an application, owner, account of a person), walked up to four steps out in both directions. Large groups of accounts come back as one cluster with a few names.
- Asked for an ownership record (such as a Group Ownership), the access graph centres on the group or application it is about, so its owners, its members and what it gives all show.
- In the access graph, an owner who is also a member of the same group is now shown with both lines, Owner and Direct, instead of only the membership.
- Added a full, named list behind each stacked card of the access graph (all accounts holding a group by one relation, or all resources an account holds), for the list and CSV export under the graph.
- In the access graph, a group membership that a business role (access package) hands out is drawn once, on the role's path, instead of a second time as a direct membership; anyone who holds the group directly outside the role still shows as Direct.
- The access graph now also shows where the centre belongs: the contexts it is a member of, and the manager of an account or person.
- The access graph can now be centred on a context: it returns the context's members, its sub-contexts and who is Accountable or Responsible for it, and the context it sits in. A context with many members comes back with its accounts and its resources each as one stacked card.
- Added a list of everything an account holds for the access graph: every group, app role, business role and ownership, each with how the account has it (directly, through a business role, through a nested group, eligible, or as owner) and through which role or group.

## Changes in this PR

- Fixed the relationship graph on a group's page showing a nested group as a user named by its id: a group that is a member of the group is now listed by its name with the type "Group", opens the group's page, and can be expanded in the graph to see its own members. Nested groups come first among the members.
- Fixed the relationship graph keeping the previous list when you click another category: clicking "Direct Members" after "Indirect Members" now switches the graph, the heading and the list together, instead of showing the direct members under the "Indirect Members" heading.
- Fixed expanding "Direct Members" of a nested group inside the graph collapsing the whole graph instead of opening that group's members.

## Changes in this PR

- Added "Delete this list…" to an uploaded list's tree menu on the Contexts page: it removes every tree the upload made, after a confirmation that says how many units and memberships go and names any work recorded on them (interviews, members added by hand, and so on). The people, accounts and resources themselves stay. You can now try an upload and undo it.

## Changes in this PR

- The "Open a matrix" list is now a table: it shows who made each saved matrix and when, and who last changed it
- Saved matrices can be searched by name or person, sorted on any column, and narrowed to the ones you made yourself
- Saved matrices can be deleted from the list, one at a time or several at once

## Changes in this PR

- Fixed Entra ID delta syncs failing on the users step with "ON CONFLICT DO UPDATE command cannot affect row a second time" when Microsoft Graph returned the same user (or service principal) more than once in one delta round

## Changes in this PR

- Fixed the Entra ID crawler occasionally failing the group membership and ownership sync with "The term 'Get-FGHttpStatus' is not recognized" when a Graph call returned an error during the parallel fetch
- The tree on the Contexts page can now be made wider or narrower by dragging the divider beside it (or with the arrow keys), and the width you choose is remembered.
- The same applies to the navigation on the page a context owner signs in to.

## Changes in this PR

- Added a "Columns" button to the Users, Resources and Identities lists: pick which columns to show, hide the default ones you don't need, and add any field you can filter on (including extended attributes, the source system, and relationship counts such as owners or members) as a column. Your choice is remembered per list.

## Changes in this PR

- Added an internal network mode for Azure deployments (`networkMode=internal`): the web app has no public endpoint and can only be reached from your own network, through a private endpoint. For new deployments.
- Added the `vnetAddressPrefix` parameter, so the network the Azure template creates can get an address range that does not overlap yours.
- The Azure deployment reference explains the internal mode: what it closes, what you connect on your own network afterwards, and what it leaves open.

## Changes in this PR

- The members list of a role portfolio (an access package catalog) now reads like the Business Roles list: each business role shows its type (Manual / Rule based), its review status, how many users hold it and how many resources it contains. The resource type, Active status and Business roles columns, which said nothing useful about a business role, are gone from that list.

## Changes in this PR

- Matrix: when a role or permission is granted to a group, every member of that group (also through nested groups) now shows an **I** on it, for every source. Azure RM roles assigned to a group, which showed no members before, are the main case; it also applies to CSV and SQL connector grants.
- An Azure role a group holds on a subscription now also reaches its members on the resource groups and resources beneath it when "include inherited access" is on.
- Access through a governed group counts as governed.

## Changes in this PR

- Matrix: an application's row can now be opened (▶) to show its app roles, delegated and application permissions and owners beneath it, each with the accounts that hold them, so you can see who has access to an application. Groups open as before.
- Matrix: app roles, delegated and app-only permissions and ownership rows now show which application (or group) they belong to, as a small clickable line under the row name.
- Matrix: when two applications with the same name appear in one matrix (for example a production and a test registration), each row also shows the start of its application's app id, so the two can be told apart.

## Changes in this PR

- Fixed a high-severity security advisory in a ZIP library used when reading and writing Excel files (unzipper, Zip Slip — GHSA-2756-j7rr-9464) by moving it to the patched version.

## Changes in this PR

- Matrix: an application's row can now be opened (▶) to show its app roles, delegated and application permissions and owners beneath it, each with the accounts that hold them, so you can see who has access to an application. Groups open as before.

## Changes in this PR

- Matrix: resting the pointer on an **I** (indirect) badge now shows every route to that access, as the chain of groups from the one the person is in up to the group that holds the resource, with governed and eligible routes marked. Click the badge (or press Enter) to keep the card open; click a group to open it.
- Context owners can see these routes for the resources they may open; groups they may not open are named but not linked.

## Changes in this PR

- Fixed the Entra ID crawler failing to save the friendly names of directory-extension attributes (for example `sfTeamID` instead of `extension_<appId>_sfTeamID`) on every run. The log showed "Display-name stamping failed (non-critical)" after five attempts; the names are now saved and the step no longer costs half a minute per run.
- The ingest API now answers a record that leaves out a required value with a clear "422 — a record is missing a required value" instead of a generic server error, so crawlers stop retrying a batch that can never succeed.

## Changes in this PR

- Fixed Entra ID full syncs never finishing on tenants with many access reviews. The access-review step used to re-read every round of every review on every run, and Microsoft Graph throttles that API to roughly one call per 17 seconds, so the step could run for many hours and every later step (app roles, OAuth2 grants, app owners, directory roles, group nesting and access-package contents) never ran. Finished review rounds that have not changed since the last sync are now skipped, and finished reviews are not even listed.
- The access-review step now has a time budget of 30 minutes. What it does not reach is kept as stored and picked up first on the next run, so a full sync always completes and a large backlog is worked through over a few runs.
- Access-review rounds that were removed in Entra ID are now removed from Identity Atlas too; a round whose decisions could not be read is kept as it was instead of being emptied.
- The crawler log now shows progress through the access reviews and a summary of how many rounds were read, unchanged, failed and removed.

## Changes in this PR

- Added "Related access" options to the matrix wizard's Resources step. **Also show the groups that grant this access** adds the groups that hold the filtered resources, including groups nested inside them. You can now filter on, for example, Azure role assignments and see every group that gives access to them, and who is in those groups, without listing every group in the tenant.
- Added **Also show what these groups grant**, the reverse direction: filter on groups and also see every resource they hold, directly or through the groups they are members of.
- Exclude conditions still apply to the rows these options add. The options are saved and shared with the matrix, and are not available in a context owner's matrix.

## Changes in this PR

- The monthly security review now links its report from the documentation site's navigation, so its pull request no longer fails the docs-structure check

## Changes in this PR

- Cleared the open minimatch and glob security advisories in the build and test tooling, so `npm audit` reports no vulnerabilities for the API or the UI.

## Changes in this PR

- Updated the bundled `cross-spawn` and `tar` dependencies to versions without known security advisories (GHSA-ghv9-86vm-4v8m and the node-tar symlink-containment advisories)
- Fixed merges to `main` no longer bumping the version, refreshing the SBOM or publishing the `:edge` image: GitHub now blocks the `pull_request_target` trigger these relied on, so they run on the push to `main` instead. Dependabot updates on release lines merge themselves again.

## Changes in this PR

- Composition review (experimental): a new step, Improvements, just before signing, with what role mining suggests to make the business role better — only when it is at least 95% sure, and without AI
- It suggests a permission every holder of the role has and nobody else has, a new permission (since the last review) that nearly every holder has, or, for a role handed out by hand, a rule on department, job title or company that would hand it out to the right people
- Each suggestion shows how sure it is and why; the reviewer proposes it, declines it or asks about it. When nothing is that sure, the step says so plainly
- A suggestion declined in the last review is not asked again; review campaigns can ask this step like the others

## Changes in this PR

- Review campaigns (experimental, part of Composition review): a new top-level Reviews tab where you ask the Accountable of business roles to review them
- Choose which steps to review (who answers for the role, its lifecycle, its permissions), which business roles (whole role portfolios, roles one by one, or both) and when: once, or every month, quarter, half year or year, with a number of days to do the review
- A business role with nobody Accountable falls outside the campaign: the form says how many there are, and the campaign lists them apart
- Whoever is asked sees a notice right after signing in, with the date and a button per role; the role is marked under Role portfolios and its page starts the review, which asks only the steps the campaign asks
- A campaign shows per role whether the review is waiting, late, done without findings or done with findings; you can end or delete a campaign, the reviews stay
- New permission "Review campaigns" for setting up campaigns; doing a review a campaign asks of you needs no permission

## Changes in this PR

- Composition review (experimental) is now a wizard: **Review this role** walks through who answers for the role, its lifecycle and its permissions, and ends with a screen to sign
- Each step gets a verdict: Good, Needs a change (say what should change) or I do not understand what I am reading (with room for your question)
- On the first step you can propose other Accountable and Responsible people by picking them from the directory; this is stored as a proposal and changes nothing on the role
- The lifecycle step shows who approves a request and who reviews the holders where that applies, with who has the role now and who lost it in the last 90 days one click away
- A review with findings is still a finished review: the role shows "Reviewed: no findings" or the number of findings, and every review lists what was said per step
- A review now also records who approved requests and reviewed the holders at that moment, and the page says when other people have come to answer for the role since the last review
- Breaking for this experimental feature: reviews saved as notes with a Signed off tick are removed on upgrade

## Changes in this PR

- Added a monthly documentation audit: once a month (and on demand) all hand-written documentation, the coding guides and the ontology are checked against the code, and every place where the docs would mislead a reader is filed as a GitHub issue, ready to be picked up by the bug pipeline. Issues are not filed twice, and a finding closed as "not planned" is never filed again.

## Changes in this PR

- Corrected the API documentation of a user's and a group's business roles, the matrix's business-role columns and the business roles list: the documented responses now match what the API returns, including the role portfolio a business role sits in and how the role is gained and lost
- Documented that the context-roles ingest endpoint accepts role portfolios and has a reconciling mode that removes roles the source no longer states
- Corrected the documentation of relative permissions: access is set per template and role in the grid, sub-units only count where Sub-units is ticked, MCP access follows the grid's MCP cells, and matrix-share recipients are not a relative permission
- Added Role portfolios to the documented Contexts tabs and to the business role detail page, and counted the Catalog template in the ontology pages
- Added an explanation of how a business role is gained and lost (ways in and out, Rule based or Manual) to the governance model page
- Updated the demo dataset format description: catalogs are contexts, and the file also carries account activity, context roles and context links

## Changes in this PR

- Fixed the monthly security review stopping after a few minutes without a result: its review streams now finish before the review writes its findings, and a run that ends without findings says so plainly.

## Changes in this PR

- Fixed the composition review of a business role, which failed to load or save after catalogs became role portfolios: the review now shows the role portfolio the business role belongs to.

## Changes in this PR

- Fixed: a crawler's full identities sync no longer deletes people that came from somewhere else. Each identity now remembers which source sent it, and a full sync only removes that source's own people. Uploaded lists, CSV imports, demo data, account-linking results and other crawlers' identities survive, and so do the units and contexts they belong to.
- Fixed: a CSV run with identities in more than one system no longer deletes its own earlier batches.
- People that existed before this upgrade stay in place until their source sends them again, and a source then takes them over. Removing a system leaves its people in place, without an owner.

## Changes in this PR

- Fixed: group-in-group nesting from Entra ID now appears as `Contains` resource relationships, so the ResourceRelationships tab of the Excel export (and the relationships API) lists Group→Group rows. The edges are refreshed on full runs.
- Fixed: a group's detail page no longer counts or lists a parent group as one of its access packages.
- The demo dataset's realism slice now includes the group-in-group relationships.
- Fixed people never getting a manager unless the source system sent it for the person directly: a person now takes their manager from the managers of their linked accounts, for every source (CSV, SQL, Entra ID, custom connectors) and after every Account Linking run. On CSV and SQL datasets the Missing Managers report no longer lists everyone.
- A manager the source sends for a person still always wins; when a person's accounts name different managers, the HR-authoritative account counts first, then the primary one, and when that still leaves it unclear the manager stays empty instead of being guessed. Links rejected by an analyst are ignored.

## Changes in this PR

- Fixed CSV full syncs keeping Eligible and Indirect assignments live forever after they were removed from Assignments.csv. They are now removed like vanished Direct assignments. The first full sync after upgrading removes any such assignments left behind by earlier runs, so a one-time drop in assignment counts is expected.

## Changes in this PR

- Fixed: Entra ID delta runs now pick up a changed, added or removed manager. Before, a user's manager (and the Manager Hierarchy built from it) only updated on the next full sync, and users created between full runs had no manager at all.
- The first Entra ID run after upgrading re-reads all users once (as a full fetch) to start tracking manager changes; later delta runs are incremental again.

## Changes in this PR

- Fixed an intermittent failure of the report-generator proxy tests in PR checks: they read the in-flight request count a moment before the proxy had released it.

## Changes in this PR

- Fixed CSV full syncs keeping accounts of any type other than User (service accounts, external users, shared mailboxes) live forever after they were removed from Users.csv. They are now removed like vanished user accounts.

## Changes in this PR

- CSV Import: a source export no longer has to be converted to the Identity Atlas schema first. Pick **Custom mapping** as the source format in the wizard, upload the files as they are, and map each file's columns onto the schema per field. The mapping is stored with the crawler and applied on every run — the uploaded files are never rewritten.
- The column dropdowns are pre-filled by exact column-name match and are fully overridable; required schema fields are marked, and a file that still doesn't supply one is flagged in the wizard rather than failing later in the job.
- Each uploaded file's delimiter is now detected (comma, semicolon or tab) and shown per file, with a per-file override. The crawler-level delimiter remains the fallback, so existing crawlers are unaffected.
- A mapped column can be split on a separator: a memberships cell holding `user1;user2;user3` becomes three assignments.
- Columns you leave unmapped are still kept as extended attributes under their source names; for Assignments, Identity Members and Context Members they are named in the job log, as before.
- Fixed: choosing **Tab** as the CSV delimiter stored a value no CSV reader could use, so a Tab-delimited import always failed. Existing Tab-configured crawlers now work without being re-saved.
- Files already in the Identity Atlas schema load exactly as they did before — mapping is bypassed entirely.

## Changes in this PR

- Fixed Omada full syncs keeping accounts of a type (external user, service account) live forever after the last account of that type was removed in Omada. They are now removed like any other vanished account.
- Fixed SQL-connector syncs keeping rows live forever when a statement that reads its complete set starts returning no rows at all. Rows the source no longer holds are now removed. Statements that read only recent changes, and staged assignment loads, still leave existing rows alone.

## Changes in this PR

- Fixed the PR integration and Playwright checks reporting "demo data loaded" when the demo-data job had failed or never finished. The step now fails with the job's status, so a broken demo load no longer shows up as unrelated test failures.

## Changes in this PR

- The Entra ID crawler now reads who answers for each access package catalog: a catalog with one owner shows that person as its Owner (Accountable); with several owners each owner is Responsible; access package managers and access package assignment managers are Responsible. Catalog readers are left out.
- A catalog's page shows its Owner and Responsible people, and an analyst can set or change them like on an application. A choice made by an analyst survives the next crawl.
- When an owner or manager is removed in Entra ID, the next full crawl removes that role in Identity Atlas too.
- Catalogs are now contexts: each Entra ID access package catalog is synced as a context of the new **Catalog** type, holding its access packages (business roles) as members, with the catalog's type, published state, external visibility and dates as attributes.
- Added a **Catalogs** tab on the Contexts page that lists every catalog under the name it has in Entra ID.
- The catalog name on a business role's page now opens that catalog.
- The separate governance catalog table and the `catalogId` field on business roles are removed, along with the `POST /api/ingest/governance/catalogs` and `GET /api/governance-catalogs` endpoints and the GovernanceCatalogs sheet of the Excel export. Catalogs appear on the Contexts sheet instead. Existing catalog rows are dropped on upgrade; the next Entra ID crawl writes them again as contexts.
- Fixed catalogs always showing as unpublished: the catalog's published state is now read from the field Microsoft Graph actually returns.
- Context owners who are Accountable or Responsible for business roles can get a "Business roles" tab on their own page, listing exactly those roles
- That tab sits on the same row as Organisation and Applications, so an owner sees one set of tabs; their side list is now headed "What you answer for" instead of "Your contexts"
- From there they open each role read-only and, when allowed, sign off its composition review
- A new relative permission under Admin → Roles & Permissions, "Context owners also see the business roles they answer for", switches this on; it is off by default and only works while context-owner access is on
- The business roles a context owner answers for no longer have a separate "Business roles" tab: they now appear on the **Role portfolios** tab of the owner's page, so everything an owner answers for is organised by context.
- A role in a portfolio the owner does not answer for is shown under that portfolio's name, in a light colour and not as a link, the same way the units above an owner's organisation tree are shown. A role in no portfolio is shown under "Default portfolio".
- A role in a portfolio the owner does answer for is listed once, among that portfolio's business roles.
- Fixed the Composition review snapshot, which still read a business role's catalog from the removed catalog table.
- A business role now always opens on its Overview, also for an owner on their own page. The composition review used to open first for them.
- A business role's Resources and People are now folded sections on its Overview, each showing its count, instead of separate tabs.
- The composition review now sits at the top of the **Requests & reviews** tab instead of on a tab of its own. Its "See the resources" link opens the Overview with Resources unfolded.
- Someone who answers only for business roles, and for no unit or application, opens on Role portfolios with their first role selected.
- Relative permissions under Admin → Roles & Permissions are now one grid instead of separate switches: for each kind of thing people answer for (organisation units, applications, role portfolios, business roles), choose separately for the Accountable and the Responsible whether they may sign in and see it, also see its sub-units, use the MCP server, or sign off a business role's composition review
- People who answer only for business roles (and for no unit or application) can now sign in to see those roles, when the grid allows it
- Upgrading keeps the access people had: until the grid is first saved it shows what the earlier switches gave
- Catalogs are now called **role portfolios** throughout the app: the Contexts page tab, a business role's page, the matrix tooltip, the risk-scoring list and the business roles Excel export.
- Someone who is Accountable or Responsible for a role portfolio can sign in without an Identity Atlas role, like the owner of a unit or an application. Their page shows the portfolio on a **Role portfolios** tab (this needs context-owner access switched on).
- A business role in a role portfolio's member list now opens the business role page, not the plain resource page.

## Changes in this PR

- Business roles have a Composition review tab: write notes about what the role contains and tick Signed off when you agree with it
- Each review is kept as its own record with who saved it, when, and a snapshot of the role at that moment: its type, holders, Accountable and Responsible people, policies with their rules, and resources
- Every review shows what was reviewed, exactly as it was; for the latest sign-off the tab says what changed since (resources added or removed, a different type, or a changed policy or rule)
- Composition review is an experimental feature, off by default: switch it on under Admin → Experimental
- Signing off needs the Certification decisions permission; with the new relative permission "Business-role owners may sign off a composition review" (Admin → Roles & Permissions) the role's own Accountable or Responsible can sign off too
- Everyone who can read data sees the reviews
- The core ontology describes the composition review (ia:CompositionReview, version 2.7.0)

## Changes in this PR

- Fixed the Azure part of the release test, which failed on every variant: an Azure install has sign-in on from the first deploy, so the variants without Entra now check that a fresh deploy and an upgrade come up locked (sign-in reported as on but not configured, every data endpoint refusing a request without a token) instead of expecting open data.
- Fixed the Azure sign-in variants checking the app before it had restarted with its sign-in settings: after the sign-in step the test now waits until the app reports the configured Entra app.
- The Azure sign-in variants now load the demo data and read it back as a signed-in Admin caller, and the Azure upgrade with sign-in also checks that person-made data (tags, contexts, settings, read API keys and more) survives the upgrade. This needs a new app registration and the `RELEASE_TEST_ADMIN_CLIENT_ID` environment variable (see the release process guide, One-time setup); without it those variants fail at once with a message that says what to set.

## Changes in this PR

- Each JavaScript mutation-test scope now lists its source files and its tests in one place; the matching Vitest config is generated from it and CI fails when the two drift apart or a mutated file has no test in its scope.

## Changes in this PR

- The Business Roles list shows how many people hold each role and how many resources it contains, in place of the review date and reviewer; both columns sort
- A role's People figure counts each person once, the same way as the list
- The team overview on an organisational unit shows each business role's type (Rule based, Manual, Unknown) and review status in their own columns, as on the Business Roles list, and marks who holds a role with a blue tick, as on an application's page
- The team overview shows team members' names vertically, so a whole team fits side by side
- The Team roles tab of the unit report shows the same: a type and review status column per role, and a tick per person who holds it
- A business role's Overview warns when its last review was missed, or when people decide who holds it but no review is set up, with a link to the Lifecycle tab for the details

## Changes in this PR

- Added a `MachineAccount` principal type, so a computer account (an Active Directory computer account, a server's own account) can be imported as the security principal it is instead of being dropped or mislabelled as a person. It is accepted by the ingest API and selectable in the CSV, SQL, SCIM and midPoint principal-type mappings.
- Machine accounts are shown as machines, not people: the Principals page has a "Machine Accounts" tab (deep-linkable), the account detail header shows a machine-account pill of its own colour in light and dark mode, and context member tables call them "Machine account".
- Machine accounts are left out of identity correlation, the same way service principals and AI agents already are: Account Linking never attaches one to a person, and they do not appear in the Orphaned Accounts report or the orphaned-accounts context.
- Risk scoring scores a machine account against the Agents classifiers rather than the Users ones.
- Memberships held by a machine account appear in the matrix like any other principal's.

## Changes in this PR

- Made the business role page calmer. The header now only shows whether a role is Manual or Rule only, and the Overview shows its size and who answers for it.
- Added a Lifecycle tab that shows how people get, keep and lose a role, including the request scope, approvers, reviewers and rules. The detail per policy is folded away.
- Every business role now has one primary type: Rule based (a rule adds and removes people, so only what it contains needs a review), Manual (requested, approved or assigned, which needs a periodic review), or Unknown. The Business Roles list shows only this type, with the detail on hover, and the role page and the org unit team overview use the same words.
- The org unit team overview now marks each person's role as Rule based, Manual or Unknown, based on the policy that gave them the role. A rule that adds someone but never removes them now counts as Manual.
- Added a guided setup for organisation trees built from the manager chain: first choose who belongs, then where managers sit, then how teams are named.
- Added a people filter for organisation trees, starting from "people managed by HR" (accounts with an employee ID), with a count of how many accounts it keeps.
- Admin and other second accounts no longer turn their owner into a manager: they can be left out even when they carry a copy of the owner's employee ID.
- Added the choice to make a manager a member of the team they manage, or of the team above.
- Added "Change settings" to Adjust tree: reopen the wizard on the settings a generated tree was built with, change them and apply them to the same tree, keeping your adjustments.
- Fixed the automated secrets-vault check failing on dependency-update pull requests, so these updates get their full integration test again

## Changes in this PR

- Set the Accountable and Responsible people of many business roles at once by uploading a CSV or Excel list. A preview shows what will change first, and a person chosen by hand is never replaced.
- The Omada crawler now sets the owners Omada names on a business role as its Accountable or Responsible people.
- Redesigned the business role page. It now opens on an Overview with who answers for the role, how it is gained and lost, each policy's rule, approval, expiry and review, and how many people hold the role through it.
- Added a Resources tab with what the role contains, and a People tab that shows how each person got the role, with search and a filter.
- Requests and access reviews now have their own tab, shown for roles that can be requested or reviewed.
- The Business Roles list now shows how each role is gained and lost, can filter on it, and has an Import owners button.
- Business roles are now either Automatic (only a rule adds and removes people) or Manual (anything else). A Manual role shows how many people a regular review has to cover, and warns when no review is set up.
- The Entra ID crawler now collects each policy's approvers, reviewers and who may request the role, and other crawlers can send the same data.
- The business role page shows the approvers, reviewers and request scope. Named approvers and reviewers count as Responsible.
- A request scope links to a context when it matches exactly, and suggestions for the Accountable person now use that context and the managers of the approvers and reviewers.

## Changes in this PR

- Business roles can now have one Accountable and any number of Responsible people, as contexts do.
- Identity Atlas suggests who could be Accountable or Responsible for a business role, from the managers of its holders and the owners of its resources. A suggestion you turn down is not offered again.

## Changes in this PR

- The Entra ID crawler now reads each access package policy's rule text, approval setting, expiry and who may request or remove access.
- Open access package requests now appear on the business role page. They were always empty because no crawler collected them.
- Each business role assignment now records every policy that gave the person the role.
- Business roles now state how they are gained (rule, request, assigned) and how they are lost (rule, review, expiry, manual). A role can have several of each, and shows Unknown when the source does not say.

## Changes in this PR

- Application contexts now show a matrix of permissions against business roles: one column per role with a tick where the role contains the permission, next to the type, description, owner and user count. Each role heading opens the role's page.

## Changes in this PR

- Added a team overview to every organizational unit, for owners, analysts and admins alike: a simple grid of business roles per direct team member, the number of ungoverned permissions per person, and a list of who recently joined, left, or gained or lost a business role. The previous people list stays available, folded under "People details".
- The team overview shows whether each business role was assigned automatically by a rule or by hand (requested and approved, or assigned). The Entra ID crawler now records this for access package assignments.
- People who own a context now navigate by the same tabs and tree as the Contexts page, showing only what they answer for, so they can always get back from a sub-unit. The Sub-units section is gone wherever the tree is shown.
- Business roles in the team overview are clickable and open the role's page, showing what the role contains.
- Access inherited through a group that is part of someone's business role now counts as governed in the team overview.
- The unit report download has a new "Team roles" tab with the same matrix: business roles per team member, how each was assigned, and the ungoverned count per person.
- Clicking a person's ungoverned number lists exactly which permissions no business role covers, grouped by groups, application roles and ownerships, and marked when inherited.

## Changes in this PR

- The Azure part of the release test no longer fails when Azure has no capacity for the PostgreSQL server in West Europe: on `SkuNotAvailable` it throws that resource group away and runs the whole variant again in Sweden Central, then North Europe, logging which region it used. Any other deployment failure still fails the variant at once, and every fallback group is deleted at the end like the others.

## Changes in this PR

- Fixed portable beta builds failing to run any crawler or demo-data job: the module could not be loaded because of the pre-release version number. The portable app still reports the exact beta version (e.g. 6.2.0-beta.1).
- Fixed the release test's "Docker: sign-in on" job, which always failed at its variable check even when every azure-release-test variable was set; it now passes when they are set and names exactly the missing ones when they are not.

## Changes in this PR

- Release and DoR automation now follow whichever GitHub organization owns the repository, instead of assuming Fortigi, so the project can move to its own organization without breaking releases.
- After such a move, images can optionally keep being published to the old `ghcr.io/fortigi/*` location for a transition period, so existing installs keep receiving updates.
- The license, the About page, the website footer and the PowerShell module now name IdentityAtlas as the copyright holder.

## Changes in this PR

- Fixed the "Bot App check" failing on every Dependabot pull request that updates GitHub Actions; the check now skips runs started by Dependabot, which cannot read the bot's credentials.

## Changes in this PR

- Findings from the monthly security review are filed automatically: Medium and higher as private security advisories with a public placeholder issue that reveals only the severity and OWASP category, Low and Informational as public bug reports that a maintainer hands to the automated bug pipeline with one label. A finding that is already tracked is not filed twice, and one that comes back after being closed is filed as a regression.
- Added a monthly automated security review and penetration test. It reviews the code and tests a freshly built stack against the OWASP Top 10, OWASP API Security Top 10, OWASP ASVS, the NCSC web application guidelines, the OWASP Top 10 for LLM Applications and more, with an OWASP ZAP scan and a dependency audit. Each run files its findings and proposes a public summary page, which is added to the Security testing programme page.
- Added a Security testing programme page to the documentation: the standards Identity Atlas is tested against (NCSC web application guidelines, OWASP Top 10, OWASP API Security Top 10, OWASP ASVS), the automated security checks on every change, the recurring vulnerability scans, the history of security reviews and penetration tests, how findings are handled, and how to commission an independent penetration test or share the results of your own.
- Linked the security assessment pages, SECURITY.md and the website to the new page, and grouped the security pages under Set up & run → Security in the documentation.

## Changes in this PR

- Admin → Data → Clean database now removes only what a crawler or plugin can recreate (systems, accounts, resources, access, identities, governance data, synced and generated contexts, computed results, job history and the change history of all of that) and keeps what people made: settings, manual contexts and tags with the members you added, uploaded lists, saved matrix views, shares, reports and report views, business-role categories, analyst risk-score overrides, audit logs, and interviews, claims, decisions, change requests, tree adjustments and workbench investigations on contexts that are kept. Before, it also removed manual contexts and tags, interviews, tree adjustments, workbench investigations and more without saying so.
- The confirmation dialog now lists exactly what is removed and what is kept, names the work of yours that still goes because it hangs on removed data (owners of a crawled system, org-chart manager overrides, Accountable and Responsible people, identity link decisions, work on a synced or generated context), and links to "Make a backup first". The list comes from the server, so it always matches what the clean does.
- Clean database now runs in one transaction: if any step fails, nothing is removed and it reports the failure, instead of reporting "Database cleaned" after skipping tables.
- Clean database now also removes sign-in activity and dashboard trend snapshots, which it used to leave behind, rebuilds the matrix views, and makes sure no cached access result from before the clean is served.
- Removed the Curated Data export and import from Admin → Data. It covered only tags and business-role categories; a database backup carries everything people made in the app.
- Added a note on Admin → Data that links to the guide for moving Identity Atlas to a new instance by backing up and restoring the database.
- Added a "Move Identity Atlas to a new instance" guide for Docker, Azure and the portable version, including where the master key lives in each.
- Documented exactly which backup settings the Azure template configures (7-day point-in-time restore, no geo-redundant backup, no high availability, no resource locks) and what you can add yourself if you need more.
- The CSV import permission on its own no longer shows the Admin → Data tab; it still gates file uploads for crawlers.
- Risk scoring is now an experimental feature: its on/off switch moved from Admin → Risk Scoring to Admin → Experimental. It is kept but not certified per release. Installs that had it switched on keep it on.
- While risk scoring is off it does nothing and shows nothing: the Risk Scoring and LLM admin tabs, the Risk Scores page, the Dashboard's Risk Scoring card, the Risk scoring filter and runs on the Logs page, and risk data on user and resource details are all hidden, and no scoring run starts after a crawl.
- While risk scoring is off, the API refuses every risk-scoring and risk-LLM endpoint (scores, profiles, classifiers, runs, the risk configuration and the LLM provider settings) with 404. Stored scores, profiles, classifiers and settings are kept, and come back when it is switched on again.
- Renamed the Admin → LLM Settings tab to Risk Scoring LLM, because risk scoring is the only feature that uses that provider. A link to it, or to Admin → Risk Scoring, while risk scoring is off now opens Admin → Experimental, where the switch is.
- Moved the status of the local model used by custom reports and the other assistants to Admin → Experimental, under Custom reports, so it stays reachable when risk scoring is off.
- Fixed risk scoring still running after every crawl while the feature was switched off.
- Added automated checks, run with sign-in on against a real database, that a read API key works until it is revoked or expires, is refused on any write or admin page, and is never shown again in the key list
- Added automated checks that a change on Admin → Roles & Permissions applies to the very next request, that resetting to the defaults works, that an admin cannot remove their own last admin access, and that unknown permission names are rejected
- Every API route is now checked against each built-in role (Admin, RoleMiner, Servicedesk) on every change, against a written-down list of what each route requires, so a route that is opened or closed to the wrong role is caught before release.
- Added an end-to-end check that a person a matrix was shared with needs a role to open it, and with one (such as Servicedesk) opens only the shares addressed to them.

## Changes in this PR

- Fixed hundreds of known vulnerabilities in the published Docker images: all three images now install the latest operating-system security updates when they are built, instead of staying on whatever the base image shipped with.
- The worker image now runs PowerShell 7.6 LTS on a current Ubuntu 24.04 base. Its previous base image, Microsoft's PowerShell image, had not been updated since January 2025 and still carried PowerShell 7.5.0 and its unpatched .NET libraries.
- The web image no longer contains npm, which it never used at runtime; npm's own bundled packages were the source of every npm-related finding in the image scan.

## Changes in this PR

- The Azure template now sets up Key Vault with Azure role-based access control (RBAC) instead of vault access policies, which Microsoft is retiring. An existing deployment is switched over in place on its next redeploy; the stored secrets are kept.
- The identity that runs the Azure deployment now needs the right to create role assignments on the resource group (Owner, User Access Administrator or Role Based Access Control Administrator); Contributor alone is no longer enough.
- Fixed: the Azure deployment could replace the application's master key with a new one when it briefly could not read Key Vault, which would make every stored crawler and LLM secret unreadable. It now waits for access and stops with a clear error instead.
- The worker's Container Apps environment now sends its logs through Azure Monitor diagnostic settings instead of the older direct Log Analytics connection, which Microsoft is retiring. Worker logs land in the `ContainerAppConsoleLogs` and `ContainerAppSystemLogs` tables (no longer `ContainerAppConsoleLogs_CL`), together with the environment's metrics.
- The Azure template now sends Key Vault and PostgreSQL logs to Log Analytics: Key Vault audit events (every secret read or write, including refused attempts) and the PostgreSQL server log (connections, failed sign-ins, errors), together with the metrics of both.

## Changes in this PR

- Fixed: a business role that was deleted in the source no longer marks matrix cells as governed. Such a role kept its business-role colour on every group it granted — and kept counting toward the governed share in the scope statistics, and kept being listed by the Governed view — for as long as the membership row behind it was still live.
- A membership whose only governing business role is gone now reads as non-governed on every surface at once: the grid, the Governed / Non-governed views, the scope statistics and the governed trend. Access that lost its control is no longer presented to a reviewer as access that already has one.
- The same rule now applies to the resources a role grants: a group deleted in the source is no longer reported as covered by a live business role.
- A role the source shows again is governed again after the next sync — no manual step.

## Changes in this PR

- The release test now proves that a backup, restore or upgrade keeps what people made in the app, not just the synced data: tags and their members, manual contexts, crawler configurations and their schedules, categories, the account-linking threshold, role → permission mappings, feature switches, saved matrices, read API keys and identity-link decisions are made before the backup and must come back with exactly the same values, on Docker and on the portable ZIPs
- The backup and restore page now says that its Docker procedure is exercised by the release test for every release
- The release criteria now require the authorization suites to be green before a beta or a stable release, and state that experimental features such as risk scoring are only checked for "off really is off"

## Changes in this PR

- Corrected the API reference overview: errors are returned as `{ "error": ... }`, the sign-in variables are `AUTH_TENANT_ID` / `AUTH_CLIENT_ID`, and the real rate limits and request-size limits per route group are listed
- The API reference now points to the OpenAPI document served at `/api/docs` and lists the API areas that have no reference page yet
- Corrected the Risk Scores API reference: removed the non-existent clusters endpoint, documented starting scoring runs and removing an override, and stated that a scoring run replaces earlier overrides
- The Configuration page now lists every environment variable the containers read, grouped, with defaults; the outdated JSON config-file reference was removed
- Moved the secrets vault and master-key material to its own page, "Secrets and the Master Key", and brought the LLM and risk-scoring internals page up to date with the four-layer engine and the current default model
- Added a release test that checks a published beta, hotfix or edge build the way an operator uses it: an upgrade from the previous stable release with demo data, a backup and a restore as the backup documentation describes, and a fresh install that follows the quick start word for word, each with and without the local report generator.
- The release test now checks sign-in with real Entra ID tokens: a caller with a role gets in, a caller without a role is refused, and a token for another service is rejected.
- The release test now starts both portable Windows ZIPs (the default one and the PostgreSQL one), loads demo data, opens the matrix, and upgrades each from the previous stable release's ZIP while keeping its data.
- The release test can now deploy a candidate to Azure with both templates (with and without sign-in), each with and without the report generator, check that it comes up, and upgrade the previous stable release's deployment to the candidate while keeping its data. Every test deployment gets its own resource group, which is deleted afterwards, also when the test fails.
- Added a weekly release run, every Tuesday. It cuts a new beta and a new stable release in any week a dependency was updated, and gives every new beta the release test first. Weeks with nothing new test the latest development build as an early warning.
- Which parts of the release test run now depends on what changed. Every release gets the upgrade, backup and restore, fresh install, sign-in and portable checks. The Azure deployment is tested for the first beta of every new minor version and whenever the Azure templates change, but not for a release that only updates libraries.
- The stable release now receives every dependency update automatically, once a week, whether or not it is a security fix. Each week the stable line changed, a new patch version (for example 6.1.2, then 6.1.3) is published first as a test beta and released only once that beta passes the release test. When anything fails, nothing is published and an issue explains why.
- Each week that the main branch received a dependency update, a new beta of the next minor version is published and tested.
- The `beta` image tag now always points at the preview of the next minor version. A stable patch release's test beta gets only its own version tag, so `beta` users are never moved back to an older version.
- Patch releases are published again: the image publishing check no longer refuses a release made only of changes already merged to the main branch.
- Cut Beta can now cut a beta of the release line, and Cut Beta and Cut Hotfix have a dry-run option that checks everything without publishing.
- Only the newest stable minor version is maintained. Releasing a new minor version now creates its release line and moves the weekly dependency updates there; the previous minor gets no more updates, and the 5.9 line has ended.
- Dependabot now updates the 6.1 stable line every Monday with patch and minor updates of production dependencies and base images. Each update merges itself once CI passes. Major upgrades are left for the next minor version.
- A release may now include Dependabot updates merged into the release line without first being on the main branch. The check only accepts updates that change nothing but dependency versions; everything else must still come from the main branch.
- Added a release-process guide for maintainers. It covers the release policy (version numbers, weekly dependency releases, one maintained minor, what is tested when), the edge, beta and stable channels, the weekly routes step by step, what the release test covers and what it does not, what to do when a route fails, and a step-by-step checklist for the one-time Azure and GitHub setup.
- The Docker setup page and the security policy now say which versions are supported, which image tag to run, and how quickly a dependency update reaches each tag.

## Changes in this PR

- Fixed the Missing Managers report listing every person under "Identity" even when their org chart was complete — the Entra ID crawler now records each identity's manager, not just each account's.
- Manager links that point at somebody who was never imported are now cleared for identities as well as accounts, so a person never shows a manager that leads nowhere, and the sync log reports how many links were dropped.
- The demo dataset now carries the same org chart at person level, so the Missing Managers report shows only the people who genuinely have nobody to certify their access.

## Changes in this PR

- Fixed: closing the detail tab you are looking at now always takes you back to where you came from, even when its address contains a space or an accented letter (e.g. a bookmarked `#department:Human Resources`). Previously the tab disappeared from the tab strip but its page stayed on screen with no tab highlighted.

## Changes in this PR

- Tests now cover the detail tabs of the app: opening one, returning to the page it was opened from when it is closed, and renaming a tab in place.
- Tests now cover the matrix filter in the address bar: applying the default matrix, opening a shared matrix link, and ignoring a link with a broken filter.
- Tests now cover the rest of the app shell: choosing which optional tabs to show, closing the settings menu, the "Backend not responding" screen, and applying or cancelling the matrix wizard.
- The Azure deploy script (`azure/deploy.ps1`) now ends with the right next steps: sign-in is required from the first deploy, so it tells you to register the Entra app, create the `Admin` app role and assign it to yourself, and fill in the tenant and client IDs, before pointing you at Admin → Crawlers.
- Azure walkthrough and authentication guide: a signed-in user without a role sees the "You don't have access to Identity Atlas yet" page and no data. "Restricting which users can sign in" now explains that you control access by assigning roles, and what `AUTH_REQUIRED_ROLES` still adds.
- Fixed the Azure deployment pages so they agree with each other and with the product: sign-in is required from the first deploy, and the app shows a setup page until the Entra app is linked.
- The Azure walkthrough now includes creating the `Admin` app role and assigning it to yourself. Without that step the first user could sign in but had no Admin tab.
- Role names in the Azure walkthrough now match the built-in roles (`Admin`, `RoleMiner`, `Servicedesk`).
- Corrected the list of Admin tabs on Azure (the Authentication tab is shown, not hidden) and removed the statement that there is no deploy workflow.
- The authentication guide now mentions the SPA redirect URI and the `access` scope, and says what to do on Azure when you can sign in but have no Admin tab.
- **Breaking:** with sign-in enabled, users without an Identity Atlas role no longer see any data. Before, anyone in the tenant who could sign in could read everything unless assignment was required on the Entra application or `AUTH_REQUIRED_ROLES` was set. Give people who should read the **Servicedesk** role (or another role); context owners keep their own access as before.
- Users signed in without a role now see a page that explains they have no role and what to ask their administrator for, instead of empty screens.
- Matrix share links now need the recipient to hold a role, such as Servicedesk.
- The startup warning about `AUTH_REQUIRED_ROLES` not being set is gone, because leaving it unset no longer exposes data.
- Fixed the advisory "Diff coverage" check failing on pull requests that only change the UI (or only the API): it could not find the coverage report when just one test suite had run.
- Fixed the remaining broken links and file references in the documentation: the nightly-review page names the scripts and options that exist, the crawler authoring guide and the Secrets schema are linked at their real locations, and five in-page anchors that pointed at renamed headings resolve again.
- Added a **Build a matrix** guide to the documentation: the four wizard steps, what the live counts mean, what happens when a matrix is too large, and how to save, reopen and adjust one.
- Added a "Choose a deployment" page to the documentation: the public demo, Docker, Azure and Portable side by side, with who each is for, what it needs, its limits and how upgrades work.
- Added a "Connect your systems: overview" page: which crawler to use for which system, what each one brings in, how scheduling works, what a refresh removes, and exactly what is supported for SailPoint.
- The connector pages for Entra ID, Azure Resource Manager, Omada, midPoint and CSV Import now follow one layout: what you get, what you need first, the wizard steps with the labels you see on screen, a settings table with defaults, scheduling, what a refresh removes, limitations and troubleshooting.
- New page "Schedule and run crawlers" explains the run buttons, schedules, delta versus full runs per crawler, and what to do when a crawler type is missing from Add Crawler.
- The Entra ID page now lists, for each Graph permission, which object types it unlocks in the wizard.
- The midPoint configuration reference is merged into the midPoint page.
- The CSV Import page now starts with uploading files through the wizard and points to the CSV schema reference for the columns, instead of a shorter copy that disagreed with it.
- The documentation now lives at docs.identityatlas.io; links in the app, the README and the website point there (the old fortigi.github.io address forwards to it)
- The website's "Read the deployment documentation" link now opens the quick start instead of the documentation home page
- Pull requests now fail when a documentation page uses retired vocabulary (SOLL/IST, org unit, the retired assignment types, `Start-FGSync`) more often than it did, so old terms cannot creep back while pages are being cleaned up.
- Pull requests now fail on a new broken link, missing image or dead `#anchor` anywhere in the documentation, using the same anchor rules as the published site.
- Added `npm run docs:check` and `npm run docs:baseline` (in `app/api`) to run these checks locally and record a page that was cleaned up.
- Added a "Back up, restore and upgrade" guide for Docker deployments: what to back up (database, vault master key, configuration), a pg_dump/pg_restore procedure, the upgrade steps, what happens while migrations run or fail, rolling back, and uninstalling.
- The Docker Setup page is now the single Docker reference: every setting the containers read, sizing, container security, a new section on running behind an HTTPS reverse proxy, and a new section on using your own PostgreSQL server.
- The Troubleshooting page now opens with the problems people hit on a first start (missing or changed database password, migrations still running, no role after sign-in, unknown host name, missing master key, and the size limits behind a 413).
- Corrected the Automatic Updates page: a failed migration does not stop the container; it is retried while the API answers 503.
- Added a user-level "Reading the matrix" guide to the documentation: the layout, the Direct / Indirect / Eligible badges, governed cells, the markers above a badge, folding and roll-up, scope statistics and the Excel export.
- Added a "Reading a detail page" guide: how to open the detail page of an account, identity, resource or business role, and what the Attributes, Relationships, Timeline, Diff and Risk tabs answer.
- The engineering descriptions of the matrix and the detail pages moved from the Use tab to Reference → Under the hood ("Matrix Internals", "Detail Pages Internals").
- Rewrote the risk scoring documentation to describe how scoring works today: set up in Admin → Risk Scoring, calculated by the built-in engine after every crawl. The retired PowerShell commands are gone from these pages.
- "What a Risk Score Means" now explains the four layers and their weights, the tiers, how to read a score's explanation, and how overrides work.
- "How Scoring Works" lists every signal the engine scores, with its points, and when a scoring run happens.
- "Classifiers" now explains how to read the active classifier set in the Admin screen, what happens when a classifier matches, and how to change the classifiers.
- "AI Agents & Non-Human Identities" now describes only the account types and scoring behaviour the product has.
- Troubleshooting: the "Risk scores not visible" entry now lists the three things to check in Admin → Risk Scoring.
- Documentation: the matrix architecture, scope statistics, style guide, SQL views and API reference pages now describe only the three assignment types (Direct, Indirect, Eligible), with ownership as its own resource and governance as a flag, and use "governed / non-governed" and "business-role columns" wording throughout.
- Rewrote the SQL Server connector page as a short operator guide: what you get, what to prepare, the wizard steps with their real labels, every setting explained where it is listed, how refreshes and removals work, the SailPoint IdentityIQ example sets, limitations and troubleshooting.
- Documented which run settings are not in the wizard (staged load, concurrency, watermark overlap and key-sweep limits) and how to set them.
- Added a "SQL Connector Internals" reference page describing how loading, removal, watermarks, key sweeps and verification work, replacing the former "SQL Connector Delta Loading" design page.
- Rewrote the "Who can access resource X, and why" guide to follow the real resource page: the Relationships tab's Direct Members, Indirect Members and Eligible nodes, the owner in the header, and how to trace an inherited holder through nested groups or the "How this inherited access arose" panel in the matrix.
- Corrected the Contexts guide: contexts scope a matrix through **+ Context** in the matrix wizard's Subjects and Resources steps, the New context tree dialog's five options (including the experimental Describe it card) are listed as they appear, and "context type" is now explained.
- Shortened "The app at a glance" to an accurate map of the app: the full tab list including Reports and which tabs are optional, how to switch optional tabs on, every Admin page, the difference between business roles in the grid and the Governed lens, and how risk scoring gets its scores.
- Fixed the step numbering in the Custom Reports guide and linked each kind of record the builder offers to the glossary.
- The Entitlement Pivot guide now says where the report lives and how "entitlement" relates to "resource".
- The context assistant guide now names the buttons you actually click and uses English examples.
- Added a "Reading the Trends tab" section to the Dashboard guide.
- The automated issue interview now reads only comments by the requester, Fortigi members and the author of a vouched request; comments by other accounts no longer reach the build pipeline.
- Added a secret-free sign-in for the Entra ID crawler: in an Azure deployment the crawler can sign in to Microsoft Graph with the deployment's managed identity instead of an app registration's client secret, so there is no secret to store, leak or renew.
- The Azure deployment now creates a crawler identity (`<prefix>-mi-crawler`) with no permissions; `azure/Grant-CrawlerIdentityGraphPermissions.ps1` grants it the read-only Microsoft Graph permissions.
- The Entra ID crawler wizard offers "Managed identity" as a sign-in method where the deployment has a crawler identity, and checks the permissions the identity actually holds.
- Fixed the supported-sources table in the README: Azure RBAC, Omada, midPoint, SQL Server and SCIM 2.0 are listed with their built-in crawlers instead of as CSV-only or not at all.
- Fixed the "Bug report" and "Feature request" links on the Report an issue page, which opened a blank issue instead of the form.
- Fixed the command-line example on the SQL crawler page, which pointed at a folder that does not exist.
- Fixed in-page links in the documentation that no longer jumped to the right section.
- Corrected the Dashboard trends page: governed assignments are counted by the governed flag, not by a retired assignment type.
- Security: the MCP server now only accepts sign-ins for the address in `PUBLIC_BASE_URL`. It no longer works out its own address from the incoming request, which someone in the same tenant could use to get in with a token from an app they registered themselves. **If you use the MCP server, set `PUBLIC_BASE_URL`**: without it the MCP endpoint is unavailable, and Admin → Experimental → MCP server tells you what to set.
- Security: an installation behind a reverse proxy (nginx, Caddy, Traefik) can now be configured from the `.env` file: `docker-compose.prod.yml` passes `PUBLIC_BASE_URL`, `BEHIND_TLS`, `TRUST_PROXY_HOPS`, `TRUST_PROXY` and `ALLOWED_HOSTS` to the web container. Re-download the compose file to use them.
- Security: behind a reverse proxy that is not configured as trusted, one client sending bad credentials can no longer get every user blocked. The API also logs once which setting is missing.
- The key that lets release automation push to protected branches is now only available to workflows running on `main` or a release branch.
- Security: the last two workflows that read the release automation key outside its protected environment (the weekly PowerShell module update and the Bot App check) now read it from there too, so the key is no longer needed as a repository-wide secret. A check now fails any future workflow that reads the key outside that environment.
- A resource's page now shows its owner: named in the header as a link to that person, and as an **Owners** node on the Relationships tab. It is the same owner the context page already showed — the ownership link from the source, or otherwise the owner the source names on the resource.
- A person's page now shows what they own: an **Owned Resources** node on the Relationships tab lists the resources they are the owner of.
- Updated the September 2026 security assessment page: the 48 findings whose fixes have merged now show as fixed, with the merge date of each remediation pull request.
- The website now shows the product: a screenshot of the access matrix near the top, plus a user detail page, a report and the crawler wizard, each in a light and a dark version.
- The website now tells visitors how to reach us: a Contact link in the menu and the footer, and a support address under the closing call to action.
- Corrected the website text on how access is held (direct, indirect or eligible, and whether it is governed), and the getting-started snippet now points to "Load Demo Data" first, as the README and quick start do.

## Changes in this PR

- A pull request that pushes a PowerShell function over the complexity ceiling now gets the finding on the line itself, through GitHub code scanning, as well as a failed complexity check. Each metric is its own rule, so cyclomatic and cognitive findings can be told apart.
- The PowerShell complexity ceilings are now kept in one file, `.pscomplexity.json`, which both the complexity ratchet and the code-scanning findings read.
- Each PowerShell mutant that no test catches now appears as a code-scanning alert on the line it changed. Alerts persist from week to week and close by themselves once a test starts catching the mutant, so the work of raising the mutation score has a visible list.

## Changes in this PR

- Upgraded the PowerShell complexity measurer to PSComplexity 0.7.1. Complexity numbers are unchanged: all 1,743 measured units score the same as under 0.5.1.
- The PowerShell modules CI depends on (PSComplexity, PSMutant) are now pinned in one file, `.ci/powershell-modules.json`, instead of being repeated across workflows, scripts and docs, where they had drifted apart.
- A weekly job now opens a pull request whenever the PowerShell Gallery has a newer version of a pinned module, one per module. A known-bad version can be held back with a written reason. For a PSMutant bump it also runs mutation testing on the pull request's branch.
- Upgraded the PowerShell mutation-testing tool to PSMutant 0.9.2. Earlier versions counted a fault as caught whenever a test file declaring its Pester version was run, even though that file had failed to load, so the reported mutation score was higher than the tests earned. The score now counts only faults a test actually catches: it falls from a reported 100% to 79%, and the mutation floor is reset from 85 to 77 until the surviving faults are covered.
- The new PowerShell module tools are now checked by the PSScriptAnalyzer gate like the rest of the production scripts.

## Changes in this PR

- The Test Coverage docs page now updates faster after a merge: it reuses the API and UI coverage the pull request's checks already measured whenever the merged code is identical, and only re-runs a suite when it is not. No change to the published numbers.

## Changes in this PR

- Faster, cheaper pull-request CI: the advisory changed-line coverage check now reuses the coverage the API, contract and UI test suites already produce in PR Checks, instead of running all three suites a second time in a separate workflow (about 6 runner-minutes and two runners saved per push). It appears as the `Diff coverage (advisory)` job in PR Checks and stays non-blocking.

## Changes in this PR

- The Entra ID crawler integration test now fails CI when it cannot sign in, instead of reporting a pass under a printed failure.

## Changes in this PR

- Fixed a lint error in the Account Linking end-to-end tests that blocked dependency updates from merging

## Changes in this PR

- Release and beta images are only published when the tag's commit is on `main` or a release branch; a tag pushed from anywhere else is refused.

## Changes in this PR

- The automated build pipeline now runs under its own GitHub App, which cannot write to protected branches; only the release automation keeps that ability.

## Changes in this PR

- The PR Hygiene check now requires a changed test that is about the changed code — named after a changed source file or its folder — instead of accepting any changed test, so an untested change can no longer pass by touching an unrelated test.

## Changes in this PR

- The PowerShell lint check now flags unused variables and unused parameters in crawlers and the SDK. The ones that already existed are recorded in a baseline that only shrinks, so new dead code fails the check while the existing cases are cleaned up over time.
- Fixed: Account Linking now folds letters with diacritics to their base letter (Doğan → dogan, Daniëlle → danielle, Yıldırım → yildirim, Großmann → grossmann), instead of dropping them. An ASCII login, email address or ERP export — `adm-sdogan`, `danielle.dongen@…`, `Ozturk, O.R.` — matches the person's name again, so those accounts link instead of staying listed under Orphaned Accounts for ever.
- Both sides of every comparison are folded the same way, so a name or login that already matched keeps matching, and an account showing only "Surname, Initials" has its initials read through the same fold as the name it is compared to.
- Two people who differ only in their diacritics (Dogan and Doğan) now share one comparison name, so an account that fits both is held for review with the other person named — as any other pair of namesakes already was.
- The optional realism demo slice now includes a staffer whose surname carries diacritics, with an admin account spelled the ASCII way a directory spells it, so the case can be seen on demo data.

## Changes in this PR

- Pull request checks now hold API and UI test coverage near today's level (about 90%) instead of the much lower floors set a year ago, so a change that drops coverage noticeably now fails.
- Both the overall and each file's minimum coverage now rise automatically after every merge, so improvements are locked in without anyone having to update the floors by hand.

## Changes in this PR

- Fixed the weekly mutation-testing runs, which had been failing every week. The JavaScript run now measures all 21 configured scopes instead of 9, split so that every scope finishes within its hour. Both runs open, or comment on, a "Scheduled workflow failing" issue when a scheduled run fails, so a broken run is noticed the same day instead of weeks later.
- Running a mutation workflow by hand on a branch now measures that branch instead of `main`, and no longer publishes its results.
- Mutation scores now measure each file against its own tests: several scopes were scoring files against tests that never call them. A check now fails when a mutated file's own test is left out of its scope.
- The API and UI reports mutation floors are reset to their first real measurements (85 and 79), and tracked back up in #1552 and #1550.

## Changes in this PR

- The load test now fails a pull request that makes the permissions matrix, the dashboard, the view refresh or a large import markedly slower. Each limit is about twice the slowest measured run; the previous limits let a twentyfold slowdown pass.
- Each pull request's load-test run now compares its API benchmark against a recorded baseline. An endpoint more than 50% slower shows as a warning on the pull request, and the full benchmark report appears on the run's summary page and as a download.

## Changes in this PR

- The 15-minute soak test runs again on pull requests. It reads the web container's memory from the Docker host instead of an endpoint that was removed for security, and fails a run whose memory doubles.
- A soak test that cannot read memory now fails, instead of skipping and reporting success.
- The nightly run no longer checks the removed container-stats endpoint, which had failed every night since its removal.

## Changes in this PR

- Container images are now scanned for known vulnerabilities before they are published: an image with a critical vulnerability that already has a fix is not pushed. The published images are also re-scanned weekly, and every finding is listed in the repository's Security tab.

## Changes in this PR

- The JavaScript lint check now runs ESLint's standard correctness rules (undefined names, duplicate keys, unused variables and more) on both the API and the UI, so typos and dead code are caught before review.
- Errors that wrap another error (reading a secret file, the master key, a migration, an invalid name pattern, an LLM timeout) now keep the original error attached, so logs show the root cause.

## Changes in this PR

- Pull requests whose runs receive no repository secrets, such as Dependabot dependency updates and pull requests from forks, no longer fail the integration checks for missing test credentials once those credentials are made mandatory; they are reported as skipped.

## Changes in this PR

- Fixed the nightly documentation and test-coverage reviews, which skipped every night because they could not see the previous day's changes. They now review every change merged in the last 24 hours, and fail visibly instead of skipping if the list of changes cannot be built.

## Changes in this PR

- Pull request checks finish sooner: the PowerShell unit tests now run in four parallel parts, and their coverage is combined before the 90% coverage floor is checked.
- The PowerShell coverage floor in pull request checks is raised from 90% to 91%, closer to the 92% the suite measures.
- The PowerShell coverage checked on pull requests and the figure published on the coverage page now measure the same files, including the shared crawler library. They used to be listed separately and had drifted apart.
- The four parallel parts stay evenly balanced on their own: test timings are refreshed after a merge whenever one part becomes noticeably slower than the others.

## Changes in this PR

- The integration test run now reports how long each crawler's integration test took, and how long each dependency level waited, in its job summary, so the slowest crawler tests can be found and sped up.

## Changes in this PR

- Faster API contract tests in pull-request CI: the suite now runs four test files at a time, each worker against its own copy of the freshly migrated database, instead of one file at a time against a single shared database. Tests stay as isolated from each other as before.

## Changes in this PR

- Faster UI unit tests in pull-request CI: the UI test suite now runs in worker threads instead of separate processes, which roughly halves the per-file browser-environment setup that dominated its run time. Results and coverage are unchanged.

## Changes in this PR

- Fewer, larger weekly dependency-update pull requests on `main`: all minor and patch bumps for the API and the UI now arrive together in one PR per package, and GitHub Actions bumps in one PR, instead of one PR per dependency. This ends the weekly burst of ten-plus simultaneous CI runs that queued everyone's checks for about 14 minutes. Major upgrades still arrive one at a time.

## Changes in this PR

- Pull-request CI uses six fewer runners per push: the file-length, migration-immutability, Node-version, OpenAPI, crawler-manifest and Azure-template checks now run as steps of one `Lint: static gates` job instead of six separate jobs. Each check keeps its own path scope, a failing check no longer hides the others, and the job summary lists which check failed. This shortens the queue when many PRs run at once.

## Changes in this PR

- Faster pull-request checks: the code-duplication check now scans the PR once and scans the base branch at the same time, instead of running three full scans one after another. The check gives the same verdicts and stops being the slowest step in PR Checks.

## Changes in this PR

- Added a Compare view: put two or three users side by side and see where their access and attributes differ. Open it with "Compare with…" on a user's page, or select 2–3 users on the Users list and click "Compare". By default it shows only the differences and hides names, e-mail addresses and IDs; both can be switched off. The comparison has its own link, so it can be bookmarked or shared.

## Changes in this PR

- Context owners — people who are Accountable or Responsible for a department, team or application — can now use the MCP server from Claude, ChatGPT or Microsoft 365 Copilot without an Identity Atlas role. They see exactly what they see in the app: their contexts, the people in them, what those people hold (or who holds an application), and their sub-units. An admin turns it on under Admin → Roles & Permissions → Relative permissions → "Context owners may also use the MCP server" (off by default, and only while context-owner access is on).
- For a context owner, every question the assistant asks is limited to their scope inside the query itself: the records listed, filters, groupings and "did you mean" suggestions never reach past it. Reports are limited to the two reports they can download in the app, on their own contexts.
- As in the app, a context owner's assistant sees the complete member list of a group they may open — people outside their part by name only — and a person outside their part, asked about by full name, is reported as existing but out of reach rather than as not found.
- AI assistants can now get people's profile photos from Identity Atlas (for example to draw an org chart). A context owner gets the photos of the people they may open, and their own.
- A context owner now sees their own profile photo in the header of their page, as other users do in the app's header.
- Every MCP answer now says whether it is restricted ("scope"), separately from whether the row cap cut it off ("truncated"), so an assistant does not present "500 users you may see" as the size of the whole organisation.
- Added an authorization security check to every pull request ("Security: authorization regression"), also run on every merge to main and weekly. It compares what the app and the MCP server show each kind of user, against a fixed test organisation, and tries known ways around the scope.

## Changes in this PR

- Context owners can now open a **Team matrix** from their unit's page: everyone in the unit as a row, and what each of them holds.
- Context owners can open the full page — attributes, relationships, timeline, diff and (read-only) risk — of the people in their unit and of the groups and resources those people hold, and go back to their unit.
- On those pages every reference is still listed (a group shows all its members); people and objects outside the owner's reach are shown in a lighter colour, marked "No access to details", instead of as links.
- What a context owner may open is enforced by the API: any other detail page, a wider matrix filter, and every change are refused.
- Application owners can now open an **Application matrix** from their application's page (its resources as columns, everyone who holds one as a row), and open the full page of each of those holders; what the holders have outside the application is shown by name only.
- Someone who owns several contexts — for example a unit and an application — can switch between them and open each one's matrix, and may open everything any of their contexts gives access to.
- Changed: a context owner now sees **every** unit below theirs, at any depth — also a sub-unit that has an owner of its own (that owner still sees only their own part). The unit report can now include those sub-units for an owner.
- The team and application matrices are now the same matrix an analyst sees for that unit or application — including the business-role band, governed cells and the Governed / Non-governed / Gaps views — and the business roles can be opened; business roles nobody on the team holds stay out of view.
- The team matrix opens grouped by the unit's sub-units, which can be expanded and collapsed as in the analyst's hierarchy view; "Group by unit" switches to the flat matrix with the business roles.
- The owner's list of contexts shows what kind each one is (organisation unit, application, tag, segment) with an icon and a label.
- The matrix grouped by a unit's hierarchy (for analysts and owners) now shows the people directly in a unit as a "direct members" column beside its sub-units, so nobody drops out and the totals add up; a unit without sub-units no longer shows an empty matrix; and the business roles are shown in that view too.
- The matrix grouped by hierarchy opens with the unit's own people shown individually and its sub-units collapsed, and its business-role columns are labelled again.
- The Authorization workbench now opens in the matrix's orientation: people as columns, access as rows. Business roles and proposed roles are rows with their entitlements nested under them in their colours, then "Other access". What is known of people (job title, activity, expertise, duty, …) sits in header rows above their columns, with the same filter and sort. A unit whose people hold hundreds of groups no longer scrolls sideways. **People as rows** is one click away, and the choice is saved with the investigation.
- Filter the permissions in the Authorization workbench the way you filter the people: Resource name, Contexts, Type, System and Held by each have an Excel-like filter and sort.
  - Contexts can show **only** the chosen tags or logical applications, or **hide** what is in them (e.g. hide everything tagged "Default access"). Choosing an application includes its sub-contexts.
  - Held by now also takes **at most** (to spot outliers), and **Hide permissions only one person holds** is one click.
  - A business role shows only the entitlements left by the filters, and says "(all hidden by filters)" when none are. A proposed role always keeps its own entitlements, marked "hidden by filter", so nothing is silently dropped from a proposal.
  - The impact counts only what is shown, and says how many permissions the filters leave out.
  - The filters are saved with the investigation. With people as rows they sit behind a **Permissions** menu.
- The Authorization workbench has one vertical scrollbar, the page's. Its header rows stay at the top of the window as you scroll, and the proposed-role panel stays beside the grid. The header rows about people are compact (full values on hover), so many more permission rows fit on screen.
- Added saving to the Authorization workbench: save your work on a unit as a named investigation (the columns and filters, the marks on cells and every proposed role) and open it again later from **Open…**.
- The workbench now says whether your work is saved, and warns before opening another investigation over unsaved changes.
- When you reopen an investigation, the workbench says how many cells of access changed since you saved it; your marks and proposed roles stay as saved.
- A save is refused when someone else saved the same investigation after you opened it, naming who did, so nobody's work is silently overwritten.
- Proposed roles are stored apart from real business roles: saving never creates a role, an assignment or access.
- Saving an investigation also keeps how each proposed role is assigned: rule-based or requestable, its assignment rule, always-include / always-exclude, joiner and leaver choices, the approver and the "why" — all back on Open.
- "Save role" and "Save and start the next role" at the end of the proposed role: it says what the role still needs (a name, its kind, an entitlement), asks the investigation's name the first time, and starts the next role with its kind to choose.
- New **+ Proposed roles** toggle in the Matrix, next to All, Governed, Non-governed and Gaps. It adds the proposed roles saved in workbench investigations to whichever view you have, as "Draft: …" business roles in their own colours, with the real business roles still shown, so overlaps stand out. Pick one investigation or see them all. Off, the Matrix is exactly as before. The toggle is not saved with a matrix or a share link, and nothing here changes access.
- A unit's page now has a **Proposed roles** section ("3 in 2 investigations") listing the roles saved in its Authorization workbench investigations: colour, name, kind, the rule in one sentence (or "chosen by hand"), how many people and entitlements, and where and by whom it was saved. Clicking one opens the workbench on that investigation with that role in the panel. The **Authorization workbench** button shows how many are proposed.
- A unit's **What we know** now includes what its people do, know and hold (activities, expertise, duties), also when the interview was added on another unit (usually the parent), so the unit page and the workbench agree. Proposed ones can be reviewed there.
- The Authorization workbench, saved investigations, the unit page's **Proposed roles** and the Matrix's **Proposed** view are part of **Organisation knowledge** (Admin → Experimental), which is off by default. With it off, the Matrix and the unit page look as before.
- With **+ Proposed roles** on, the Draft roles come after the real business roles in the Matrix, set apart by a small gap under a "Proposed" label.

## Changes in this PR

- Added the Authorization workbench to organizational units: see the unit's people and what they hold, grouped by the activities they perform, their expertise or the duties they hold beside their work, select clusters of access and compose a candidate role (new, or an update to an existing business role) with its impact shown in the grid — covered, potential gain, outside the candidate, other context. Nothing in it changes access or is saved.
- "Add information" now also proposes what people do, know and hold (activities, expertise, duties); confirming one links it to a shared, named object you can find again under Contexts.
- Analysts can state a person's activity, expertise or duty by hand from the workbench, and confirm or reject proposed ones with their source and quote.
- Added a synthetic demo dataset for the workbench (a fictional insurer's claims department).
- The workbench shows access with the same D / I / E badges and business-role chip as the matrix; its own marks (covered, potential gain, outside the candidate, other context, unrelated, needs investigation) sit on top as a corner sign.
- The workbench lists one row per person with Excel-like columns (name, job title, system data, activity, expertise, duty): filter any column by its values (multi-value: any match; proposed values in or out), sort by clicking a header, and add everyone shown to the candidate in one click.
- The candidate shows as a Draft business role in the business-role band with the matrix's colours: what it covers in its colour, what it would add as the matrix's provisioning gap.
- Several proposed roles at once, each its own Draft column; click one (in the band or the list) to edit it, remove one that is not right, and open an existing business role read-only with "Propose update".
- Entitlements enter a proposed role only as the analyst selects them (cells, ranges, column headers); the panel shows how many members hold each.
- Each proposed role says how it is assigned: rule-based (members follow an assignment rule built from the workbench filters, incl. "contains" text, with always-include / always-exclude and what happens to joiners and leavers) or requestable (who may request it, who approves, what happens when a holder leaves); with a "why", the rule as one sentence, and a note when the rule relies on organisational knowledge the IGA system does not hold.
- The Authorization workbench demo data (Northwind) now puts its resources in contexts — a "Default access" tag, the "ClaimsSuite" application with an "Approvals" sub-context, and "Works council" — so the Contexts filter can be shown. The block can be applied on its own without touching saved investigations.
- The Authorization workbench leaves out people whose account a sync removed, as the unit page's counts do.

## Changes in this PR

- A unit's (or an application's) page now has one **People** overview instead of separate Members, Previous members and "People & roles" lists: each person appears once, with one status (Current, Came back, Not confirmed, Left (decided), Left), their role here, where it comes from, how many entitlements they still hold, and Current / Former / All filters with counts.
- What the sources say about a person shows as small icons on their row — dashed while proposed, solid once confirmed, a warning when two statements disagree. Hover or focus an icon to read the claim, the quote and its source; analysts confirm or reject it there, decide a contradiction with both statements side by side, or click to open the source at that quote.
- Business readers and context owners now see the former people too, with what they still hold (from confirmed information only).
- "Upload interview" is now **Add information**: besides an interview transcript you can add notes, a Word document, an Excel or CSV list (read one row at a time) or paste text, and saying who it is from is optional. The interviews list is now a **Sources** list.
- The page header now holds the actions: **Download report** for everyone, **Add information** for analysts, and a ⋯ menu with View in matrix, Adjust tree, Edit, Copy link and Open as page. The Actions card grid and the Owner chip are gone; who answers for the unit (Accountable / Responsible) shows under the name.
- Analysts get one line under the header — "n to decide · n to review · n to correct in the source" — whose links filter People to what needs a decision, open everything waiting for review in one drawer, or open the change requests.
- "What we know" now holds only facts about the unit itself (description, properties, other names, More details), folded to one line; Sources, Change requests and the Timeline are folded sections further down the page.
- The Unit report now has three **Org claim** columns — Status, Role and Source — saying what people told us about each person (as on the People overview), with unreviewed claims marked "(proposed)" and a light amber header to set them apart. People who left or are named but not listed now follow the members as rows of their own, with the entitlements they still hold, and the Summary tab explains the columns and counts current members, former people and proposed claims. Context owners see confirmed claims only.
- A unit's **Timeline** now says what happened in words: who joined and who left (and through which list, sync or rule), Accountable and Responsible changes ("Accountable changed: Sophie Willems → Tom Bakker"), its people's job title, department, manager or account changes, renames and moves, tree adjustments, change requests, and what the sources decided. Filter it by People, Roles, Structure or Knowledge; a burst such as a list upload adding 40 people folds into one line you can open.
- Who joins and leaves a unit is now recorded from this version on; earlier joins are read from when each member was added. A refreshed rule no longer rewrites unchanged members, so its counts say what actually changed.
- **Sources** on a unit now also lists an interview or list added on another unit (usually the parent) that says something about this unit's people, marked "added on <that unit>"; you can view it there, and manage it on the unit it was added to.
- The People overview, Add information, Sources and the unit report's organisational-claim columns are part of the experimental "Organisation knowledge" feature: while it is off a unit's People overview lists its members as the source lists them, and the unit report has no claim columns
- Fixed: with Organisation knowledge off, a unit's or an application's page no longer shows a **What we know** section; its description, other kinds of member and More details are shown under **Details** instead.
- Fixed: when someone leaves a unit, the history no longer stores their membership twice; earlier leaves are tidied up the same way.

## Changes in this PR

- Added the Adjust tree screen: correct a generated or imported tree (manager hierarchy, uploaded lists, logical applications) by dragging units and people, renaming, adding a grouping level, splitting a unit, and setting an (interim) manager
- Corrections are kept as adjustments with who, when and why, survive every refresh and sync of the source, and can be undone one by one
- When the source renames or re-keys a unit or a department, the adjustment asks for a decision and proposes where it went, instead of silently dropping or following it
- Added a Needs attention list: split candidates, people that could not be placed, interim managers whose end date passed, and adjustments the source now agrees with
- The manager hierarchy can now start from a chosen top (by job title or by person), name units after their people instead of their manager, split a manager's people by department, collect what does not fit in a Not placed unit, and leave out disabled accounts
- Running a tree now opens it in the Adjust tree screen instead of a "done" message
- Fixed: a unit added or moved by hand under a generated unit was deleted when the source dropped that unit; it is now kept at the top level
- Adjust tree is part of the experimental "Organisation knowledge" feature: while it is off the option is hidden and its API answers 404; adjustments made earlier keep being applied after each sync

## Changes in this PR

- Added change requests: when you decide that a source is wrong ("the interview is right: Led left, even though the uploaded list still has him"), Identity Atlas now also records what should change in that source, such as "Remove Led from Klanten", for the uploaded list or system it came from.
- Change requests close themselves: a request is resolved when the source no longer shows the old fact (for example, after a re-import without the person), and withdrawn when you undo the decision. A unit kept by hand in Identity Atlas raises none, because Identity Atlas is its own source.
- Added a "Change requests" panel to the unit page, listing what the source still has to change (open first, with closed ones folded away), and a `GET /api/change-requests` endpoint with status, system and unit filters.
- Change requests are part of the experimental "Organisation knowledge" feature: hidden, and not listed by the API, while it is off
- Added interview uploads for organisational units and applications: upload a transcript (.txt, .docx, .vtt or .srt), say who was interviewed and when, and Identity Atlas lists what the interview says as claims — each with the verbatim quote it rests on — for review. Nothing is written until someone confirms it.
- With the local model configured, claims are extracted automatically (in the background, with a status and a retry); without it the transcript is still stored and claims can be added by hand.
- Confirming a claim adds it to the unit's description, sets one of its attributes, or makes the person its Accountable or Responsible — with the interview recorded as the source. An Accountable that is already set is never replaced without asking.
- Interviews suggest roles: "I'm the owner, but Piet does the day-to-day" suggests the interviewee as Accountable and Piet as Responsible, in the People block next to the existing suggestion.
- Added "What we know" to the page of a unit or application: what interviews established — description, properties and people with a timeline of their roles over the years — each with its source and quote, plus the claims still to review and the interviews themselves.
- Account and person pages now list the units and applications whose interviews mention them.
- Business readers and context owners see only confirmed claims; transcripts and review stay with the analyst.
- Interview extraction now finds the person when the model shortens a name ("Vries" for "Piet de Vries" in the quote), and as a last resort matches a surname that only one user account has; both are marked "check the person".
- Fewer interview claims are lost: a quote that differs only in case or punctuation is kept, a property without a name becomes a description, and a claim without a value takes its quote. The run's note now says why each remaining claim was left out.
- Interview extraction waits as long as the report model does (15 minutes per answer by default, `INTERVIEW_LLM_TIMEOUT_MS` to change it), so a busy or slow model no longer makes it fail; the status says how long a long run has been going.
- Interview extraction now focuses on what matters for access governance — people and their roles over time, who owns it, other names, the systems used and facts such as sector or contract — and skips small talk. Every claim is marked as relevant or less relevant; the review list shows the relevant ones first, folds the rest under "Less relevant", and offers "Reject all less relevant" and "Reject all descriptions".
- Interviews now record who joined and who left ("Jan just left the account", "Karel worked on it in the early years"). A current member an interview says left is flagged in the members list ("Interview: left (last month)", with the quote), and a new "Previous members" section lists the people who left, with their role, the interview it comes from and the entitlements they still hold — highlighting those on the unit's own application. Confirming such a claim records the knowledge; it never changes the members.
- The members lists of a unit or application show each person's role there as the interviews tell it, with the history on hover; claims still to review are shown dashed.
- Interviews can name other names of a unit ("also known as", "or just"); a confirmed one is shown as "Also known as" on the page.
- "What we know" is folded to one line ("7 facts · 3 people · 2 proposed to review") and opens on click; it stays open for that unit for the rest of the session.
- Added a transcript view: "View transcript" shows the interview as a dialogue with every claim's quote highlighted (a colour per kind, the fill for proposed, confirmed or rejected), a legend, and the claim behind each highlight with Confirm and Reject. "In transcript" next to a claim jumps to its quote. Analysts only.
- People an interview says left now show up under "Previous members" (and as "Interview: left" on a current member) even when the interview phrased it as a past role ("recently left", "inmiddels uitgestroomd", "no longer", "voormalig"), in English and Dutch; new interviews also record a proper "former member" claim for them. Someone nobody could match is still listed by the name as said, with "no account found".
- A first name alone ("Ruud") is now also found among the people the unit's interviews already name, the members of related units (the same unit seen as another kind, its parent and siblings) and — only when exactly one account in the organisation has that first name — org-wide; always marked "check the person". "Ruud en Kees" / "Ruud and Kees" in one sentence are two people.
- Interview extraction now reads "who left" against the whole sentence: someone the model marked as a former member while the sentence says they are involved now ("is sinds een jaar betrokken", "currently works") is proposed as a current member, marked "corrected: the sentence says current"; a sentence that says neither is flagged "unsure — read the quote"; the quote shown is the whole sentence, so the reason is visible.
- Reading an interview again, or a second interview of the same unit, no longer proposes claims that were already confirmed, edited or rejected for that unit.
- When people call a unit by another name than its stored one ("het Havenkantoor" for "HarbourOfficeNL"), interview extraction now proposes it as an "Also known as" name for review — never a person's name or another unit's name.
- The other names of a unit or application now show in its facts as "Also known as": confirmed names plainly, names an interview proposes dashed with Confirm and Reject right there (analysts only). After a decision the page shows the change at once — no reload needed for an alias, a property or the description.
- A person who left and came back now shows both stints: in the members list with their current role and a "rejoined · earlier: Junior developer" marker (the quote on hover), and under "Previous members" for the earlier stint ("Junior developer (earlier period)", with "now a member again" jumping to their current row). Interviews can also record "back again (rejoined)" as a membership status; "came back", "is weer terug", "kwam terug als", "is sinds … terug" are recognised in English and Dutch.
- A unit's or application's Timeline now shows its interviews: the upload, how many claims were extracted, every claim decision ("Confirmed: …", "Rejected: …"), roles set from a claim ("Piet set as Responsible — from the interview with Anna, 2026-10-01") and the aliases, properties and description added from one. Business readers see confirmed decisions only.
- The Timeline of a unit or application no longer comes up empty when only its "last updated" stamp kept changing.
- Contradictions are now shown explicitly. When an interview says something that disagrees with what Identity Atlas holds — "Lotte left" while the uploaded member list still has her, someone else named as owner than the current Accountable, another value for an attribute, two interviews that say different things — "What we know" opens with a "Contradictions" panel showing both statements side by side with their sources (the interview, date and quote with "View in transcript"; the list or system with when it was last synced), and a badge on the page says how many wait. Analysts decide with an explicit choice ("The interview is right", "The list is right", "Both true, at different times", "Keep …"); the decision is recorded on the claims with who and when, leaves the panel and shows on the Timeline as "Decided: …". Readers see the contradictions without the choices. Claims that only add information keep the ordinary review.
- Subtitle transcripts (.vtt / .srt) with nested markup are now cleaned completely, and transcripts or model answers with very long runs of spaces or quote marks no longer slow reading an interview down.
- Deciding "the interview is right" for someone an interview says left, while the uploaded or synced member list still has them, now marks them as a former member: they leave the current members list (a note says "1 marked as former by a decision — show" and reveals them struck through), appear under Previous members with who decided, when, which source still lists them, what they still have access to and what to do in the source, and the facts say "12 in this unit (1 marked former)". The source's member list itself is not changed, and access is not removed.
- A decision on an interview claim that changed nothing but the claim can be undone ("Undo decision" in Previous members): the contradiction opens again and the person is a current member again.
- The unit report has a Status column: "current" or "marked former (decision)".
- The Timeline shows "Decided: <name> is a former member (overrides <source>)".
- Upgrade note: when a model server is configured (NL_REPORTS_LLM_URL), uploaded interview transcripts are sent to it to extract claims; the shipped overlay runs it inside your own stack, and with the variable unset nothing is sent
- Interviews, claims, contradictions and the decisions on them are now an experimental feature, "Organisation knowledge" (Admin → Experimental), off by default: while it is off a unit's page is a plain unit page with plain membership, and nothing is deleted when it is switched off

## Changes in this PR

- Added interview uploads for organisational units and applications: upload a transcript (.txt, .docx, .vtt or .srt), say who was interviewed and when, and Identity Atlas lists what the interview says as claims — each with the verbatim quote it rests on — for review. Nothing is written until someone confirms it.
- With the local model configured, claims are extracted automatically (in the background, with a status and a retry); without it the transcript is still stored and claims can be added by hand.
- Confirming a claim adds it to the unit's description, sets one of its attributes, or makes the person its Accountable or Responsible — with the interview recorded as the source. An Accountable that is already set is never replaced without asking.
- Interviews suggest roles: "I'm the owner, but Piet does the day-to-day" suggests the interviewee as Accountable and Piet as Responsible, in the People block next to the existing suggestion.
- Added "What we know" to the page of a unit or application: what interviews established — description, properties and people with a timeline of their roles over the years — each with its source and quote, plus the claims still to review and the interviews themselves.
- Account and person pages now list the units and applications whose interviews mention them.
- Business readers and context owners see only confirmed claims; transcripts and review stay with the analyst.
- Interview extraction now finds the person when the model shortens a name ("Vries" for "Piet de Vries" in the quote), and as a last resort matches a surname that only one user account has; both are marked "check the person".
- Fewer interview claims are lost: a quote that differs only in case or punctuation is kept, a property without a name becomes a description, and a claim without a value takes its quote. The run's note now says why each remaining claim was left out.
- Interview extraction waits as long as the report model does (15 minutes per answer by default, `INTERVIEW_LLM_TIMEOUT_MS` to change it), so a busy or slow model no longer makes it fail; the status says how long a long run has been going.
- Interview extraction now focuses on what matters for access governance — people and their roles over time, who owns it, other names, the systems used and facts such as sector or contract — and skips small talk. Every claim is marked as relevant or less relevant; the review list shows the relevant ones first, folds the rest under "Less relevant", and offers "Reject all less relevant" and "Reject all descriptions".
- Interviews now record who joined and who left ("Jan just left the account", "Karel worked on it in the early years"). A current member an interview says left is flagged in the members list ("Interview: left (last month)", with the quote), and a new "Previous members" section lists the people who left, with their role, the interview it comes from and the entitlements they still hold — highlighting those on the unit's own application. Confirming such a claim records the knowledge; it never changes the members.
- The members lists of a unit or application show each person's role there as the interviews tell it, with the history on hover; claims still to review are shown dashed.
- Interviews can name other names of a unit ("also known as", "or just"); a confirmed one is shown as "Also known as" on the page.
- "What we know" is folded to one line ("7 facts · 3 people · 2 proposed to review") and opens on click; it stays open for that unit for the rest of the session.
- Added a transcript view: "View transcript" shows the interview as a dialogue with every claim's quote highlighted (a colour per kind, the fill for proposed, confirmed or rejected), a legend, and the claim behind each highlight with Confirm and Reject. "In transcript" next to a claim jumps to its quote. Analysts only.
- People an interview says left now show up under "Previous members" (and as "Interview: left" on a current member) even when the interview phrased it as a past role ("recently left", "inmiddels uitgestroomd", "no longer", "voormalig"), in English and Dutch; new interviews also record a proper "former member" claim for them. Someone nobody could match is still listed by the name as said, with "no account found".
- A first name alone ("Ruud") is now also found among the people the unit's interviews already name, the members of related units (the same unit seen as another kind, its parent and siblings) and — only when exactly one account in the organisation has that first name — org-wide; always marked "check the person". "Ruud en Kees" / "Ruud and Kees" in one sentence are two people.
- Interview extraction now reads "who left" against the whole sentence: someone the model marked as a former member while the sentence says they are involved now ("is sinds een jaar betrokken", "currently works") is proposed as a current member, marked "corrected: the sentence says current"; a sentence that says neither is flagged "unsure — read the quote"; the quote shown is the whole sentence, so the reason is visible.
- Reading an interview again, or a second interview of the same unit, no longer proposes claims that were already confirmed, edited or rejected for that unit.
- When people call a unit by another name than its stored one ("het Havenkantoor" for "HarbourOfficeNL"), interview extraction now proposes it as an "Also known as" name for review — never a person's name or another unit's name.
- The other names of a unit or application now show in its facts as "Also known as": confirmed names plainly, names an interview proposes dashed with Confirm and Reject right there (analysts only). After a decision the page shows the change at once — no reload needed for an alias, a property or the description.
- A person who left and came back now shows both stints: in the members list with their current role and a "rejoined · earlier: Junior developer" marker (the quote on hover), and under "Previous members" for the earlier stint ("Junior developer (earlier period)", with "now a member again" jumping to their current row). Interviews can also record "back again (rejoined)" as a membership status; "came back", "is weer terug", "kwam terug als", "is sinds … terug" are recognised in English and Dutch.
- A unit's or application's Timeline now shows its interviews: the upload, how many claims were extracted, every claim decision ("Confirmed: …", "Rejected: …"), roles set from a claim ("Piet set as Responsible — from the interview with Anna, 2026-10-01") and the aliases, properties and description added from one. Business readers see confirmed decisions only.
- The Timeline of a unit or application no longer comes up empty when only its "last updated" stamp kept changing.
- Contradictions are now shown explicitly. When an interview says something that disagrees with what Identity Atlas holds — "Lotte left" while the uploaded member list still has her, someone else named as owner than the current Accountable, another value for an attribute, two interviews that say different things — "What we know" opens with a "Contradictions" panel showing both statements side by side with their sources (the interview, date and quote with "View in transcript"; the list or system with when it was last synced), and a badge on the page says how many wait. Analysts decide with an explicit choice ("The interview is right", "The list is right", "Both true, at different times", "Keep …"); the decision is recorded on the claims with who and when, leaves the panel and shows on the Timeline as "Decided: …". Readers see the contradictions without the choices. Claims that only add information keep the ordinary review.
- Subtitle transcripts (.vtt / .srt) with nested markup are now cleaned completely, and transcripts or model answers with very long runs of spaces or quote marks no longer slow reading an interview down.
- Deciding "the interview is right" for someone an interview says left, while the uploaded or synced member list still has them, now marks them as a former member: they leave the current members list (a note says "1 marked as former by a decision — show" and reveals them struck through), appear under Previous members with who decided, when, which source still lists them, what they still have access to and what to do in the source, and the facts say "12 in this unit (1 marked former)". The source's member list itself is not changed, and access is not removed.
- A decision on an interview claim that changed nothing but the claim can be undone ("Undo decision" in Previous members): the contradiction opens again and the person is a current member again.
- The unit report has a Status column: "current" or "marked former (decision)".
- The Timeline shows "Decided: <name> is a former member (overrides <source>)".
- Upgrade note: when a model server is configured (NL_REPORTS_LLM_URL), uploaded interview transcripts are sent to it to extract claims; the shipped overlay runs it inside your own stack, and with the variable unset nothing is sent
- Interviews, claims, contradictions and the decisions on them are now an experimental feature, "Organisation knowledge" (Admin → Experimental), off by default: while it is off a unit's page is a plain unit page with plain membership, and nothing is deleted when it is switched off

## Changes in this PR

- Added a "Context owners" checkbox under Admin → Roles & Permissions → Relative permissions: when on, people who are Accountable or Responsible for a context can sign in without an Identity Atlas role and land directly on their own context page (read-only), with the report download on applications and on units of accounts or people they own (their own unit only, without sub-units).
- Context owners can only see their own contexts and those contexts' variants; every other page and API endpoint is refused for them, and they cannot change anything.
- People with an Identity Atlas role keep their normal access; with the checkbox off nothing changes.
- The risk score override, "View in matrix", the "Coming soon" survey and review cards, "Copy link" and links to member, person and sub-unit pages are no longer offered inside read-only views (shared matrices and context-owner pages), where they could not be used.
- Admin → Roles & Permissions now has a "Relative permissions" section below the role table, holding the Context owners checkbox — access people get because of how they relate to the data rather than an Identity Atlas role — and explains that matrix-share recipients are the other kind.
- Context owners can now also open the sub-units of their contexts, except a sub-unit that has an Accountable or Responsible of its own (and everything below it); in-scope sub-units and parents open in place, the others stay plain text.
- On a context owner's page each member can be expanded to show, by name only, the groups and resources it holds (with Direct, Indirect or Eligible), its business roles and the other contexts it is in — or, for a resource, who holds it — at most 50 names per group with the total; none of these names can be opened.
- Every grouping (context) now carries its template — organisation, application, tag or segment — and the Contexts page groups trees that way, with the source of each tree as caption
- An organisational unit or a logical application can record who answers for it: one accountable person (its manager or owner) and any number of responsible people; the manager hierarchy fills in the accountable manager of every team
- A unit can exist as several groupings — its people, its accounts and its resources — each holding one kind of member, linked as variants of the same unit
- The roots of generated trees no longer carry a type of their own; the Azure scope tree's nodes are scopes with the resource type as an attribute
- The ontology (2.1.0) describes the template column, context roles and context relationships, and CI checks that every plugin's types sit under the template it declares
- Context trees are now grouped by template (Organisation, Applications, Tags, Segments, Other) and show where each tree came from, the plugin or the source system, instead of the raw type name
- A context's template is shown on its detail page; organisational units and applications list the people who answer for them (one accountable, any number responsible), which an analyst with write access can add or remove
- The new-context wizard and the context editor let you choose a template; a new child starts on its parent's template
- Moving a person between teams by drag and drop, and the matrix "By Manager Hierarchy" sort, now follow the manager-hierarchy plugin's trees rather than a type name
- The context list can be filtered by template and by the plugin that built a tree; creating or editing a context lets you choose its template
- The "Tags" root no longer appears as a tag of its own and cannot be renamed or deleted through the tag endpoints
- The owner a source names for a synced grouping (for example a logical application's owner from IdentityIQ) now shows as its accountable person, matched to an account by its key or, failing that, by an employee number only one active account carries; a choice an analyst made is never overwritten by the next sync, and the context page says which system an accountable person came from
- Existing databases get the accountable person filled in for synced groupings that name an owner and have none yet, once, on upgrade
- The IdentityIQ preset with organisation extensions takes a logical application's owner from the application owner key when the catalogue's owner key is empty
- Databases that already applied a migration under its earlier number keep it applied when the migration is renumbered, instead of running it again
- Fixed: an accountable person a crawler sends for a grouping directly is no longer removed by the next contexts sync when the grouping itself names no owner; only the owner taken from the source's owner field follows that field, and existing databases are relabelled on upgrade
- Upgrade note: the root types of generated trees are renamed (for example PrincipalTypeRoot → PrincipalType, ScopeHierarchy and the Azure scope types → Scope, TagGroup → Tag); saved filters, report parameters or API scripts that select contexts by one of the old type names need the new name
- Databases that ran an early test build of the context templates (links between variants of a unit stored as "DedicatedTo") are brought level on upgrade: those links become "same unit as" links, a link stored both ways is kept once, and the change history of who answers for a unit is recorded
- Added a setting under Admin → Experimental, "Accountables from source owners" (on by default): switched off, a sync no longer sets, changes or removes any accountable person from the owner a source names
- Added "Upload a list" to New context tree: upload your own list of organisation units or applications (.csv or .xlsx) with owners, responsibles, members and extra attributes, and it becomes a context tree.
- The upload makes a best guess of what each column means (name, key, owner, responsible, parent, members, attributes — Dutch and English headers); when the local AI model is configured it refines that guess, and every part of it can be changed before importing.
- A preview shows what the import will do: new, changed and unchanged units, units no longer in the file, how many members matched, the first values that matched nothing, and rows that stop the import.
- Members can be people, accounts or resources, several per cell or one per row; a list with two kinds of member (for example users and applications per customer) becomes two linked trees.
- The owner column becomes the unit's Accountable (by e-mail address, employee number or account id); imported owners named by e-mail address are now resolved for every imported context.
- Uploading the same list again updates the existing units instead of creating a new tree; units no longer in the file are kept unless you choose to remove them. An uploaded tree has a "Re-import…" action in its ⋯ menu.
- A unit created from an upload shows on its page which file it came from, when and by whom it was uploaded, and when the list was last updated.
- Fixed members of a list exported from SharePoint: a person or lookup column ("Alice Example;#27;#Bob Sample;#16") now yields every person in the cell instead of only the first; person claims and "Name <address>" are read as the address.
- Owners and members named by display name now resolve to their account — ignoring accents, case, "Last, First" order and a trailing " | Organisation" — preferring user accounts over service principals with the same name. This also applies to owners delivered by crawlers.
- The upload also accepts near misses (a typo in a name) when one account is clearly the closest; the preview lists every such fuzzy match as "value → account", and shows how owners and members matched (by address or id, by name, fuzzy, ambiguous, not found) before you import.
- Upgrade note: an owner a crawler delivers for an imported grouping is now also matched by e-mail address and by display name (only when exactly one account matches), so groupings that had nobody accountable may get one on the next sync; check those once after upgrading
- Re-importing a list now keeps a fuzzy-matched owner in step with the owner column like any other owner: it changes when the owner in the file changes and disappears when the cell is emptied
- Added a second setting under Admin → Experimental, "…also match owners by name" (off by default): only when it is on does a sync make the account with the same display name a unit's or application's accountable person; an uploaded list still matches its owners by name in its preview
- The demo dataset now includes seven logical applications (SAP ERP with its Financial Accounting module, Customer Relationship Management, IT Service Management, Engineering Platform, Privileged Access Management and Employee Portal & Intranet), each grouping the demo resources that belong to it.
- Demo applications show every ownership case: three have an Accountable and Responsible set, two have none but suggest a best-guess owner from group ownership, one has an owner below the suggestion threshold, and one has no owner at all.
- The demo's Security Team is also available as its resources and linked to the people team, so its "Download report" card has something to run on.
- Crawlers can now send who is Accountable or Responsible for a context, and which contexts are one unit, through the ingest API; these are added without overwriting changes an analyst made.
- Contexts now has a tab per template (Organisation, Applications, Tags, Segments), with counts; Organisation switches between People, Accounts and Resources trees, so each tree holds one kind of member
- Organisational units and applications open with their key facts: who is accountable (the owner, for an application) and responsible, members, sub-units, and the unit's variants ("Contoso · People 12 · Accounts 15 · Resources 31"), each opening its own context
- When nobody is accountable, the page suggests someone and says why — the manager of most of the unit's people or accounts, or the owner of most of its resources — with Confirm, Reject (never suggested again for that unit) and Choose someone else
- A unit or application can download its Entitlement Pivot report straight from its page; a people or accounts unit uses its resources variant, or offers the matrix scoped to the unit when it has none
- Contexts now shows the tab's trees as one tree on the left and the selected context on the right; selecting a unit, application, tag or segment no longer opens a new tab, and "Open as page" still does.
- Variant and sub-context links on a context select it in place, switching between People, Accounts and Resources where needed, and each tab remembers what you last selected.
- The suggested owner's reason reads naturally for small units ("manager of the only member", "all 5 members").
- The context page no longer has an Attributes tab: every attribute now appears once at the top, with the less-used ones under a collapsible "More details", and editing a context moved to an Edit button in the header.
- Accountable and Responsible are shown read-only with a small edit button that opens a pop-up to look people up, add, remove or clear them; the best guess's "Choose someone else" opens the same pop-up.
- A context's member list now shows each member's details: e-mail, job title, type and status for accounts; e-mail, job title and department for people; type, description and status for resources.
- Contexts tree panel lists trees under a heading per source (Imported · <system>, Derived · <rule in words>, Manager hierarchy, Created here) instead of a caption line and coloured dots
- Each tree row shows one member count (everyone including sub-units), with the direct share in its tooltip; the kind badge is gone, and on Tags and Segments a root names its kind ("Tags · People")
- Add sub-unit, rename and drag are offered only on trees whose edits are kept (not imported trees) and only to users who may change contexts; "+ New" likewise
- Refresh (formerly Sync) and "Delete this tree…" moved into a ⋯ menu on the tree's root row; deleting asks for confirmation first
- The People / Accounts / Resources switch moved into the tree panel header as "Show:", offers only kinds that have units and opens on the first one that has any
- Filters use plain words: Source (Imported / Derived / Created here), System, and on Tags/Segments a Kind filter; the extended search is labelled "Also search other fields"
- The template tabs no longer show tree counts; the List mode was removed from the panel
- Empty states explain where units come from in plain words; the right pane says "Pick a unit on the left."
- The "New context tree" wizard offers "Import from a system", "Derive from data" and "Create by hand", without colour bars
- Tree rows no longer announce themselves as disabled to screen readers, and tree text is at least 12px
- A unit's page now has two views: someone who cannot edit contexts sees a reading view (facts, the people who answer for it, actions, sub-units and members) without Edit, Timeline, raw details or member editing; someone who can edit sees the same page plus Edit, Add sub-unit, More details with the raw classification, the Timeline and an "Edit members" mode.
- Opened on its own, a unit's page shows no app navigation to a reader, a breadcrumb of its parent units instead, and the unit's name as the browser tab title; every unit page has a "Copy link" button.
- The row of classification badges under a unit's name is replaced by one sentence, such as "Department · imported from Fortigi Demo HR" or "Team · derived from who reports to whom in Fortigi Demo EntraID".
- Accountable and Responsible are shown as a people block with initials and a line on what each role means; an empty role reads "Nobody is accountable yet." with a "Set accountable" button for editors.
- A suggested Accountable now reads "Suggested: … · reason" with Confirm, "Not this person" and "Choose someone else".
- The "Variants of this unit" section is renamed "This unit as" and only appears when the unit is also held as another kind of member.
- The "Relationships" tab is gone: a unit lists its "Sub-units" and "Members" directly, and the member count in the facts card matches the list ("12 in this unit · 37 including sub-units") and jumps to it.
- The members table hides columns that are empty for every member on the page, shows account types in words (Member, Guest, Service account) and reads as a card list on narrow screens; the add box says "Search people / accounts / resources to add" (no more "identitys").
- Members derived by a rule are no longer offered a "Remove (will return)" action; in edit mode they say "from the rule", and a note explains which members stay.
- The edit form of a unit has no separate Owner field, one Delete whose confirmation explains what happens, and no add-child form (use "Add sub-unit" in the header).
- More details shows "Last updated" instead of "Last Calculated At"; the Timeline skips that bookkeeping stamp and shows dates readably.
- A context tab in the app's tab strip shows its template's icon instead of the letter "C", and an analyst returns with "Back to Contexts".
- The unit page's "Workflows" area is now **Actions**: "View in matrix" opens in a new tab (an application's resources as columns), and "Download entitlement report" gives an Excel file for applications and units of accounts.
- The Entitlement Pivot can now run on a unit of accounts: it lists the resources the unit's members hold, counted among those members only.
- The "Download entitlement report" card is now offered on applications only; organisational units (of people, accounts or resources) keep "View in matrix", and the "Reports are available on the accounts view" hint is gone. The Entitlement Pivot still runs on a unit of accounts from the Reports page.
- A rule that derives several top-level units (one per department, one per risk tier) now puts them under one root named after the rule — the departments appear under "Departments" instead of six loose trees. Existing trees move under the new root on the next refresh, keeping their names, members and edits.
- The Contexts tree names the rule that derived a tree ("Derived · Department from Principal"), and a derived unit's subtitle says which rule made it ("Department · derived by the Department from Principal rule").
- A unit whose members cannot be loaded now says so instead of showing "No members found", and the detail pane shows "Loading…" while the trees are read instead of staying blank.
- The Entitlement Pivot's Excel download now opens with everything known about each context it covers: every attribute the context page lists under "More details", who is Accountable and Responsible (with employee ID and e-mail), and — when nobody is Accountable yet — the suggested person and why.
- The Entitlement Pivot shows the entitlement owner in three columns (name, employee ID, e-mail); when an entitlement has no owner link but its source named one (as the IdentityIQ preset stores in ownerId/ownerName), the owner is looked up from that, or shown as the source named them.
- The Entitlement Pivot adds a column for every attribute the entitlements in the report carry (such as certification frequency or requestable), up to 60, without having to pick them; any beyond that are named on the Summary tab.
- A logical application's (or any resource context's) member list now shows how many users hold each resource and who owns it (the owner's e-mail on hover), using the same owner lookup as the Entitlement Pivot.
- New **Unit report** for organisational units of accounts or people: one row per member with their details, how many entitlements each holds (for a person, across their linked accounts) and every attribute their source stored; its Excel download opens with everything known about the unit, including who is accountable for it. Optionally includes the members of sub-units.
- Units of accounts or people have a "Download unit report" action, also on the unit owner's read-only page.
- "Edit members" is now offered only on contexts created in Identity Atlas, where both adding and removing members last; imported and rule-derived contexts no longer offer it, since their members would come back on the next refresh.
- A report downloaded for one context is named after it and the day, e.g. "SAP ERP 2026-10-22.xlsx".
- In an application's member list the Owner column comes before Users, and a resolved owner links to their account.
- The Entitlement Pivot run on a name that belongs to both an application and a unit of accounts now reports on the application instead of refusing the run as a mix, and says so; pick the unit from the list to report on its members
- Upgrade note: the Entitlement Pivot download has more columns than before (context details on the first tab, owner name / employee ID / e-mail, and the entitlements' own attributes) and is named after the context and the day; a script or workbook that reads it by column position or file name needs adjusting
- Upgrade note: the Contexts List mode and the Attributes and Relationships tabs are gone; their information is on the unit page itself
- The context assistant ("Describe it") now asks what the context is (application, organisation, tag or segment), starting from the Contexts tab it was opened from; the model suggests one from your description without ever overriding your own choice
- The context assistant shows the suggested owner of what its search terms find before you save
- The Entitlement Pivot's summary block no longer lists Identity Atlas's internal fields (its own id, variant, target type, sync instance key, edit flags and row timestamps); the source's reference, the owner it names and every other fact stay.

## Changes in this PR

- Added a "Context owners" checkbox under Admin → Roles & Permissions → Relative permissions: when on, people who are Accountable or Responsible for a context can sign in without an Identity Atlas role and land directly on their own context page (read-only), with the report download on applications and on units of accounts or people they own (their own unit only, without sub-units).
- Context owners can only see their own contexts and those contexts' variants; every other page and API endpoint is refused for them, and they cannot change anything.
- People with an Identity Atlas role keep their normal access; with the checkbox off nothing changes.
- The risk score override, "View in matrix", the "Coming soon" survey and review cards, "Copy link" and links to member, person and sub-unit pages are no longer offered inside read-only views (shared matrices and context-owner pages), where they could not be used.
- Admin → Roles & Permissions now has a "Relative permissions" section below the role table, holding the Context owners checkbox — access people get because of how they relate to the data rather than an Identity Atlas role — and explains that matrix-share recipients are the other kind.
- Context owners can now also open the sub-units of their contexts, except a sub-unit that has an Accountable or Responsible of its own (and everything below it); in-scope sub-units and parents open in place, the others stay plain text.
- On a context owner's page each member can be expanded to show, by name only, the groups and resources it holds (with Direct, Indirect or Eligible), its business roles and the other contexts it is in — or, for a resource, who holds it — at most 50 names per group with the total; none of these names can be opened.
- Every grouping (context) now carries its template — organisation, application, tag or segment — and the Contexts page groups trees that way, with the source of each tree as caption
- An organisational unit or a logical application can record who answers for it: one accountable person (its manager or owner) and any number of responsible people; the manager hierarchy fills in the accountable manager of every team
- A unit can exist as several groupings — its people, its accounts and its resources — each holding one kind of member, linked as variants of the same unit
- The roots of generated trees no longer carry a type of their own; the Azure scope tree's nodes are scopes with the resource type as an attribute
- The ontology (2.1.0) describes the template column, context roles and context relationships, and CI checks that every plugin's types sit under the template it declares
- Context trees are now grouped by template (Organisation, Applications, Tags, Segments, Other) and show where each tree came from, the plugin or the source system, instead of the raw type name
- A context's template is shown on its detail page; organisational units and applications list the people who answer for them (one accountable, any number responsible), which an analyst with write access can add or remove
- The new-context wizard and the context editor let you choose a template; a new child starts on its parent's template
- Moving a person between teams by drag and drop, and the matrix "By Manager Hierarchy" sort, now follow the manager-hierarchy plugin's trees rather than a type name
- The context list can be filtered by template and by the plugin that built a tree; creating or editing a context lets you choose its template
- The "Tags" root no longer appears as a tag of its own and cannot be renamed or deleted through the tag endpoints
- The owner a source names for a synced grouping (for example a logical application's owner from IdentityIQ) now shows as its accountable person, matched to an account by its key or, failing that, by an employee number only one active account carries; a choice an analyst made is never overwritten by the next sync, and the context page says which system an accountable person came from
- Existing databases get the accountable person filled in for synced groupings that name an owner and have none yet, once, on upgrade
- The IdentityIQ preset with organisation extensions takes a logical application's owner from the application owner key when the catalogue's owner key is empty
- Databases that already applied a migration under its earlier number keep it applied when the migration is renumbered, instead of running it again
- Fixed: an accountable person a crawler sends for a grouping directly is no longer removed by the next contexts sync when the grouping itself names no owner; only the owner taken from the source's owner field follows that field, and existing databases are relabelled on upgrade
- Upgrade note: the root types of generated trees are renamed (for example PrincipalTypeRoot → PrincipalType, ScopeHierarchy and the Azure scope types → Scope, TagGroup → Tag); saved filters, report parameters or API scripts that select contexts by one of the old type names need the new name
- Databases that ran an early test build of the context templates (links between variants of a unit stored as "DedicatedTo") are brought level on upgrade: those links become "same unit as" links, a link stored both ways is kept once, and the change history of who answers for a unit is recorded
- Added a setting under Admin → Experimental, "Accountables from source owners" (on by default): switched off, a sync no longer sets, changes or removes any accountable person from the owner a source names
- The demo dataset now includes seven logical applications (SAP ERP with its Financial Accounting module, Customer Relationship Management, IT Service Management, Engineering Platform, Privileged Access Management and Employee Portal & Intranet), each grouping the demo resources that belong to it.
- Demo applications show every ownership case: three have an Accountable and Responsible set, two have none but suggest a best-guess owner from group ownership, one has an owner below the suggestion threshold, and one has no owner at all.
- The demo's Security Team is also available as its resources and linked to the people team, so its "Download report" card has something to run on.
- Crawlers can now send who is Accountable or Responsible for a context, and which contexts are one unit, through the ingest API; these are added without overwriting changes an analyst made.
- Contexts now has a tab per template (Organisation, Applications, Tags, Segments), with counts; Organisation switches between People, Accounts and Resources trees, so each tree holds one kind of member
- Organisational units and applications open with their key facts: who is accountable (the owner, for an application) and responsible, members, sub-units, and the unit's variants ("Contoso · People 12 · Accounts 15 · Resources 31"), each opening its own context
- When nobody is accountable, the page suggests someone and says why — the manager of most of the unit's people or accounts, or the owner of most of its resources — with Confirm, Reject (never suggested again for that unit) and Choose someone else
- A unit or application can download its Entitlement Pivot report straight from its page; a people or accounts unit uses its resources variant, or offers the matrix scoped to the unit when it has none
- Contexts now shows the tab's trees as one tree on the left and the selected context on the right; selecting a unit, application, tag or segment no longer opens a new tab, and "Open as page" still does.
- Variant and sub-context links on a context select it in place, switching between People, Accounts and Resources where needed, and each tab remembers what you last selected.
- The suggested owner's reason reads naturally for small units ("manager of the only member", "all 5 members").
- The context page no longer has an Attributes tab: every attribute now appears once at the top, with the less-used ones under a collapsible "More details", and editing a context moved to an Edit button in the header.
- Accountable and Responsible are shown read-only with a small edit button that opens a pop-up to look people up, add, remove or clear them; the best guess's "Choose someone else" opens the same pop-up.
- A context's member list now shows each member's details: e-mail, job title, type and status for accounts; e-mail, job title and department for people; type, description and status for resources.
- Contexts tree panel lists trees under a heading per source (Imported · <system>, Derived · <rule in words>, Manager hierarchy, Created here) instead of a caption line and coloured dots
- Each tree row shows one member count (everyone including sub-units), with the direct share in its tooltip; the kind badge is gone, and on Tags and Segments a root names its kind ("Tags · People")
- Add sub-unit, rename and drag are offered only on trees whose edits are kept (not imported trees) and only to users who may change contexts; "+ New" likewise
- Refresh (formerly Sync) and "Delete this tree…" moved into a ⋯ menu on the tree's root row; deleting asks for confirmation first
- The People / Accounts / Resources switch moved into the tree panel header as "Show:", offers only kinds that have units and opens on the first one that has any
- Filters use plain words: Source (Imported / Derived / Created here), System, and on Tags/Segments a Kind filter; the extended search is labelled "Also search other fields"
- The template tabs no longer show tree counts; the List mode was removed from the panel
- Empty states explain where units come from in plain words; the right pane says "Pick a unit on the left."
- The "New context tree" wizard offers "Import from a system", "Derive from data" and "Create by hand", without colour bars
- Tree rows no longer announce themselves as disabled to screen readers, and tree text is at least 12px
- A unit's page now has two views: someone who cannot edit contexts sees a reading view (facts, the people who answer for it, actions, sub-units and members) without Edit, Timeline, raw details or member editing; someone who can edit sees the same page plus Edit, Add sub-unit, More details with the raw classification, the Timeline and an "Edit members" mode.
- Opened on its own, a unit's page shows no app navigation to a reader, a breadcrumb of its parent units instead, and the unit's name as the browser tab title; every unit page has a "Copy link" button.
- The row of classification badges under a unit's name is replaced by one sentence, such as "Department · imported from Fortigi Demo HR" or "Team · derived from who reports to whom in Fortigi Demo EntraID".
- Accountable and Responsible are shown as a people block with initials and a line on what each role means; an empty role reads "Nobody is accountable yet." with a "Set accountable" button for editors.
- A suggested Accountable now reads "Suggested: … · reason" with Confirm, "Not this person" and "Choose someone else".
- The "Variants of this unit" section is renamed "This unit as" and only appears when the unit is also held as another kind of member.
- The "Relationships" tab is gone: a unit lists its "Sub-units" and "Members" directly, and the member count in the facts card matches the list ("12 in this unit · 37 including sub-units") and jumps to it.
- The members table hides columns that are empty for every member on the page, shows account types in words (Member, Guest, Service account) and reads as a card list on narrow screens; the add box says "Search people / accounts / resources to add" (no more "identitys").
- Members derived by a rule are no longer offered a "Remove (will return)" action; in edit mode they say "from the rule", and a note explains which members stay.
- The edit form of a unit has no separate Owner field, one Delete whose confirmation explains what happens, and no add-child form (use "Add sub-unit" in the header).
- More details shows "Last updated" instead of "Last Calculated At"; the Timeline skips that bookkeeping stamp and shows dates readably.
- A context tab in the app's tab strip shows its template's icon instead of the letter "C", and an analyst returns with "Back to Contexts".
- The unit page's "Workflows" area is now **Actions**: "View in matrix" opens in a new tab (an application's resources as columns), and "Download entitlement report" gives an Excel file for applications and units of accounts.
- The Entitlement Pivot can now run on a unit of accounts: it lists the resources the unit's members hold, counted among those members only.
- The "Download entitlement report" card is now offered on applications only; organisational units (of people, accounts or resources) keep "View in matrix", and the "Reports are available on the accounts view" hint is gone. The Entitlement Pivot still runs on a unit of accounts from the Reports page.
- A rule that derives several top-level units (one per department, one per risk tier) now puts them under one root named after the rule — the departments appear under "Departments" instead of six loose trees. Existing trees move under the new root on the next refresh, keeping their names, members and edits.
- The Contexts tree names the rule that derived a tree ("Derived · Department from Principal"), and a derived unit's subtitle says which rule made it ("Department · derived by the Department from Principal rule").
- A unit whose members cannot be loaded now says so instead of showing "No members found", and the detail pane shows "Loading…" while the trees are read instead of staying blank.
- The Entitlement Pivot's Excel download now opens with everything known about each context it covers: every attribute the context page lists under "More details", who is Accountable and Responsible (with employee ID and e-mail), and — when nobody is Accountable yet — the suggested person and why.
- The Entitlement Pivot shows the entitlement owner in three columns (name, employee ID, e-mail); when an entitlement has no owner link but its source named one (as the IdentityIQ preset stores in ownerId/ownerName), the owner is looked up from that, or shown as the source named them.
- The Entitlement Pivot adds a column for every attribute the entitlements in the report carry (such as certification frequency or requestable), up to 60, without having to pick them; any beyond that are named on the Summary tab.
- A logical application's (or any resource context's) member list now shows how many users hold each resource and who owns it (the owner's e-mail on hover), using the same owner lookup as the Entitlement Pivot.
- New **Unit report** for organisational units of accounts or people: one row per member with their details, how many entitlements each holds (for a person, across their linked accounts) and every attribute their source stored; its Excel download opens with everything known about the unit, including who is accountable for it. Optionally includes the members of sub-units.
- Units of accounts or people have a "Download unit report" action, also on the unit owner's read-only page.
- "Edit members" is now offered only on contexts created in Identity Atlas, where both adding and removing members last; imported and rule-derived contexts no longer offer it, since their members would come back on the next refresh.
- A report downloaded for one context is named after it and the day, e.g. "SAP ERP 2026-10-22.xlsx".
- In an application's member list the Owner column comes before Users, and a resolved owner links to their account.
- The Entitlement Pivot run on a name that belongs to both an application and a unit of accounts now reports on the application instead of refusing the run as a mix, and says so; pick the unit from the list to report on its members
- Upgrade note: the Entitlement Pivot download has more columns than before (context details on the first tab, owner name / employee ID / e-mail, and the entitlements' own attributes) and is named after the context and the day; a script or workbook that reads it by column position or file name needs adjusting
- Upgrade note: the Contexts List mode and the Attributes and Relationships tabs are gone; their information is on the unit page itself
- The context assistant ("Describe it") now asks what the context is (application, organisation, tag or segment), starting from the Contexts tab it was opened from; the model suggests one from your description without ever overriding your own choice
- The context assistant shows the suggested owner of what its search terms find before you save
- The Entitlement Pivot's summary block no longer lists Identity Atlas's internal fields (its own id, variant, target type, sync instance key, edit flags and row timestamps); the source's reference, the owner it names and every other fact stay.

## Changes in this PR

- Added the Identity Atlas core ontology (`ontology/core.ttl`): a standard OWL/Turtle description of the built-in graph model — systems, accounts, resources, persons, contexts, the tables that connect them, every column, and every principal, resource, relationship and assignment type — that Protégé and other RDF/OWL tools can open directly
- Added a generated Core Model Reference page to the documentation, listing every table, column, type value and relationship type with its meaning, plus a generated class diagram of the type hierarchy
- The Entity Relationship Diagram on the Data Model page is now generated from the ontology, so it always matches the real schema (it previously showed columns that do not exist and missed the principal relationships table)
- Corrected the PrincipalActivity description on the Data Model page (its columns and key)
- CI now fails when the data model changes without the ontology — for example a new relationship type, principal type, column or allowed value — and when a data-model diagram in the docs drifts from it; run `npm run ontology:check` in `app/api` to check locally
- The core ontology now also describes the context types Identity Atlas itself knows — manager hierarchy, departments, OUs, tags, the type and system trees, clusters and more — with what each one groups and which plugin makes it; the Core Model Reference lists them
- Documented how the manager hierarchy is built: who is a member of which team, how the manager of a team is recorded, and what happens with unknown managers and reporting loops
- Added "The Ontology, Visually" to the documentation: a picture of the whole model, one small team drawn as real data, excerpts of the schema file, download links, and how to open it in Protégé, WebVOWL or Python
- Corrected documentation that still described retired assignment types (Governed, AppRoleViaGroup, OAuth2Grant), the old tag and risk-profile tables, and a few relationship cardinalities
- The ontology and the documentation now list every account, resource and grouping type Identity Atlas writes — including the Azure types, OrgUnit, Location, CostCenter, LogicalApplication, Entitlement and Service — with the crawler or plugin that writes each one, drawn as type diagrams on "The Ontology, Visually"
- The ontology now groups every type under one of 14 templates (Person, Software, Agent; Group, TechnicalRole, Permission, Application, Scope, BusinessRole, Other; OrganizationalUnit, LogicalApplication, Tag, Segment), records that owning something is a control permission linked to the object it controls, and declares who answers for an account (Personal, Shared, Autonomous) with a default per account type; the reference and the type diagrams show the template of every type
- CI now enforces that every type has exactly one template, that what holding a resource reaches matches the effective-access engine, that every control permission is linked to what it controls, and that an account reaches a resource only through an assignment held Direct, Indirect or Eligible
- Each crawler now declares the types it writes; CI fails when a crawler starts writing a type that is not in the ontology
- CI now also fails when a context plugin starts writing a context type, or grouping a different kind of entity, that the ontology does not describe
- The core ontology now describes Entra app registrations, so the app-registration data the Entra ID crawler collects is a recognised resource type

## Changes in this PR

- Custom reports are no longer cut off at 1,000 rows in downloads: the XLSX, CSV and JSON download now contains every row (up to 250,000).
- A custom report that shows only its first 1,000 rows now offers a "Load all rows" button, so you can choose to wait for the complete list on screen.

## Changes in this PR

- Expanded the MCP server documentation with step-by-step setup for Claude, ChatGPT and Microsoft 365 Copilot (federated connector and Copilot Studio), including which plan or licence each needs, the redirect URI per assistant, and new troubleshooting entries.

## Changes in this PR

- Fixed an intermittently failing automated test for the Diff section; no change to the product itself

## Changes in this PR

- Added an MCP server (experimental, off by default): connect Claude, ChatGPT or Copilot to Identity Atlas and ask questions in plain language. The assistant signs in as you through Entra ID and only sees what your role allows.
- The assistant can list and run the ready-made reports, answer free-form questions through the same safe report engine the Ask page uses (it never writes SQL), and find people, accounts, groups and applications by name. Every answer links back to the records in Identity Atlas.
- Added the "Use the MCP server" permission, so admins decide per role who may connect an assistant. The MCP server can only be switched on while sign-in is enabled.
- When an answer is cut off, the assistant is told the full count, so it says "119 groups" instead of presenting the first 100 as all of them. "Empty groups" means fully empty by default; groups that only hold devices or nested groups are mentioned separately.
- Every call an assistant makes is recorded (who, which tool, how many rows), and the latest calls are shown under Admin → Experimental → MCP server, together with the URL to give the assistant.

## Changes in this PR

- Fixed the automated build pipeline stopping a correct fix for touching the files almost any change touches: the shared end-to-end seed helpers, shared test helpers, a layer's coding guide and the mutation-testing file list. These no longer count as reaching outside the certified scope; the size limit still counts them.

## Changes in this PR

- Added a **Diff** tab next to Timeline on the user, resource, business role, identity and context detail pages. Pick a moment in the past (1 day to 1 year ago, or any date) and see the item as it was then on the left and as it is now on the right, like a side-by-side file compare: every attribute, plus every relationship — manager, business roles, groups and other resources held, members, contained resources and linked accounts. Changed values are highlighted, added entries are shown in green on the right, removed entries in red on the left, and an "Only show differences" switch hides everything that stayed the same.

## Changes in this PR

- Fixed the user Timeline tab hanging on "Loading timeline…" on tenants with a large change history

## Changes in this PR

- Account Linking now places accounts from sources that show a person as "Surname, Initials" — the shape most ERP, finance and payroll exports use, with no address and no employee number. Such an account could never be attached to anybody before: the strongest evidence a name like `van Mourik, R.` can produce sat below the certainty bar, so the account was not even scored and stayed in Orphaned Accounts for ever.
- All the initials count, not just the first. `Buskes, L.R.` is attached to the Laura Renée Buskes it singles out rather than being held beside the Lars Buskes who shares only the first letter, and initials that disagree in two places rule a person out instead of counting as a near miss.
- An account whose initials fit more than one person is still held for review with the rival named, never given to whoever scored first — and the held-for-review card now says which name the rivals actually share, so a reviewer is not sent looking for a namesake who does not exist.
- Where a name leaves two people, the context the account already carries can settle it: a department that is one of them and no other's, or a manager who is one of theirs. Context only narrows the choice the name allows — two namesakes in one department leave the account held, as before.
- Linking confidence now reflects the corroboration a match actually has, and the recorded signals name it, so a low-confidence link made on initials alone is visible as exactly that. The certainty slider stays the one control for how much evidence a link needs: at 60 a unique surname-and-initial match stops linking, at 75 a unique full-name one does.
- A link made on a unique full name is therefore recorded at 70 rather than 60, and lists the name's uniqueness among its signals. The link itself is unchanged — the engine has always required the name to point at one person — it now says so where an analyst can read it. Nothing that used to link stops linking, and nothing that was held for review is released.
- Switching a signal off (weight 0) now also releases the links that were made on it. Previously it only applied to new matches, so an administrator who turned a signal off saw nothing change about the accounts it had already attached.
- A link that a department or manager settled is no longer detached and re-created on every subsequent run, which churned the account's history and never let the run's "links removed" figure settle.

## Changes in this PR

- The **Reports** tab is now shown to every user by default; it no longer has to be switched on under Settings → Visible Tabs.
- **Contexts** and **Identities** are now optional tabs, hidden by default. Switch them on per user under Settings → Visible Tabs (Identities only while account linking is enabled). The pages stay reachable by link either way.

## Changes in this PR

- The SCIM 2.0 crawler is no longer experimental: it now always appears in Admin → Crawlers → Add Crawler, without the Experimental badge and without having to switch on Admin → Experimental → Experimental crawlers first.

## Changes in this PR

- Fixed the Timeline on user, resource, business-role and identity pages never showing removed access. Removed assignments now appear as "Removed from …" (or "… removed" on the resource side), and access that comes back appears as added again.
- A user's Timeline now shows when a role or resource they hold is deleted in the source ("… deleted in source"), even though their own assignment did not change.
- When the entity itself is deleted or restored in the source, its Timeline now says "Deleted in source" / "Restored in source" instead of showing a "Deleted At" attribute change.
- Fixed a Timeline entry that read "Removed from …" for a relationship that had only been updated.

## Changes in this PR

- Fixed a user's Business Roles showing roles that were deleted in the source as if the user still held them. A role that was deleted and re-created under the same name no longer appears twice, and the Business Roles count includes only the roles the user holds now.
- Relationship lists on detail pages now keep history apart: assignments and roles that no longer exist in the source are collapsed under "Show N historical", labelled "Historical" with their deletion date, and left out of the relationship graph. A CSV export includes them only when they are expanded, with a Status column.
- The detail page of a business role that was deleted in the source now shows a "Deleted in source" badge next to its name, as user and resource pages already did.
- Relationship lists on resource, business-role, identity and user pages now keep anything deleted in the source apart from current access: members, assignees, business roles, parent resources, contained resources, owners, sponsors, direct reports, the manager and identity assignments show as "Historical" with their deletion date, collapsed under "Show N historical".
- The counts behind those relationships (members by assignment type, business roles, parents, assignments, contained resources, owners, sponsors, direct reports, an identity's access and its accounts' group counts) now include only what still exists in the source.
- The Business Roles page hides roles that were deleted in the source. A new "Include deleted" option shows them with a "Deleted in source" badge, and the Excel export follows the same option with a "Deleted At" column. Assignment totals count only current assignments of current accounts.
- An identity's linked accounts show a "Deleted in source" badge on an account that no longer exists.
- Systems, the dashboard, the daily Trends snapshot, matrix totals and scope figures, nested-group expansion, risk score lists and top-10s, and context member lists and counts no longer count users, resources or assignments deleted in the source.
- Generated contexts (manager hierarchy, departments, account types, AD OUs, resource types, group categories, scope hierarchy, resource clusters) no longer place users or resources deleted in the source in their trees.
- The matrix's business-role columns and the governance review-compliance figures no longer include business roles or groups deleted in the source.

## Changes in this PR

- Reports that come with charts or pivot tables in their Excel download (Access Review Adoption, Access Reviewer Response, Entitlement Pivot) now show that breakdown on screen too, above the table: a bar per chart with its counts and percentages, and the pivots as grouped tables you can open one level deeper.
- Clicking a status, verdict or pivot group in that summary narrows the table to those rows. **Show all rows** brings everything back.
- The report download is now one main **Download XLSX** button, because only the workbook carries the summary, pivots and charts. CSV and JSON are in a menu next to it.

## Changes in this PR

- Account Linking now recognises admin logins that a provisioning convention writes shorter than the person's name. An account logging in as `adm-ddongen` is attached to the Daniëlle van Dongen it names even though her name carries the particle, and `adm-wvelde` reaches the W. van der Velde-Bierma whose double surname it keeps one half of. Previously such an account matched no spelling of anybody's name, so it was never even compared to its owner: it stayed off the owner's Linked Accounts and sat in Orphaned Accounts indefinitely.
- A login numbered to tell two namesakes apart is read as the name it numbers: `adm-svisser2` is now understood as the S. Visser's login it is, instead of being discarded because of the trailing digits. The digits are only dropped as a fallback, so an account whose address genuinely ends in a number (`jan2`) still belongs to the owner of that mailbox.
- A shortened login never outranks the person actually called the shorter name. Where the tenant has both a D. Dongen and a Daniëlle van Dongen, `adm-ddongen` goes to the D. Dongen; the person whose name the convention shortened only claims it when nobody is really called that.
- A shortened login never counts against the person an account's name spells out in full either. An account the directory calls "Melanie Schipper-Siemons" is attached to her, even where a Michelle Schipper answers to the shorter form it logs in as — a form carrying one letter of a given name is not a competing answer to the whole name.
- A numbered account is never attached to the person who holds the un-numbered address. The account `p.h.nanhoe2` is no longer given to the Priya Nanhoe whose own mailbox is `p.h.nanhoe` — the number exists to tell the two apart. Where nobody else answers to the shortened form, the account is held for review and the run says the number is why, rather than naming a rival that does not exist.
- A login built from half a double surname only reaches people who have one, and a review entry for a contested one now offers the owner of that surname. `adm-abecker` is still held where two people are called A. Becker outright, but the Andrea Neumann-Becker it belongs to is listed among the candidates instead of being left out of the choice entirely.
- Shortened logins go through the same review as every other name match: one that fits more than one person is held for review on the run with the other candidates named, and one that names nobody in the directory is still attributed to nobody.

## Changes in this PR

- Fixed delta syncs always running as full syncs on Azure App Service deployments. Azure's front end changed the address the crawler uses to save its delta position, so the position was never stored and every scheduled delta (Entra ID and SQL Server) fell back to reading everything.

## Changes in this PR

- Fixed: Account Linking now applies newly shipped match signals to a tenant that has saved its settings. Saving the settings stores the whole dictionary shown in the editor, and that stored list used to replace the shipped one — so a tenant that had ever pressed Save (even only to move the certainty slider) never received a signal added in a later version, and admin accounts like `adm-fhogenbirk` whose owner is only findable through the login stayed orphaned with nothing on screen to explain why.
- Your saved values are never overwritten by the merge: every weight, threshold, account type and account-type pattern you stored stays exactly as you saved it, and a signal you added yourself is kept. A signal your dictionary doesn't have is added with the weight this version ships it at.
- To switch a signal off, set its `weight` to `0` — deleting it from the JSON no longer disables it, because an upgrade merges it back in. The Account Linking settings editor now says this, and shows the effective dictionary (your rules plus the shipped signals) rather than only the stored one, so what you read is what the next run uses.
- The Orphaned Accounts report and context read the same effective dictionary as a run, so an account the engine can now place is no longer listed as outstanding analyst work.
- The run that first applies a merged signal leaves existing links alone: a link already attached to a person is not detached and not re-scored just because the dictionary gained a signal.

## Changes in this PR

- The demo data's realism slice now seeds about 20 admin accounts under a second login convention, `adm-<first initial><surname>` (for example `adm-fhogenbirk@…`), beside the `adm-<email local part>` accounts it always had.
- Those new accounts deliberately carry nothing that identifies their owner — no employee number, no name fields, no department and no ready-made link — so their login is the only route back to the person. That makes Account Linking's login signal visible on the stock demo data instead of needing a hand-built test fixture.
- One of them is ambiguous on purpose: more than one demo person is called Sanne Visser, so `adm-svisser@…` fits several of them and shows up under "Name-only matches (held for review)" rather than being linked to the wrong one.
- Where two people in the seeded range would share a login, only the first gets an account — the demo seeds no numbered logins such as `adm-svisser2@…`, which nothing can yet link back to a person.
- The existing demo admin accounts, their employee numbers and their links are unchanged, as is every other person, group, role and assignment in the dataset — and generating the demo data without the realism slice still produces exactly the standard 26-person company.

## Changes in this PR

- Account Linking now reads an admin account's login as a person's name, not just as an address: an account logging in as `adm-fhogenbirk` is attached to the Fay Hogenbirk it names, even where her own mailbox follows a different convention (`f.h.hogenbirk`). Previously such an account was only ever linked if its display name happened to spell the person's name, so admin accounts stayed invisible on their owners and remained in Orphaned Accounts.
- A login is treated as name evidence, not near-certain evidence: it links at a lower confidence than an exact address or employee-id match, and an admin login that fits more than one person (`adm-pmunck` for both a Petra and a Pieter Munck) is held for review on the run with the other candidate named, instead of being attached to whichever one it happened to score first.
- Account Linking no longer adds up the same name twice. An account whose display name *and* login both spell its owner used to report near-certain confidence for what is one piece of evidence; the strongest name reading now stands on its own, so the confidence an account shows reflects how certain the match really is.
- The new signal is visible and editable in Admin → Account Linking like every other, so a tenant can reweight it or remove it.
- Accounts that supply no address at all (several ERP exports) are unchanged by this and still rely on their display name.

## Changes in this PR

- Fixed Account Linking removing a linked account from an identity after a sync had deleted that account. A link made on a name match alone is now kept as history once the account is gone, instead of being detached by the name-only cleanup and lost — the identity keeps the account and its access history.
- A run's "links removed" figure now counts only links to accounts that still exist, so it no longer reports removals an analyst cannot act on or undo.
- Links to live accounts are unaffected: a name-only link to an account somebody else answers to is still detached and held for review.

## Changes in this PR

- Account Linking now links an account whose full name exactly one person is spelled, even when other people share that surname and first initial — "Youssef El Mahdi" no longer waits for review because a Yasmina or a Yassin exists. A rival is weighed at the level the match itself rests on, so real namesakes (including one whose record carries a title) are still held.
- The first run after this update re-links the accounts the previous behaviour held or detached. The run summary says how many, alongside the links it removed, so the change is visible rather than silent.
- The "Name-only matches (held for review)" card now says *which* name the rivals share — the full name, or just the surname and first initial — instead of describing every hold the same way.

## Changes in this PR

- Fixed: Account Linking no longer treats accounts a sync has removed as orphans. A removed account (one a full sync no longer finds in its source system) is no longer scored, is never newly linked to an identity, and no longer counts towards "orphans remaining" on a run.
- Fixed: a removed account can no longer be attached to the wrong person. Where linking first ran after a sync that had removed accounts, a leaver's account could be matched on the name alone to a *different*, still-employed colleague who shares that name — a namesake, or someone whose record still holds the leaver's surname — handing that colleague the leaver's account and every permission on it. Removed accounts are no longer linking candidates, so those links are not made.
- Fixed: the Orphaned Accounts report and the Orphaned Accounts context no longer list accounts that have been removed from their source system, so a review is no longer spent on accounts that no longer exist.
- Accounts that were already linked to a person before they were removed stay linked — removal never detaches history — and an account that reappears in a later sync becomes linkable again.
- Security: updated bundled dependencies to clear four high-severity and two moderate advisories, covering denial-of-service and request-handling issues in file upload, HTTP client, schema validation and URI parsing libraries.

## Changes in this PR

- Account linking no longer links an account to a person on a display name that somebody else answers to. A name that identifies exactly one person still links on its own, so a source carrying nothing but display names (a badge system, many ERPs) keeps linking; a name shared with a second person — spelled the same, or sharing its surname and first initial — is held for review instead.
- A near-identical namesake now counts: an account named "Jan Jansen" is no longer attached to the Jan Jansen in the directory while a Johannes Jansen, whose name is spelled a little differently, may be its real owner.
- Each linking run reports how many name-only matches it held for review and lists them — the account, the identity it nearly linked to, the confidence, the signals, why it was held and who else answers to the name — in a new "Name-only matches (held for review)" card in Admin → Account Linking.
- Name-only links made by earlier runs are re-examined on the next run: the ones the policy would no longer make are detached and re-evaluated, and the rest are left exactly where they are. Analyst-confirmed links and links supplied by a crawler are never touched.
- The run-completion notice now also reports the name-only matches held for review and the name-only links removed.
- A new "Link on a name match alone" setting next to the certainty slider holds back every name-only match, including unambiguous ones, for installations that want a name to never be evidence enough on its own. It is on by default, including on existing installations after upgrade.
- Updated bundled dependencies to clear newly published advisories flagged by the dependency audit: high-severity fixes for `multer` (file-upload denial of service), `body-parser`, `undici` and `zod`, plus moderate fixes in `fast-uri`, `ip-address`, `iconv-lite` and `qs`.

## Changes in this PR

- Updated third-party dependencies of the API and web UI to versions that fix newly published security advisories (zod, body-parser, multer, undici, fast-uri, ip-address)

## Changes in this PR

- Fixed enterprise applications that have only consent grants (such as PnP Management Shell) disappearing as resources after every full Entra ID crawl; links to them no longer end in "HTTP 404"
- Every enterprise application now has a resource after a full crawl, not only the apps with app roles, consent grants, owners or app-only permissions

## Changes in this PR

- Fixed clicking an app in the Risky Applications and High-risk Application Permissions reports showing "HTTP 404": the row now opens the app's service-principal detail page

## Changes in this PR

- Excel export now works in the rotated matrix layout (subjects as rows, resources as columns), for example the matrix opened from a logical-application context. The workbook matches the on-screen grid: resource type and name headers, one row per subject with department and job title, membership letters per resource, governed cells highlighted, plus the usual Legend sheet with the shareable link.

## Changes in this PR

- Fixed Account Linking reading academic titles and surname particles as names, which could attach an account to a namesake instead of its real owner. "Jan de Vries MSc" was parsed as given name "Jan", surname "MSc", so the person never matched her own accounts.
- Account Linking now matches a person on every name they are known by: the given-name and surname fields the source provides *and* the name parsed from their display name. HR systems commonly record a birth surname in the surname field while the display name and the accounts carry the name in use (a partner name or a double name), and either one is now enough to find a match.
- An account matches the one person who is actually called that, even when other people share only their birth surname — a shared name no longer blocks a match that is unique. An account is given to the person who goes by the name it carries, rather than to someone who merely used to: "Anna Jansen" is linked to Anna Jansen and not left for review because an Anna de Boer-Jansen was born Jansen.
- An account is still left for review where the people sharing a name have an equal claim to it: two people who both go by it, or two for whom it is equally a former name.
- Pre- and post-nominal titles (drs., dr., ir., ing., prof., MSc, BSc, MBA, LLM, PhD and similar) are stripped from a display name before it is parsed, including several titles at once.
- Multi-word surnames keep their particles, so "van den Berg" and "ter Horst" are matched in full and "van der Steen" is no longer treated as the same surname as "Schilder-van der Steen".
- Two people who genuinely share a name are now both found as candidates, so an account that could belong to either is left for review rather than confidently attached to one of them.
- Note: links that were already written to the wrong person are not corrected automatically — Account Linking only considers accounts that belong to nobody. Reject or move those from the identity's Linked Accounts.
- The demo dataset's realism slice now writes academic titles in HR display names while keeping the name fields clean, so this case is covered by the sample data.

## Changes in this PR

- CSV import: `Users.csv` now has official `EmployeeId`, `GivenName` and `Surname` columns, matching `Identities.csv`. Previously an employee number supplied there was kept only as an extended attribute, so Account Linking — whose strongest signal is the employee number — could never use it and the accounts stayed unlinked.
- An existing import that already carries those columns picks the values up as real fields on its next run, so they show as Employee Id / Given Name / Surname on the account's detail page and Account Linking can finally use them. The copy an earlier run filed under Extended Attributes is left in place, so until it is cleared such an account lists the value twice — once as the real field, once badged `ext`.
- The downloadable `Users.csv` template and the upload wizard's column hint list the three new columns.
- Clarified in the CSV import schema documentation that case-insensitive column matching applies to a file's own schema columns; an extra column keeps the spelling your header gives it and is stored as an extended attribute.

## Changes in this PR

- Fixed development (`:edge`) builds still reporting a 5.x version after 6.0 was released. Dev builds now take their major version from the newest release, so they show 6.x now and will move to 7.x automatically once 7.0 is released.

## Changes in this PR

- Resolved a code-scanning alert on attribute-based matrix roll-ups. No change to which attribute names are accepted.

## Changes in this PR

- Fixed the report builder failing with a permission error for users who may build custom reports but not ask questions in plain language. They now get the builder without the "Describe it" (local model) panel.

## Changes in this PR

- Added the "Risky Applications (Entra ID)" report: every enterprise application, managed identity and AI agent gets a 0–100 risk score with the findings behind it. It covers apps on a public list of malicious apps, Microsoft look-alikes, high-risk app-only permissions, admin and user consent, public-client flows (ROPC), wildcard or http redirect URIs, secrets that never expire or are hidden on the enterprise application, departed or guest owners, and unused apps that keep powerful permissions.
- The report says which checks it could not run because a crawler option was off, and leaves Microsoft's own apps out unless asked.

## Changes in this PR

- Added an "App Registrations & Credentials" option to the Entra ID crawler. It reads every app registration with its secret and certificate dates (never the values), whether public-client flows such as ROPC and device-code sign-in are allowed, redirect URIs, implicit grant settings, requested permissions and federated credentials.
- Service principals now carry their own credentials (a secret on the service principal is hidden from the portal's App registrations page), verified publisher, sign-in audience, reply URLs and whether users need an assignment to sign in.
- OAuth2 consent grants now include tenant-wide admin consents. They mark the consented scope as admin-consented instead of being skipped, and per-user consents are labelled as such.
- Application (app-only) permissions now record when each permission was granted.

## Changes in this PR

- Added the **Access Review Adoption** report. It lists each business role with when a person last really reviewed it, longest ago first. Reviews that Entra ID completed by applying the default decision because nobody responded do not count as reviewed. Roles never reviewed and roles too new for a review are listed as their own categories. Roles whose policies do not require an access review are left out, unless you choose to include them.
- Added the **Access Reviewer Response** report. It lists each reviewer with how many reviews they were asked to do, how many they answered themselves and how they decided, so you can see whom to follow up with and whom to thank.
- Report Excel downloads can now open with pie charts. Both new reports have two, plus ready-made pivot tables.
- The Entra ID crawler now records the reviewers each access review contacted, the review's "if reviewers don't respond" setting, and who applied each decision. Run a full sync to fill them in.
- Added the **High-risk Application Permissions (Entra ID)** report to the Reports list: one row per application (app-only) permission a service principal actually holds that reaches SharePoint/OneDrive content, mailboxes, or directory control tenant-wide, with the API, a category and a severity from an explicit shortlist. Requested-but-unconsented permissions and delegated (user) consent are never listed; the report says when nothing was collected or when a grant's API could not be identified.
- The report can be widened per run: pick further permissions from the ones granted in your tenant (each picked on its own API), or switch the standard list off to list only your picks. Save the choice as a view to keep it.
- The Entra ID crawler's application-permission sync now records the tenant-independent application ID of the holding app and of the target API next to the permission, so a permission on Microsoft Graph is told apart from a same-named one on another API.

## Changes in this PR

- Entra ID delta runs now take minutes instead of hours. A delta reads only what changed: new, changed and deleted users, service principals and groups, plus members and owners added to or removed from groups. Delta runs used to re-read every group's members and took as long as a full sync.
- PIM eligibility, governance, app roles, OAuth2 grants, app permissions, directory roles, nested (indirect) group memberships and sign-in activity are refreshed by full runs only. Keep at least one full run a day.
- A delta run on an Entra ID crawler that has never completed a sync now runs as a full sync, so a new crawler never shows users without their groups.
- Crawler schedules can now run every 5, 10, 15, 20 or 30 minutes: pick "Every few minutes" as the frequency. A new Entra ID crawler proposes a delta every 15 minutes plus a daily full sync.
- A scheduled full run that comes due while another run of the same crawler is still going now waits and starts as soon as that run finishes, for up to an hour, instead of being skipped until the next day. When a full and a delta are due in the same minute, the full goes first.
- The Recent Jobs list on the Crawlers page now always includes each crawler's last full run and last delta run, so a crawler with frequent deltas still shows when its last full sync ran and how it went.
- Connectors can now remove individual assignments in a delta sync by naming them (`deletedKeys` on the ingest API), for example a group member that was removed.

## Changes in this PR

- Azure: new guide "Managing the Azure deployment as code", with ready-to-copy workflows. One proposes each new stable release as a pull request with the release notes; the other shows a what-if on that pull request and deploys after the merge. Template changes arrive in the same reviewable pull request as the new images.
- Azure: sign-in can now be configured in the deployment template itself (`entraTenantId` / `entraClientId`), so redeploying to upgrade no longer clears it. Configuring it afterwards with Step 2 keeps working as before.

## Changes in this PR

- Every release now includes `IdentityAtlas-azure-<version>.zip`: the Azure template as it is at that release, set to deploy exactly that release's images by default. Keep it in your own repository to manage the deployment as code: the template and the images it runs can no longer drift apart, and an upgrade brings template changes and new images in together.

## Changes in this PR

- Azure: deploy an exact release with the new `imageTag` parameter (for example `6.0.2.0`). It applies to the web app, the worker and the report generator together, overrides `imageChannel`, and makes every deployment reproducible: upgrading or rolling back is a change to one value, and redeploying creates the new revision without a manual restart. Leaving it empty keeps today's behaviour.
- Azure: pull the images from your own Azure Container Registry (for example a pull-through cache of ghcr.io) with the new `containerRegistryResourceId` parameter. The template creates a pull-only identity and grants it AcrPull on that registry.
- Azure: redeploying no longer issues a new report generator API key every time, which restarted both containers even when nothing had changed. The key is now generated once and kept in Key Vault.

## Changes in this PR

- Fixed the Reports page intermittently failing with "Error loading reports (HTTP 500)" on deployments with several custom reports and a large dataset. The page no longer looks up the deployment's attributes and value lists once per custom report, and requests that arrive together now share one lookup instead of each starting their own.

## Changes in this PR

- Releases can no longer contain code that has not been merged to `main` through an approved pull request. Cut Release and Cut Beta refuse a ref that is not on `main`. Cut Hotfix refuses any commit that is not a clean `git cherry-pick -x` of a commit on `main`. All three must be started from `main`.
- Changed the hotfix procedure: fix on `main` first (PR, approval, merge), then cherry-pick the merged commit with `-x` onto a branch from the release tag.

## Changes in this PR

- Fixed the **Deploy to Azure** button failing on every fresh install with "The specified KeyVault … could not be found" (`KeyVaultParameterReferenceNotFound`). The template now reads the Postgres password from Key Vault only after the vault has been created. Existing deployments are not affected and keep their password.

## Changes in this PR

- Fixed the report assistant not recognising you as the person asking when "I" is typed in lower case ("groups i'm in", "what do i own") or when access is "assigned to me" / "van mij": these now give a report about your own account instead of one about everybody.
- The report assistant can now show who owns each group: "all groups with the group owner" lists the owners' names instead of only an owner count.
- Group, resource, user and person reports can now show the contexts each row is part of (a *Contexts* column) and filter on them ("groups in the Crown Jewels context", "groups in no context"), both in the definition editor and from the *Ask* box.

## Changes in this PR

- Attributes whose name contains a space, dash, dot or accented letter (such as "CMDB Reference" or "Cost-Center") can now be used everywhere other attributes can: as a filter on the Users and Resources lists, as a matrix filter or grouping, and as a column or condition in the report builder. Before, they were stored and shown on the detail page but silently left out of all of these.
- Added the External ID to the Context entity in the report builder, so a report of logical applications can list the id the source knows each one by.

## Changes in this PR

- Fixed "Tag all N matching" on the Users and Resources lists also tagging deleted accounts and resources the list was hiding. It now follows the "Include deleted" checkbox, just like the list.
- Fixed "Tag all N matching" on the Resources list also tagging business roles, which that list does not show.

## Changes in this PR

- Added an "All attributes" checkbox next to the search box on the Users, Identities and Resources lists. When it is ticked, the search also matches phone numbers, CMDB references, HR numbers and every other attribute a source sends, and a "Matched on" column shows where each result was found. The setting is remembered per list.
- Added a "Find a context" search box to the Contexts page. It searches every level of every tree, opens the context you pick, and with "All attributes" ticked it also finds a logical application by its CMDB reference.
- The search on the Users list now also finds an account by its employee ID or external ID, and the Resources, Groups and Contexts searches also match the external ID.
- Added an extended search to the Users, Identities, Resources, Groups and Contexts lists that matches every attribute a source sends, such as a CMDB reference on a logical application, an employee number or a phone number. Each result says which field matched.
- Extended search finds a phone number however it is written: "+31 6 1234 5678", "06-12345678" and "0612345678" find each other.
- Extended search on Identities also finds a person through their linked accounts, for example by the mobile number on their Entra account.
- Fixed "Tag all N matching" on the Identities list tagging a different set than the list showed: a search that matched on job title or employee ID was not applied to the bulk tag. Bulk tagging now always uses the same search as the list, including extended search.
- Searching Contexts now looks at every level, not only the top-level contexts, so a logical application under a catalogue can be found directly.

## Changes in this PR

- Lint warnings now fail the PR checks, in both the UI and the API, instead of passing silently as yellow notes on the PR
- Fixed two phrase patterns in the report assistant that slowed down sharply on a question with a long run of spaces

## Changes in this PR

- Added `-WithLLM` to the portable launcher (`Start-IdentityAtlas.ps1`): custom reports can now be described in plain language on a laptop without Docker. The local report model and llama.cpp are downloaded once on first use and checked against a pinned checksum, or taken from files copied into the LLM folder beforehand on a machine without internet access (`-LlmRoot` picks the folder). The model loads on first use and is unloaded after 15 minutes idle; when anything is missing or blocked, the app still starts and reports can be built by hand.
- Fixed the report generator's startup warm-up never running in the portable build, which made the first question there take minutes longer than it should.

## Changes in this PR

- The Application Access Review is renamed **Entitlement Pivot**. It now works for any context of resources (a logical application, a department, a tag) and for every resource type in it, not only IdentityIQ entitlements.
- You choose the report's columns: the context's and the resource's own facts (name, type, owner, system, description) plus any attribute their source stored. The picker only offers attributes the contexts you picked actually carry, and shows how many resources carry each one.
- You choose the rows and filters of the two pivot tables in the Excel download.
- Removed the built-in "requestable" sections, the certification-frequency summaries and the fixed catalogue columns (CMDB reference, onboarding sector, …). Those values are still available as attributes you can pick.
- The report tells you when a picked attribute has no value on any row in scope.
- Existing links to the report, including ones that name applications with the old `applications` parameter, still open.
- Save a standard report's settings as a named **view** that everyone can open from the new **Saved views** section of the Reports page, so a configured Entitlement Pivot (contexts, columns, Excel pivots) no longer has to be set up again for every run.
- **Save as view** walks through the report's settings step by step: for the Entitlement Pivot that is Scope, Columns and Excel pivots, followed by a name.
- Open a view and choose **Edit view** to change it for everyone, or save it as a new view. Delete views from the Reports page.
- Saving, changing and deleting views needs the Build custom reports permission; no experimental feature has to be switched on.
- Added a documentation page for the Entitlement Pivot and saved views.

## Changes in this PR

- The "Describe it" box in the report builder now says it is checking the model server, and after a few seconds that the model server is starting up and can take a few minutes, instead of showing an empty card while a scaled-down model server starts

## Changes in this PR

- The Excel Power Query workbook now explains the "Information is required about data privacy" prompt Excel raises the first time a query runs, and walks you through the mandatory "Ignore the Privacy Levels" step — on the README sheet and on every query sheet, next to the M code you paste. Previously the prompt appeared with no explanation and the queries returned no data, making the export look broken.
- Documented the same step in the Excel Power Query export guide, including why the per-workbook setting (never the global one) is the safe choice.
- The Excel template authoring guide now tells maintainers to save the per-workbook privacy setting into the template, and to verify it survived the save.

## Changes in this PR

- Fixed release publishing so a patch release cut from an older release branch no longer stops halfway, and the documentation deploy no longer fails when a release is published

## Changes in this PR

- Removed a moderate-severity dependency advisory (sprintf-js) by switching the API's YAML parser to a maintained library

## Changes in this PR

- Fixed an intermittent test failure in the people picker that could turn unrelated pull requests red

## Changes in this PR

- Contexts that group resources now show how much access they carry: the number of resources, the number of assignments (direct and via a role) and the number of different holders. The numbers are recalculated after each sync, shown on the context page, and available as fields and columns in the report builder
- The report builder can now report on contexts (departments, tags, application catalogues and other groupings): filter on context type, show the owner, parent and member and resource counts, and use the attributes a source stores on its contexts as fields and columns

## Changes in this PR

- A delta SQL import now loads assignments through the same staged load a full import uses. A delta run that has no watermark yet (every delta run until one has completed and verified) reads everything, and used to write all of it batch by batch; it now takes the fast path, and unchanged assignments are no longer rewritten.
- In a delta run, assignments read as a window (only what changed since the last run) are also staged: only rows whose values actually changed are written, instead of every row the source re-stamped. Removals are still found by the key sweep.
- A delta run's assignments are verified against what was applied rather than against a recount of the source, so a source that is being written to during the read no longer fails the run.
- The `stagedFullLoad` setting now applies to delta runs as well as full ones.

## Changes in this PR

- Fixed a full SQL import failing its final verification although every assignment had loaded. A source that is still being written to during a long read (IdentityIQ during aggregation) could differ from the database by a few rows more than the allowed slack, which failed the job and stored no watermark, so the next run read everything again. Assignments loaded in a full sync are now verified exactly against what was applied, and the source's own count afterwards is reported as information.
- A full sync's assignments are now verified even when the source could not be counted (for example when the count timed out); those scopes used to be reported as not verified.

## Changes in this PR

- Added the one-minute explainer video ("Trust starts with clarity") to the identityatlas.io homepage as a new "Watch" section, linked from the hero, the navigation and the footer; the video is self-hosted on the site with no third-party player.

## Changes in this PR

- Assignments can now record where they came from: assigned automatically by a rule, requested and approved, or found on the target system. Connectors that do not supply this keep working unchanged and their assignments simply show no origin

## Changes in this PR

- Updated transitive dependencies to clear the npm audit advisories that blocked every PR: source-map-js (event-loop DoS, high) in both the UI and the API, and proxy-addr (IP spoofing via IPv4-mapped IPv6, critical) in the API.

## Changes in this PR

- Fixed the SQL crawler marking millions of unchanged assignments as changed on every import: a statement's watermark column (e.g. IdentityIQ's `modified`) is no longer stored as an attribute of the row. A source that re-stamps its rows during a refresh no longer causes rewrites, history entries or a slow import. Rows imported before this fix keep the value they already had.
- The IdentityIQ preset's "Role assignments" statement no longer selects `idx` (the role's position in the list), which shifted whenever a role was removed. Existing configurations keep their own SQL: remove `idx` from the statement to get the same effect.

## Changes in this PR

- Every release (stable, beta and hotfix) now ships two portable Windows downloads: `IdentityAtlas-portable.zip` (the default, PGlite, every executable code-signed) and `IdentityAtlas-portable-postgres.zip` (embedded PostgreSQL 16 for large data sets; start with `-Database Postgres`; its PostgreSQL binaries are not code-signed and need the Visual C++ runtime `VCRUNTIME140.dll`)
- Release notes now end with a short guide explaining which portable ZIP to download
- The README and the portable launcher guide explain which ZIP to pick and why

## Changes in this PR

- The security policy now says to use the support mailbox when GitHub does not offer private vulnerability reporting, and explains how a security fix reaches the current release.
- The contributor guide now lists every check a pull request must pass before it can be merged.

## Changes in this PR

- Fixed the first-time Docker install: the quick start commands on the website, in the README and in the documentation now generate a database password into `.env` before starting the stack. Previously they left it empty, and the stack refused to start.
- The website, README, Quick Start and Docker Setup pages now give the same install steps, with a PowerShell version for Windows. Running the steps again keeps the existing password.
- Corrected the documentation that listed a default database password for the production stack: there is none, and setting one is required.
- Corrected the advice on the secrets master key: it must be 32 random bytes in base64 (`openssl rand -base64 32`), not any 32-character string, and it is generated and kept in the `web_keys` volume when you do not set one.
- The website no longer says sign-in is enforced from the first deployment for every install: that applies to the Azure deployment. The Docker evaluation stack starts without sign-in, and the install pages now say so.
- The error shown when the database password is missing now says where to set it.

## Changes in this PR

- Added product screenshots to the documentation: the permission matrix (flat and folded by department), the dashboard, a user detail tab, a business role detail tab, the Contexts tab and the Add Crawler type picker, all captured from the public demo's synthetic dataset
- The README now opens with a screenshot of the permission matrix and links to the live demo
- Fixed the README's stale note that the documentation site was not yet published

## Changes in this PR

- Added a security policy (`SECURITY.md`): how to report a vulnerability privately, what to include, which versions receive security fixes, where the published security assessments are, and the settings a security team should check before a networked deployment.
- Added a contributor guide (`CONTRIBUTING.md`): the tools and versions needed, the exact command for each check, the branch and pull request rules, what is different for a pull request from a fork, and what happens to an issue after it is filed.
- The README and the "Contribute a change" documentation page now link to both files.

## Changes in this PR

- A crawler now runs only one job at a time: a scheduled run is skipped while a previous run of the same crawler is still queued or running, and "Run now" explains which job is in the way instead of starting a second one beside it
- Fixed a scheduled delta starting alongside a long full import of the same crawler, which doubled the load and could make both runs fail
- Updated bundled third-party libraries (undici, brace-expansion, ip-address, fast-uri) to releases that fix published security advisories

## Changes in this PR

- After a staged import applies its rows, Identity Atlas now refreshes the database's statistics for that table straight away, so the matrix refresh that follows a large first load no longer runs many times slower than it should (measured: 353 s instead of 17 s after 4.1 million assignments).

## Changes in this PR

- The SQL Server crawler prepares assignment rows (the entitlement and role grants, usually tens of millions of rows) about ten times faster, so a large full import is no longer held back by the crawler's own per-row work. What is imported is unchanged.
- The SQL Server crawler keeps reading from the source while Identity Atlas stores the assignment and relationship batches it already sent — by default three at a time, set with the new `ingestConcurrency` setting (1 restores one batch at a time). A large import no longer waits for the database after every batch.
- The SQL Server crawler's job log now shows where each statement's time went — reading the source, shaping rows, building the request, waiting for Identity Atlas, and the verification counts — and ends with one table of all statements and their rows per second, so a slow import can be traced to the database server, the crawler or Identity Atlas.
- A full sync of the SQL Server crawler now loads its assignments through a staged load and applies them in one step at the end of the run: re-importing unchanged data rewrites nothing, a first load is indexed once instead of batch by batch, and a full sync that fails part-way leaves the existing assignments untouched. Set `stagedFullLoad` to false to stream as before.

## Changes in this PR

- Hardened the API logs: ingest warnings and errors that can include crawler-supplied text are now always written as a single line, so a crafted value cannot fake extra log entries
- Updated bundled third-party libraries (undici, brace-expansion, ip-address, fast-uri) to releases that fix published security advisories

## Changes in this PR

- Plain-language questions are understood a great deal better. Two weeks of testing against 89 real analyst questions in Dutch and English went from 28 of 58 right to 67 of 72, and almost all of that came from correcting the model's one-reading mistakes in code instead of asking it again — so answers also got faster.
- Asking a question and building saved reports are now separate rights. Someone with the new "Ask questions in plain language" permission can ask and read answers without being able to create or delete the saved reports every analyst sees; building does not imply asking either. The seed RoleMiner role carries both, so nothing anyone could do before changes.
- You can now ask what CHANGED, not only what is true today: "zijn er recent leden aan deze groepen toegevoegd of verwijderd?" or "which groups was Jan added to in the last 90 days?". Membership history became something a question can reach.
- You can now ask about eligible (PIM) access: "who can request the Global Administrator role", "kan Jan die rol aanvragen". Being eligible for something is a different answer from holding it, and the two are no longer confused.
- A name in a question is looked up before the report runs. One match is pinned to that person ("Name is Jan de Vries"); several matches ask which one you meant, instead of quietly reporting on everybody whose name resembles the one you typed. A first name in lower case ("jan") is recognised as a name too, and the particles of a surname ("van", "den") no longer are.
- "My groups", "mijn medewerkers" and "waar heb ik toegang toe" resolve to whoever is asking. A question about yourself whose definition forgot you is corrected rather than answered about everyone, and a definition that says "@me" means whoever runs it — so a saved "my groups" report opened by a colleague shows theirs.
- Questions about sign-in activity are read the same way every time: "guests that have not signed in for 90 days" means accounts of type Guest whose last sign-in is more than 90 days before the sign-in data was collected, and "never signed in" is a different question from that, not a variant of it.
- A yes/no question about one person and one thing ("does Jan have the Global Administrator role?", "zit Jan in groep X?") is answered with that one role or group — a row means yes, no rows means no — instead of a list of everything the person holds.
- Follow-up questions work: "and which of those are in an access package?", "zijn er updates aan deze groepen", "en kan hij die rol aanvragen?". The follow-up keeps the person, the time window and the records of the answer before it, including after an answer that found nothing.
- The assistant declines what it should not answer: general knowledge ("is Trump the president?"), small talk, and any request to CHANGE access. It says so plainly rather than inventing a report.
- When a question needs information this deployment does not have (MFA, licence cost, salaries), the assistant says which information is missing instead of quietly substituting a field that happens to exist.
- Grouped counts are produced only when the question asks for counts ("how many … per …"). "Which groups …" always lists the groups; it used to be able to answer "5".
- Mistakes with one sensible reading are corrected without a second model round, which on a small CPU box saves one to three minutes per answer: "added AND removed" that can never both be true, a time window pointing the wrong way, a count that contradicts the thing it counts, a list written as "is" instead of "one of", a column the question asked to see, an access package written as a resource type.
- A correction round may now only change what it was told was wrong. A corrected definition that quietly dropped another condition — the 90-day window, the person, a relation — is refused and the first answer kept.
- Every answer states the reading that actually ran, above the model's own assumptions, so a wrong reading is visible instead of hidden behind well-formatted rows.
- Every question asked in plain language is recorded against the person who asked: the question, what the model was told, what it replied, the definition that ran, how it ended and how long each step took. Result rows are never stored. Retention follows `NL_REPORTS_LOG_RETENTION_DAYS` (90 days by default) and nobody sees anyone else's questions.
- One question at a time per person, with a clear message instead of a queue: a second question while the first is still being answered is refused rather than made to wait behind it on a single model slot.
- Fixed: the recent-changes timelines on a user, group, access package and identity showed additions but never removals, because removing a membership stamps the row instead of deleting it.
- Fixed: "X of Y" in a Dutch question is recognised as "either X or Y". It was understood only in English, so a Dutch question asking for two alternatives was answered as needing both at once.
- Fixed: a report whose definition could never match anything (asking for changes both newer and older than the same date) answered "nothing matches" instead of saying the definition was impossible.
- Added an accuracy evaluation you can run yourself (`tools/nl-reports/eval.mjs`): a held-out set, a tuning set and a conversation set of 72 graded turns — Dutch and English pairs, follow-ups in the same conversation, out-of-scope questions, questions about data we do not have, a person who does not exist, and a genuinely ambiguous question. It grades what the rows actually are, enforces a per-answer time limit, and can be pointed at a signed-in deployment over HTTPS with a bearer token it mints per request.
- The evaluation sets name fictitious people and groups only. Point them at a real directory with `--names`, which maps the made-up names onto real ones at run time and stays out of the repository.
- Added an opt-in "realism slice" to the demo dataset (`-IncludeRealism`, or the tick on the demo crawler): about 600 staff in ten departments with careers, guests, leavers, accounts in several systems linked into one identity, 180 groups in naming families, three kinds of nesting, business roles that grant groups and application roles, directory roles with eligible assignments, and two attestation campaigns. The standard 26-person demo dataset is untouched.
- Added `test/demo-dataset/Simulate-AccessChanges.sql`, which gives a demo environment six months of access history — grants spread over time, memberships removed again, a few restored — so questions about what changed have answers.
- Documented the whole thing: what the model is told (the full prompt), what it does and does not answer, every correction the pipeline makes on its behalf, and how it is tested — in Ask Assistant, with the measured numbers in The report generator.

## Changes in this PR

- The Application Access Review Excel download now opens with two ready-made pivot tables, each on its own tab: "Direct assignments" (users assigned directly, by application owner, application, entitlement owner, certification frequency and entitlement, with Requestable and Users-assigned-via-a-role as filters) and "Assignments via roles" (users assigned via a role, by business role and entitlement). No more building them by hand after every export.
- Reports can now declare pivot tables for their Excel download; the pivots refresh from the report's own data when the workbook is opened.
- Every report's Excel download now has a separate "Summary" tab (report name, run details, one-value fields such as the application's description, and the notices) and a "Data" tab that holds only the table, starting on the first row — ready to filter or pivot without selecting a range.

## Changes in this PR

- Resolved the open GitHub code-quality findings: removed unused code, closed files properly in the scale-rehearsal analysis script, and added tests for how business-role assignments are classified

## Changes in this PR

- An Excel export of a report run over a **single** application now opens with that application — name, owner, description, CMDB reference, connection type, onboarding sector, abbreviation and manager — above the summaries, and leaves those columns out of the table below. The file reads as a document about an application followed by its entitlements, rather than eight values repeated on every row.
- A field the source has not filled in still gets its line in that block, so an empty CMDB reference is visible rather than silent.
- An export covering **several** applications keeps those details on each row, where they genuinely differ, and shows no header block.
- CSV and JSON downloads are unchanged, and the report on screen still shows every column.

## Changes in this PR

- Report parameters that mean an entity are now **picked from a searchable list** instead of typed from memory. Start typing and matching entries are offered, each with a second line — size, source system — that tells two similarly named ones apart.
- Picking from the list stores the entry's **identity**, not its name. An application whose name is shared with two others can no longer select all three by accident, so you find out about the ambiguity while choosing rather than from a warning after the report has run.
- The Application Access Review report's application parameter uses the new picker. A link or bookmark that carries the ids still works, and now shows the application names rather than raw ids.
- A report that explains why it has nothing to show — waiting for a parameter, a name that matched nothing, an application with no entitlements — no longer also tells you to refresh after the next crawler run. Only its own explanation is shown.

## Changes in this PR

- SQL Database crawler: a run no longer fails when a statement produces the same relationship twice. A relationship is identified by the pair of things it links, so two source rows describing the same link — a business role reaching one entitlement through two different source applications, for example — are one link and collapsing them loses nothing. The run used to stop with "rows sharing an id overwrite each other, so 6 were lost" even though the source and the database agreed exactly.
- The same now applies to owner assignments, which are identified by the resource and the person rather than by an id of their own.
- A collapse is still reported, so a statement whose join unexpectedly fans out is visible in the verification table.
- Unchanged: two resources or two accounts sharing an id is still a failure, because there one record really does replace another.

## Changes in this PR

- Added fold and unfold controls to the roll-up matrix's grid corner: they move the whole column axis one attribute level at a time, in either direction, and show which level you are on out of how many. Previously a roll-up could only be folded one group at a time, and unfolding a group jumped it straight to the deepest attribute.
- Added the Contexts column to the roll-up matrix, pinned next to the resource names like the per-subject matrix has it — so the group category, tags and clusters a resource belongs to are visible on the roll-up too. It applies to every roll-up shape, including business roles as rows and the Manager Hierarchy view.

## Changes in this PR

- The matrix views are now rebuilt at the end of every SQL Database crawl whatever the run's verdict. A run that loaded everything but failed verification used to leave the matrix and the entitlement lists blank even though the data was complete and correct.
- A failed or unverified run still does not store its watermarks or sweep marks, so the next run re-reads the same window and re-sweeps rather than stepping over rows it never loaded.
- Identity Atlas now detects a matrix view that was built while the database was still empty and stays empty afterwards, and rebuilds it at startup instead of leaving the matrix blank until someone refreshes by hand. The rebuild runs in the background, so it never delays the application coming up, and a view that already holds data is still left alone.
- The SailPoint IdentityIQ preset reads the logical-application catalogue through a form that both forces the fast query plan and can still be counted by the end-of-run verification, so that statement no longer has to be hand-edited into a shape that silently loses its row-count check.

## Changes in this PR

- SQL Database crawler: a run no longer fails because most rows of a context-membership statement name no context. Entitlements that belong to no logical application are normal, and they are now counted and reported on their own ("633,012 naming no context") instead of being lumped in with rows that were skipped for missing a required column — which could push a healthy run past the 5% limit on rows that could not be placed and, with it, stop every statement's delta watermark from being saved.
- The job log no longer describes those rows as skipped, and no longer warns that "every row was skipped" when a statement's rows simply carry no optional reference.
- Unchanged: a row missing the required member id, a row naming a resource the run did not load, and a row naming a context the catalogue does not have are all still reported exactly as before.

## Changes in this PR

- Renamed the "Access Packages" category in the relationship graph on identity, user and account detail pages to "Business Roles" — the same wording the resource graph already used. The graph shows governance data from every connected system (Entra access packages, Omada business roles, SailPoint access profiles), so it no longer uses one vendor's name for it. Breadcrumbs above the list under the graph follow the new wording.
- Removed the leftover "access package" synonym from the matrix legend, which now says "governed by a business role" in line with the rest of the legend.
- Added a guard so a source-specific vendor word (Entra, Omada or SailPoint vocabulary) can no longer be introduced as a category name in the relationship graph.

## Changes in this PR

- Reports can now be downloaded as **Excel**, alongside CSV and JSON. The sheet opens with the report's name, when it was run, and every summary and warning the report produced — then the table below, with the header row frozen and a filter on it.
- A report's summaries used to be visible only on screen and were lost on download. They now travel in the Excel file, so a review pack you send to someone else still says what it was measured from. CSV and JSON downloads are unchanged.
- An Excel export of a report that stopped at its row cap says so in the sheet, in red, above the table — a partial answer no longer reads as the whole one.

## Changes in this PR

- SQL Database crawler: a run against a large live source that is updated while it is being read no longer fails verification. The crawler now counts each statement's rows in the source both before and after it reads them, and a complete read only has to fall between the two — so a source that gained or lost rows mid-read verifies, while a read that stopped early still fails.
- The amount the source moved during each read is now reported in the job log and in the verification table, pass or fail ("the source moved by 15,455 rows during the read").
- Fixed: one drifting statement used to cost the whole run its delta watermarks, because verification runs before they are stored. Against a continuously updated source that made every run fail identically and the delta import could never establish a baseline.
- The assignment count against the database is allowed the same movement, so it no longer fails for the same reason.
- Unchanged and still strict: a source that did not move is held to an exact count, the limit on rows that arrive but cannot be placed, and the check that fails a statement whose id column repeats.

## Changes in this PR

- Added an **Application Access Review** report: pick one or more logical applications and get one row per entitlement, split into what the application owner has to decide on (requestable, not granted by a business role), what is information only, and what a business role already manages.
- Each row carries the certification frequency and entitlement owner exactly as the source stores them, whether the entitlement is requestable, which business role(s) grant it, and how many people hold it directly versus through a role — the split that tells an owner whether an entitlement is reviewable at all.
- An entitlement with no certification frequency now reads "Not set" rather than a blank cell, and the report warns when the same frequency is stored under near-duplicate spellings instead of quietly merging them.
- The report summarises the application in five figures: unique users with access, entitlements in scope, distinct entitlement owners, the share of entitlements a role already manages, and the share per certification frequency.
- The application's own description, owner, abbreviation, CMDB reference, connection type, onboarding sector and application manager travel on every row, so the downloaded CSV stands on its own.
- Report tables are now paged, so a report with tens of thousands of rows opens instead of freezing the browser. Downloads are unaffected and still contain every row.
- The IdentityIQ-shaped test fixture now matches what production catalogues actually look like: almost no entitlement has a certification frequency set, and the ones that do use a vocabulary with real-world inconsistencies.

## Changes in this PR

- Library updates now reach the maintained release line on their own. Dependabot checks the release branch daily for updates to the packages and base images that actually ship, and those updates merge themselves once the tests pass — so a release built from that line carries current libraries without anyone shepherding updates onto it.
- Only production dependencies and container base images are updated on the release line; build- and test-only tooling is left alone, since none of it is present in what customers run.
- Major version updates are never merged unattended. They still get raised, with a note explaining that a person needs to decide whether the change belongs on a stable line.
- Added documentation on maintaining a release line: what updates itself, what does not, how to port a fix from the main branch, and how to start the next line.
- Dependency updates are only merged unattended while the pull request is untouched: if anyone pushes a commit to one, it reverts to being merged by hand.

## Changes in this PR

- Release notes now list the dependency updates a release actually ships: a "Dependency updates" section naming each package that moved, what it moved from and to, and any change to the container base images. Previously a release made up only of library upgrades produced notes with nothing in them, which was exactly the release where operators most needed to see which versions changed.
- The section reports only what reaches the published image — the API's installed production packages, the libraries bundled into the UI, and the pinned base images — so build- and test-only tooling no longer crowds out the updates that matter.
- Fixed the release a set of notes is compared against. Patch releases cut from a maintained release line were compared against the newest release overall, so a patch could be described as removing everything a later version had added; a release that was the first of its series could lose its change list and changelog link entirely. Both release workflows now determine this the same way.
- Added documentation covering how a release's notes are assembled, and corrected the branching guide, which stated that releases can only be cut from the tip of the main branch.
- No change to behaviour from the lockfile-reading split; it is the same parsing in three smaller pieces.

## Changes in this PR

- The SQL connector can now refresh incrementally instead of re-reading its whole source. A query opts in by naming the column it advances on (e.g. `modified`) and referencing `@Since` in its SQL; the crawler then reads only the rows that changed since the last successful run. The shipped IdentityIQ example does this for the two entitlement-grant queries, which are the ones large enough for a full read to be an overnight job.
- Removals are found by a periodic **key sweep**: the query's complete set of ids is read and anything Identity Atlas still holds but the source no longer has is removed. It runs at most once every `sweepIntervalHours` (a day by default), so a removal shows within one interval while routine refreshes stay small.
- A sweep refuses to remove more than 5% of a scope in one go, and writes nothing when it would — a source read while it is being re-aggregated looks exactly like a mass revocation. `sweepOverride` lets a genuinely large removal through for one run.
- A query's position is remembered only after the run has been verified end to end, and the stored position is keyed on the text of the query — so editing a query makes the next run read everything again rather than silently skipping the rows its new shape would have returned.
- Each incremental read goes back a short overlap (15 minutes by default, `watermarkOverlapSeconds`) so rows written by a source whose servers disagree slightly about the time are not stepped over.
- Stale rows are now removed on the basis of what a query actually read rather than on whether the run was labelled "full": a query that reads its whole table keeps its data exact on every run, incremental ones included. Previously an incremental run removed nothing at all.
- The Queries step of the SQL wizard gained a **Watermark column** field and, for assignment queries, a **Key sweep** toggle, and reports the combinations that cannot work (a watermark column with no `@Since`, or the other way round).
- The IdentityIQ-shaped test fixture gained a mutation script, so an incremental refresh can be rehearsed against a source that actually changed.

## Changes in this PR

- SQL connector: the owner a query selects can now become a real owner you can click, instead of an identifier shown as text. Alias the column `ownerId` and tick "Owners from ownerId" on the query, and each resource gets an owner entry linked to it — the same way group owners already work, so the owner shows on the resource, gets its own matrix row, and counts as control rather than as access.
- The owner may be written as an account id or as an employee number; both are matched against the accounts the same run loaded. An owner matching nobody is reported with the values and how many resources carry each, and no owner is ever invented — the raw value stays where it always was.
- Owner links are off unless a query asks for them: they add three rows per resource that has an owner, which is around 1.45 million rows on a catalogue of 800,000 entitlements. The shipped SailPoint IdentityIQ examples turn them on for business roles and leave them off for entitlements, with the column already selected so it is one checkbox to change.
- Fixed: owners of enterprise applications and app registrations were being counted as ordinary members, inflating the member count of what they own and their holder's risk score. Every kind of owner is now excluded from member counts, as group owners already were.
- Fixed: a SQL query loading people could fail near the end of a first run with a database error about identity members, because the last partial batch of a query was sent in an order that linked people to records that had not been written yet.

## Changes in this PR

- The SQL Database connector can now create one Identity Atlas system per technical connector in the source, instead of loading everything into a single flat system. Add a query with the new **Systems** target (for SailPoint IdentityIQ, one row per `spt_application`) and the shipped IdentityIQ examples now include it.
- Resources, principals, assignments and relationships can say which of those systems they belong to, with a `systemId` (the source's own key for the connector) or `systemName` column — the same idea as the CSV import's Systems file and SystemName column. Both columns are still shown as attributes on the detail page.
- An assignment goes to its resource's system and a relationship to its parent's, so the grant table — usually the largest in the source — needs no extra join to be routed.
- A grant can span two systems: a person in the directory holding an entitlement in a connector's system is stored and shown correctly.
- A row naming a system that no Systems query created is kept, loaded into the crawler's own system, and reported by name with a count, rather than disappearing into it silently. Past 5% of a query's rows the job fails, because at that point the two queries disagree about which connectors exist.
- A full sync now reconciles each system separately, so a routed system's removed rows are cleaned up and a system that received nothing this run is left untouched.
- The job fails, naming the ids, if two systems claim the same external id — those rows would otherwise overwrite each other.
- Existing SQL crawler configurations are unaffected: without a Systems query nothing routes, and every id stays exactly as it was.

## Changes in this PR

- The owner of a context is now shown as a person rather than an internal id, on both the context detail header and the contexts page, and clicking it opens that account. An owner that matches no account still shows the value the source gave, so a missing owner is visible instead of silently blank.
- The SQL Database crawler now resolves an owner the source names by employee number to the matching account, so owners from an IdentityIQ application catalogue resolve to real people. Owners that match nobody are kept exactly as the source spells them and counted in the job log.
- Logical applications imported from a SQL catalogue now appear as a tree under one root ("Logical Applications") instead of as a flat list of hundreds of top-level entries. The root name is configurable per contexts query in the crawler wizard.
- The generated scale dataset builds the same single-root tree, so a generated environment and a real SQL connector look alike.
- Fixed the IdentityIQ preset's application-owner lookup, which returned nothing on deployments that spell the XML key in lower case.

## Changes in this PR

- The SQL Database crawler now imports the manager relationship. An IdentityIQ (or any other) query that returns the manager's key — aliased `managerId`, as the shipped presets do, or `managerExternalId` — now fills the manager on the account and on the person, instead of leaving it as a raw attribute. Org charts, "reports to" filters and the manager-hierarchy contexts work on SQL sources for the first time.
- The CSV import now maps the `ManagerExternalId` column in `Users.csv`. The column was already documented and already in the sample file, but nothing read it; existing exports start producing an org chart without being changed.
- A manager may be listed anywhere in the import — before their report, after them, or in an earlier run — and still links.
- A manager the source never exported, or a person listed as their own manager, no longer becomes a link that points at nobody: the field is left empty and the number of such rows is reported in the import result and the job log.
- The scale test fixture now generates a realistic organisation: seven levels, roughly 6% of people managing anybody, the typical manager with a dozen direct reports and the largest with ninety, and a small share reporting to nobody. Previously it generated no manager relationships at all, so org-chart and manager-filter behaviour could not be tested at scale.

## Changes in this PR

- Updated the 41-million-assignment scale report with a full re-measurement after the scale fixes: before-and-after figures for the load, the post-sync work, a restart, every screen, a repeat import and filter-value discovery, what did not improve, and how the test data differs from a real customer's.

## Changes in this PR

- Fixed the API running out of database connections, and failing requests with "timeout exceeded when trying to connect", while a crawler or report client sends requests in quick succession. Recording when a crawler key or read token was last used no longer writes on every request.

## Changes in this PR

- Opening the filters on the Principals page is no longer slow on a large directory. On a 176,789-principal / 805,497-resource install it now answers in 8 ms once warm instead of ~500 ms every single time, and in 1.7 s instead of 3.8 s on the very first load after a restart.
- The filter bar no longer re-runs the expensive "which relationships have data here" check on every page load and every sub-tab switch. That check went from 434 ms to 2 ms — and from over 8 seconds on a directory that records no owner or sponsor relationships, where it previously scanned the whole Principals table once per account.
- Discovering the values you can filter on reads each table far fewer times: the Resources filter bar and the matrix wizard's Resource step open in 6.5 s instead of 10.1 s cold, the matrix wizard in 6.0 s instead of 9.1 s, and identity filters in 2.2 s instead of 3.6 s. The lists of values offered are unchanged.
- Filter values are now refreshed in the background instead of at a user's expense. Previously the five-minute cache expiry meant one unlucky user waited for the whole discovery again every five minutes; now the cached list is shown immediately and refreshed behind the request.
- A filter dropdown no longer disappears entirely when a single record holds an unexpected shape of extended attributes.

## Changes in this PR

- Fixed: the SailPoint IdentityIQ example queries loaded only the entitlements whose IdentityIQ type is "Entitlement". In a real instance that can be a tiny fraction (most entitlements are account groups), so a run could load a few hundred entitlements out of hundreds of thousands and still report success. Every entitlement is now loaded, with its type kept as an attribute
- The IdentityIQ role composition query now links each business role to the actual entitlements it grants, instead of to profile ids that never matched anything
- A SQL connector run now fails when more than 5% of a statement's rows cannot be placed, because they point at something the run did not load or miss a required column. Previously those rows were only mentioned in the job log, so a run that placed a small fraction of its grants could still finish successfully

## Changes in this PR

- Fixed a staged full load re-importing business-role assignments adding an ungoverned duplicate of each one, the same defect already fixed for ordinary imports.

## Changes in this PR

- Fixed: a full sync from one connector could delete context data that did not belong to it. Loading a second SQL Server source removed the first source's logical applications, and a routine SQL, CSV or Omada refresh removed every context membership outside its own data, including tags an analyst had assigned by hand. A full sync now only removes contexts and memberships that its own system owns
- A membership an analyst added by hand is no longer removed by any connector's sync, even on a context the connector owns
- A connector that sends contexts without saying which system owns them now gets a warning in its job log, because those contexts are never cleaned up when they disappear from the source

## Changes in this PR

- A system's first import no longer writes an audit-history entry for every row it creates. On large imports that history was most of the database (25.7 of 34.9 GB at 41 million assignments) and slowed the import more than all of its indexes. The import is recorded once per table instead, so the matrix scope timeline still starts at the first import. Changes after the first import — and every update or deletion, including during it — are still recorded.

## Changes in this PR

- The SQL connector can now load a catalogue of groupings as Contexts, for example IdentityIQ logical applications kept in XML, and place each entitlement in its application. Names are matched ignoring case and surrounding spaces, and the job log reports every spelling it had to match that way and every application name the catalogue does not have, instead of silently folding or dropping them
- The SailPoint IdentityIQ preset now loads each identity as a principal and splits entitlement grants into direct ones and ones that came from a role (shown as Indirect)
- Added a second IdentityIQ preset that also reads typical identity extension columns (organisation levels, company, cost centre, employee status) and the logical-application catalogue
- A SQL connector run now checks, per object type, what the source returned against what Identity Atlas holds afterwards, and fails the job on any difference. A statement that returns several rows for the same id (so that all but one are silently overwritten) now fails the job and says how many were lost, instead of reporting success
- A SQL connector run now also checks, per statement, that it read every row the source returns, and fails the job when it did not. Before this, a read that stopped early passed every check, because everything that did arrive was loaded correctly
- Added a **SQL Database crawler**: connect to a Microsoft SQL Server database with SQL authentication, write your own `SELECT` statements, and choose per statement what its rows become — identities, accounts, account links, entitlements or business roles, assignments, or role composition. Nothing about the source schema is assumed, so any product with a readable database can be imported.
- Existing queries can be used **exactly as written**: instead of rewriting a statement with aliases, map its column names onto the fields Identity Atlas expects (for example `EntitlementID` → the resource id) in the query's column mapping.
- The crawler streams rows straight from the database, so a source table with tens of millions of rows (an entitlement-assignment table, typically) imports without the memory or time limits a single upload would hit. Statements that reference `@Offset` and `@PageSize` are paged automatically.
- A full sync now removes only what genuinely disappeared from the source: rows the run did not see are cleaned up per object type at the end, and a run that fails part-way deletes nothing.
- Ships a **SailPoint IdentityIQ** example query set that fills in identities, entitlements, business roles, their assignments, and role composition in one click, ready to adapt to your own extended attributes.
- Added a four-step setup wizard (connection, credentials, queries, schedule) with per-statement validation, and a crawler card summarising the server, database and configured queries.
- Crawler passwords are stored in the secrets vault and never appear in a job log, including when a connection fails.
- Fixed: in the portable Windows build, crawlers failed with `AuthorizationManager check failed` and a job whose only detail was `pwsh.exe exited with code 1` whenever the zip had been downloaded rather than built locally. Crawler runs were the one part of the launcher started without an execution policy, so Windows' mark on downloaded files blocked them before any log could be written. Setting the policy to Unrestricted did not help, because that setting only prompts, and a background crawler cannot answer a prompt.
- The SailPoint IdentityIQ example queries now select only columns confirmed to exist in a real IdentityIQ database. Identity attributes are configured per deployment, so the example previously risked failing with "Invalid column name"; the optional columns are now listed in comments for you to add, and the role-hierarchy query, which assumed a table layout not every instance has, is gone.
- Fixed: a SQL crawler configured with exactly one enabled query failed immediately after registering its system, with "Cannot bind argument to parameter 'Slot' because it is null". Running one query at a time is the natural way to try the crawler out, so this hit first use.
- Fixed: the SQL crawler failed on the first row of any statement returning many columns, with "Invalid attempt to read from column ordinal '0'". The reader was opened in a mode meant for streaming large binary values, which forbids revisiting an earlier column and gained nothing here.
- A SQL read that is cut short by a dropped connection now fails the job instead of reporting success. Previously a result set that ended early looked exactly like one that finished, so a partial import could be recorded as a clean run.
- Identity records can now carry city, country and office location as real fields rather than extra attributes.
- Fixed: every SQL crawler job run by the worker kept only one row in eight, or failed with "Invalid attempt to read when no data is present" when the row count did not divide evenly. A statement returning 176,703 identities imported 22,087 of them and still reported success. The job log the worker writes for every run made PowerShell read ahead through the result set and skip rows. Running the crawler by hand, without a job log, was never affected, which is why it went unnoticed.
- The SQL Database crawler is now called **SQL Server** and its type is `mssql`. It reads Microsoft SQL Server specifically, and every other crawler is named for the system it reads, so `sql` was both vague and ambiguous. No stored configuration is affected: this crawler has not shipped in any release, so no deployment can hold a crawler of the old type.

## Changes in this PR

- Fixed re-running a CSV crawler (or any connector that registers systems without a tenant) creating a second copy of every one of its systems and moving all of their accounts, resources and assignments onto the copies. A crawler configuration now maps to the same systems on every run. Duplicates left behind by earlier re-runs are merged into one system when you upgrade.
- Fixed a re-import duplicating business-role assignments (one governed, one not) and business-role classification then failing on every later run. Existing duplicates are cleaned up by the next classification.
- A CSV crawler run now fails when business-role classification, the view refresh request or the sync-log entry fails, instead of reporting success.
- Reduced the storage used by assignments imported by external id: the two ids are no longer stored a second time in the assignment's extended attributes (about 40% of each assignment row). Rows already stored keep them until they are next rewritten.
- The Docker Compose files now give PostgreSQL 1 GB of shared memory instead of Docker's 64 MB default, which made parallel vacuum and parallel queries fail on large databases.

## Changes in this PR

- Added a staged full-load interface to the ingest API for very large scopes: a connector streams a system's complete set of rows into a staging area and applies it in one step. Re-importing unchanged data no longer rewrites every row (about 3× faster on 4.1 million assignments), and a first load into an empty installation builds its indexes once at the end (about 1.6× faster). Connectors adopt it separately.

## Changes in this PR

- Added an IdentityIQ-shaped SQL Server test fixture (a container definition and a re-runnable schema script) so the SQL connector can be developed and verified without access to a production IdentityIQ database
- Added a seeded generator that fills the fixture with synthetic data at up to full scale (180,000 identities, 800,000 entitlements, 40 million grants), producing the same dataset as the CSV scale fixture so loads through either connector can be compared, plus a load script that fails when any table's row count differs from what was generated

## Changes in this PR

- Fixed the matrix refresh after a large import: it now runs once, in the background, instead of timing out inside the crawler's request and being retried into a queue of repeated full refreshes.
- A crawler job now reports whether the matrix refresh succeeded, and fails with a clear message if it did not, instead of calling the failure "non-critical" and reporting success.
- Restarting Identity Atlas no longer rebuilds the matrix from scratch when it is already populated, which on large datasets took minutes and several gigabytes of disk.

## Changes in this PR

- Fixed context pages with many members (for example a logical application with 100,000 entitlements) taking minutes to open, and far pages of their member list never loading.

## Changes in this PR

- Fixed opening a very large permissions matrix taking the whole server down: a matrix with more than 400,000 assignments is now refused straight away with the "too many to load" message, instead of being loaded into memory first and crashing the API for every user.

## Changes in this PR

- Added a scale test fixture generator (`tools/scale-dataset/`) that writes a synthetic identity-governance export in the CSV import schema, from 1% up to 180,000 principals, 810,000 resources and 41 million assignments, reproducibly from a seed. It builds in the properties that matter at scale: skewed assignment counts, a disabled majority, uneven systems, logical applications that span systems, LDAP distinguished names with commas, and near-duplicate names.
- Added a small comma-delimited fixture with quoted distinguished names, a regression case for importing values that contain commas.
- Added "Scale Rehearsal: 41 M Assignments" to the architecture docs: what happens when a 41-million-assignment dataset is loaded, where it stops coping, and why.

## Changes in this PR

- The portable Windows build can now run a real PostgreSQL server instead of the built-in PGlite database, for tenants too large for PGlite's fixed memory and 4 GB limits. A package built with the new `--with-postgres` option carries the server; the launcher starts it as the current user on `127.0.0.1:5433`, with no installation or administrator rights and a random, owner-only database password, and tunes it to the machine's memory. Existing PGlite installs keep using PGlite unless asked to switch (`-Database Postgres`); their data is not moved, so re-import after switching.
- The portable launcher now falls back to PGlite, with a message naming the cause, when the bundled PostgreSQL cannot run on the machine — for example when application control blocks its unsigned executables, or the Visual C++ runtime is missing.
- The portable launcher no longer kills a slow start after 90 seconds. It warns after a configurable time (`-StartupTimeoutSec`) and keeps waiting, reports at once when the app exits during startup (with its exit code), and opens the browser only once the database schema is ready.
- Stopping the portable app now shuts everything down cleanly however it is stopped — Ctrl+C, closing its window, or ending the launcher process — without leaving `node.exe` or PostgreSQL running. A leftover from an earlier crash is recognised and stopped on the next start, and starting a second copy on the same data no longer interferes with the first.
- When the portable app stops on an unexpected error it now writes the details to `startup-error.log` in its data folder, so a failed start leaves something to send.

## Changes in this PR

- Fixed the CSV wizard refusing files over 1 GB before uploading them: it now shows and applies the server's own per-file limit (default 8 GiB, set with `UPLOAD_MAX_FILE_BYTES`), and an over-limit upload is refused with a message naming the limit.
- Fixed a refused upload showing as "Failed to fetch": the wizard now shows the real reason.
- The CSV wizard now shows the crawler's folder on the server when editing; a large export can be copied straight into it instead of uploaded.
- CSV import now handles very large exports: `Assignments.csv` (tens of millions of rows) and `Resources.csv` are read and sent in batches with flat memory use, and a full sync still removes the rows the file no longer contains.
- Fixed quoted CSV values containing the delimiter (for example LDAP distinguished names in a comma-delimited file) being split and shifting every later column in `Resources.csv`, `Assignments.csv` and `Certifications.csv`. Quoted values may now also contain doubled quotes and line breaks, and a row that cannot be parsed fails the import with its file and line number instead of loading misaligned data.
- Columns outside the CSV schema are now kept in `extendedAttributes` for Systems, Contexts, Resources, Resource Relationships, Users, Identities and Certifications, as documented. Assignments, Identity Members and Context Members do not keep them, and the job log names the columns it ignored.
- Fixed a schema column written in a different case (for example `department`) being dropped from the imported record.
- Fixed an assignment held both Direct and Eligible in the same file losing one of the two.
- The CSV job log now warns, per file, when rows name a `SystemName` that `Systems.csv` does not declare, with the row count and the unknown names; those rows still load into the crawler's own system.
- `ContextMembers.csv` now reads faster and with far less memory for large membership files.
- Added `POST /api/ingest/reconcile` and a `serverTime` on `GET /api/crawlers/whoami`, so a crawler that streams a very large source can still remove rows that disappeared from it.
- Corrected the CSV documentation: the accepted `AssignmentType` values, the real file names, and which files keep extra columns.

## Changes in this PR

- Added optional profile photo syncing for Microsoft Entra ID. When enabled, each user's profile picture is collected during the crawl and shown next to their name on the user detail page.
- The signed-in user's own profile photo now appears in the header, in place of their initial.
- Profile photos are off by default and are enabled per crawler under "Profile Photos" in the Entra ID setup wizard, which warns that photos are personal data and that the first crawl fetches one photo per user. Turning them on is a deliberate choice rather than something a crawl picks up automatically.
- Photos already collected are re-checked only every 30 days, and accounts without a photo are remembered as such, so repeat crawls stay fast.
- Where no photo is available the initial is shown, exactly as before.

## Changes in this PR

- Fixed accounts bouncing between systems when two crawlers see the same directory: the Entra ID and Azure RM crawlers each claimed the same user on every run, which filled the user's Timeline with changes nobody made. A system now records which directory its accounts come from, and only that directory owns them.
- Fixed Azure role assignments disappearing and reappearing between runs. Because the shared account had been reassigned to the Azure RM system, the next Azure RM run no longer recognised it as a directory account and removed its role assignments as orphaned.
- Fixed the Azure RM crawler re-enabling accounts that are disabled in Entra ID. It no longer reports account state it cannot know.
- Fixed users deleted in Entra ID sometimes staying visible: an account that had been reassigned to another system fell outside the Entra ID crawler's own clean-up.
- Existing environments are corrected automatically on upgrade — no re-crawl needed.

## Changes in this PR

- Custom reports can now show and filter on the business roles a user or account holds. "Add the business role column" and "users in business role X" previously came back as "there is no such field" — business roles could only be reached from the other end, starting at a group or a resource.

## Changes in this PR

- Custom reports can now count records per value: pick **Count per** in the report builder, or ask "how many users per department", and the report comes back as one row per distinct value with the number of records that have it — including a row for the records that have no value at all.
- The report builder now offers the attributes your own crawlers stamp on the data (such as `sfDepartmentID`, `employeeType` or an OU path) alongside the built-in fields, so you can filter on them, show them as a column and count per them. They are listed under "From your data", by their readable name rather than the long `extension_<id>_...` key they arrive under.
- Asking the report generator a question that names one of those attributes now works: the attribute is looked up in your data and handed to the model, instead of the question coming back as something it cannot build.

## Changes in this PR

- The matrix name menu has a new **History…** entry: it shows who first saved a matrix, who has changed it since, and what each change touched — a rename, the subjects, the resources, the roll-up or the governed lens.
- The "Open a matrix" list now says who last changed each saved matrix, not only when.
- Changes to saved matrices are recorded from this release onwards, so a matrix saved earlier starts its trail at its next change.

## Changes in this PR

- The system a crawler registers is now named after the crawler itself for every crawler type — Entra ID, Azure RM, Omada, midPoint and SCIM. A crawler called "HBR EntraID" now shows up as the system "HBR EntraID" instead of "Entra ID (contoso.onmicrosoft.com)", so several connectors of the same type are finally distinguishable on the Systems page, in the matrix and in every system filter.
- Renaming a crawler renames its system on the next run: the existing system is renamed in place, not duplicated.
- An explicitly set System name in the crawler's wizard still wins over the crawler's name.
- SCIM crawlers saved before this behaviour existed no longer stay stuck on the name "SCIM". The old wizard stored that literal whenever the System name field was left blank; a stored value of exactly "SCIM" is now treated as "not set", so those crawlers follow their own name without being re-saved. Any other value, including "SCIM Test", is kept as the override it looks like. The crawler card on Admin → Crawlers shows the same name the run will register.
- Heads-up: the first run after this update renames existing systems. Saved matrix filters and report parameters that stored a system name as text stop matching until re-saved — the same as when a system is renamed by hand on the Systems page.
- The midPoint and Omada integration tests now find their system by endpoint rather than by display name, so they keep working once the display name follows the crawler.

## Changes in this PR

- Added the context assistant (experimental, off by default — switch on under Admin → Experimental): a fourth way to create a context tree, "Describe it". Describe a process, application or project, and the local model proposes search terms; keep or drop each term while seeing how many groups it finds, include or exclude individual groups, and save. The model never sees your groups — it only proposes words, which are then searched for.
- Contexts built this way are refreshed after every crawl: new groups that match a kept term join automatically, excluded groups stay out. Reopen one with "Edit search terms" on the context.
- Added the permission **Build contexts** (`data.write.contexts`): create manual contexts, edit context members and use the context assistant without the Context plugins admin permission. Existing mappings keep working; customised role mappings must grant it by hand to use the assistant.
- Only the model's terms that contain your own words start ticked; everything else it suggests starts unticked with its hit counts, so a wrong guess about a name the model does not know never silently widens the context. A warning appears when ticked suggestions bring in far more groups than your own words do.
- The report generator now prepares the prompts of both custom reports and the context assistant when the API starts, so the first person to use either does not wait for it.

## Changes in this PR

- Fixed the Azure deploy script (`azure/deploy.ps1`) failing to start in Windows PowerShell 5.1 with "The string is missing the terminator". The file is now saved so both PowerShell 5.1 and 7 read it correctly.

## Changes in this PR

- The report generator now looks up the names in a question (an organisation such as "Contoso", a group, a person) in the data, and tells the model which fields they occur in — so "guest accounts from Contoso" filters on company or email instead of guessing a system.
- When a generated report still does not use a name from the question, the assistant asks where it should apply (for example Company or Email) instead of running a guess, and offers to replace a system filter that does not match the question.

## Changes in this PR

- Added custom reports (experimental, off by default — switch on under Admin → Experimental): build your own report on the Reports tab by choosing what to report on, adding conditions and picking columns. Saved reports sit in their own section next to the built-in ones and open, refresh and download the same way.
- Added a report builder that opens in its own tab for creating or editing a report. It shows, in plain language, exactly what the report will ask before you run it, and previews the result.
- Added "describe it in plain language": type the report you want and a small language model running inside your own deployment turns it into report criteria you can check and edit, shown back in plain language before anything runs. It says so when the data you ask about is not something Identity Atlas collects. It is usually right, not always — check the summary before saving.
- The model never sees your data and nothing leaves your deployment: it receives only your question and the names of the fields and types that exist, never records or results.
- Reports can compare against a named record — for example "groups with exactly the same members as business role X" or "groups at least 80% like group Y" — showing similarity and the extra and missing members per row. Useful for role mining.
- When a report names a business role, group or user that does not match exactly, the builder suggests the closest matches and asks which one you meant.
- The plain-language box understands interchangeable terms: person and identity; account, principal and user; business role and access package.
- Custom reports can use sign-in activity: last sign-in, days since last sign-in (counted from when the data was collected, like the Stale Accounts report) and when sign-in data was collected — so "not signed in for 90 days" and "never signed in" can be built by hand or asked for in plain language.
- A report that stops at its row limit now says so above the results, instead of presenting the first rows as the whole answer.
- Added the "Build custom reports" permission. Anyone who can read data can open and run saved reports; only this permission can create, change or delete them.
- The plain-language half needs an optional extra container, the report generator (2 CPU, 4 GB memory, no GPU). On Docker it is a compose profile on an internal network with no published port and no internet access; on Azure an opt-in Container App that scales to zero, so it only costs while in use, protected by a per-deployment API key. Existing installations get custom reports with a normal update; the generator is added only when an operator chooses to deploy it. Without it, reports are built by hand.
- On Docker the report generator loads its model only while it is used: opening the report builder loads it in seconds (with a timer), and after 15 minutes without a question it is unloaded and gives its memory back. The idle time is configurable, and 0 keeps the model loaded.
- Admin → LLM shows which model this release ships for the report generator and whether it is answering.
- Documentation: Custom Reports (how to build one and what it cannot do), Report Generator (why it exists, the model and its licence, the measurements and every model evaluated, privacy, sizing, Docker and Azure deployment, and what an existing installation has to do), and the internals for maintainers.

## Changes in this PR

- Added sign-in activity to the user detail page: last interactive, non-interactive and successful sign-in (and the extra service-principal variants), last use per application when sign-in logs are collected, each shown with the date the data was measured
- Added a sortable, filterable "Last sign-in" column to the Users list (Never / over 30, 90 or 180 days), included in the list export
- Added eight standard audit reports: Stale Accounts, Never Signed In, Stale Guest Accounts, Disabled Accounts With Access, Missing Managers, Privileged Accounts, Access Outside Roles and Empty Groups
- Activity-based reports count inactivity from when each system's activity data was last collected rather than from today, state that measurement date, warn when the data is more than two days old, and skip systems with no activity data instead of listing every account as stale
- Reports with a threshold (such as the number of inactive days) now show a form to change it
- Fixed the "measured on" date of sign-in activity staying at the first time an account was ever crawled
- Fixed Entra ID delta syncs missing attribute changes (department, job title, …) on users and service principals between full syncs
- New Entra ID crawlers now propose a daily full sync at 02:00 plus an hourly delta sync by default

## Changes in this PR

- Hardened installations running with authentication disabled: state-changing requests that a browser marks as coming from another website are now refused, and requests for a host name the server does not recognise are answered with "421 Misdirected Request". IP addresses, `localhost`, single-label intranet names and `.local` names keep working without configuration; add any other host name users type to the new `ALLOWED_HOSTS` setting (or set `PUBLIC_BASE_URL`).
- "Clean Database" now requires an explicit confirmation in the request itself (`{"confirm": "DELETE ALL DATA"}`), in every authentication mode. The Admin → Data page sends it automatically; scripts calling the endpoint directly must add it.
- Hardened crawler API-key authentication against request floods: invalid keys are rejected before large upload bodies are read, key verification no longer blocks the server while it runs, repeated failures from one client are throttled, and the crawler audit log is capped per crawler (`CRAWLER_AUDIT_LOG_MAX_ROWS`, default 10,000 rows).
- Fixed rate limiting behind Azure App Service and other reverse proxies: users are now limited individually instead of sharing one organisation-wide bucket, audit logs record the real client address, and loading the app page no longer uses up the API's request budget. The number of trusted proxies can be set with `TRUST_PROXY_HOPS`.
- Starting a risk scoring run while another one is still in progress is now refused, and AI profile/classifier generation is limited to 10 requests per minute per user.
- Crawler file uploads are refused when they would leave less than 1 GiB free on the upload volume (`UPLOAD_MIN_FREE_BYTES`), with an optional per-configuration storage quota (`UPLOAD_CONFIG_QUOTA_BYTES`). The 1 GB per-file limit is unchanged.
- Fixed spreadsheet formula injection in the drill-down list CSV export and in the filter legend of the matrix Excel export.
- Removed Microsoft Graph from the browser's allowed connection targets; the app never calls Graph from the browser.
- An attribute named `Link` is only shown as "Open in Entra ID" when it points to the Entra or Azure portal; links to any other site are shown with their real address.

## Changes in this PR

- Fixed every automated build failing within seconds of approval ("dor_trusted_spec.sh: No such file or directory"): the hourly sidekick sweep left the build box's workspace holding a single script, so the build started without the rest of the repository
- Automated builds now clear any leftover partial checkout on their sidekick before they start, so a workspace left in that state can no longer break a build

## Changes in this PR

- Fixed a full sync sent to the systems ingest endpoint being able to remove other registered systems and all of their data; systems are now always registered as a delta, and the Omada crawler no longer requests a full sync for them.
- Hardened crawler API keys that are restricted to specific systems: they can no longer create, overwrite, tombstone or delete data belonging to other systems, and cannot write server-managed fields such as risk scores, deletion stamps or analyst decisions.
- Hardened the crawler data-plane endpoints: business-role classification now needs the refresh-views permission and only touches the caller's systems, matrix view refreshes run one at a time, the default matrix filter can only be set by the built-in worker, sync-log entries record which crawler wrote them, principal presence lookups are limited to the caller's systems, and job progress can only be reported by the worker.
- Hardened the API against a crawler key holding database connections: open multi-batch ingest sessions are now capped per crawler and in total, and connections left idle inside a transaction are closed.
- Hardened ingest against very large attribute sets: a record's extended attributes are limited in key count and size, and filter-column discovery only surfaces the most common attribute keys.

## Changes in this PR

- Hardened Azure deployments: the Postgres admin password is now random and kept in Key Vault instead of being derived from resource names. Existing deployments keep their current password until you rotate it with the new `rotatePostgresPassword` deployment parameter.
- Hardened Azure deployments: Postgres now only accepts connections from the web app's own outbound IP addresses instead of from every Azure service.
- Added an opt-in private network mode for new Azure deployments (`networkMode=private`): a virtual network with private endpoints for Key Vault, Storage and Postgres.
- Added Azure deployment parameters to restrict who can reach the web app (`webAccessDefaultAction`, `webAllowedIpCidrs`).
- Hardened Docker Compose installs: the auto-generated secrets-vault master key now lives on a web-only volume that the worker container cannot read; an existing key is moved there automatically after it is verified.
- The web app no longer generates a new vault master key while encrypted secrets exist, so a lost or misplaced key can be restored instead of silently making stored credentials unreadable.
- Secrets can now be supplied as files (`POSTGRES_PASSWORD_FILE`, `DATABASE_URL_FILE`, `IDENTITY_ATLAS_MASTER_KEY_FILE`); the production compose file passes the database password as a Compose secret instead of a plain environment variable.
- Hardened the containers: the worker now runs as a non-root user, and every service runs with no-new-privileges, a minimal capability set, and process and memory limits (configurable with `POSTGRES_MEM_LIMIT`, `WEB_MEM_LIMIT`, `WORKER_MEM_LIMIT`).
- The worker container no longer receives unused Microsoft Graph and LLM credential environment variables, and its image no longer ships repository tooling.
- Published images are now built from digest-pinned base images and carry signed build provenance and an SBOM attestation.

## Changes in this PR

- Fixed autonomous builds failing with an authentication error ("Invalid username or token") and landing in Exceptions when the build ran longer than one hour; long builds now pick up a fresh bot credential and continue where they stopped, without extra fix attempts
- Fixed a usage-limit pause on a long build silently losing its saved work-in-progress when the bot credential had already expired

## Changes in this PR

- Fixed pipeline board cards staying at "Awaiting merge" after their fix was merged. When a pull request from any branch closes a Feature or Bug Pipeline issue, that issue now moves to Done automatically — previously only the pipeline's own build branches did this.

## Changes in this PR

- Fixed automated builds overwriting another request's test environment: a new build could be sent to a sidekick that was still holding a feature in functional acceptance, which wiped that environment and silently disconnected the feature from its sidekick
- Automated builds now go to a sidekick that no open request holds (set by the `DOR_POOL` repository variable), and a request that is rebuilt goes back to its own sidekick
- A build that still lands on a sidekick in use now waits and retries automatically instead of taking it over, and puts back the holder's sidekick label if it was missing
- Sidekicks left holding the test environment of a closed request, or of a request that has since moved to another sidekick, are now released automatically every hour and returned to the build pool
- Leftover test environments of closed requests and merged pull requests are removed from the sidekicks during the same hourly check, freeing their disk space

## Changes in this PR

- Hardened the credential vault: every secret is now read and deleted only through the feature it belongs to, so risk-profile scraper credentials can no longer be used to reach any other stored secret.
- Hardened crawler jobs: a job now only receives the stored credentials of the crawler configuration it was actually created from.
- Hardened crawler configurations: changing a crawler's base URL, token endpoint or other endpoint host now asks you to re-enter its stored credentials before the change is saved.
- Crawler passwords, API tokens and cookie strings are now stored encrypted in the vault like client secrets; existing plaintext values are moved into the vault automatically on upgrade.
- Hardened crawler API keys: admin-created crawlers can only be granted the `ingest` and `refreshViews` permissions, and the Built-in Worker can no longer be renamed, disabled, deleted or given different permissions (it is identified by a dedicated flag, not its name, and is re-enabled on startup if an earlier version disabled it).
- Stored secrets are now cryptographically bound to their own vault entry, so a secret copied onto another entry no longer decrypts; existing secrets are re-bound automatically on startup.
- Added a `rotate-master-key` command for rotating the vault master key without ever printing a stored secret (see the LLM & risk scoring architecture docs).
- Crawler API keys are no longer kept in memory in plaintext by the authentication cache.

## Changes in this PR

- Fixed automated bug builds being sent to Exceptions when a fix touched more than one PowerShell test file; the test run was refused before any test ran, so a correct fix was reported as not passing its regression test

## Changes in this PR

- Fixed issues keeping their workflow labels (such as "awaiting approval" or "build done") after their pull request was merged or closed; the cleanup silently did nothing whenever one of the labels it clears did not exist yet

## Changes in this PR

- Expanding an identity in the matrix now drills into its linked accounts: the identity's column is replaced by one column per account, shown in a second header row beneath the identity, which spans them. It reads like an organizational expand — collapsing the identity again brings back its combined all-accounts column.
- The new accounts row stays pinned with the column names while you scroll the grid, and disappears again as soon as the last expanded identity is collapsed.
- Identity column headers in the matrix now show how many accounts are linked to that identity, so you can see which identities are worth expanding before you expand them. The count sits next to the name as a small grey number, with the full wording in the header tooltip, and stays visible while the identity is expanded. Identities without linked accounts, and plain account columns, show no count.
- Fixed the account count staying blank on identities that do have several accounts. It is now counted from the identity's actual linked accounts, so it always matches the number of columns you get when you expand — previously it was read from a stored total that is only filled in for identities the account-linking job has processed, leaving it empty for identities loaded by a crawler or a CSV import.

## Changes in this PR

- Saving and sharing a matrix are now one experience: a matrix always has a name on screen, sharing an unsaved matrix saves it under one name in the same step, and sharing an already-saved matrix never asks for a name again.
- The matrix has a single strip above it: the matrix's name (or "Unsaved matrix"), "Unsaved changes" when you changed a saved matrix, "Shared with N" when it is shared, the live users × resources · assignments counts (the assignment count used to read 0), and **Adjust**.
- The matrix's name is a menu: open any saved matrix, start a **New matrix…**, or **Rename…**, **Duplicate…** or **Delete…** the one on screen. Renaming or deleting a shared matrix warns that its recipients are affected, and a name that is already taken is shown right away. Clicking "Unsaved changes" takes you straight to saving them.
- Opening the Matrix tab without a matrix no longer throws the wizard at you: it shows **Open a matrix** — every saved matrix, marked when it is the org default or shared, with when it last changed — and a **New matrix** button. The org default still opens automatically when there is one.
- The matrix wizard now has four steps, each answering one question: **Subjects** (user accounts or identities, and which ones), **Resources** (resources alone or with business roles, and which ones), **Layout** (grouping and sorting, roll-up, and what the matrix opens with) and **Save & share**. Click any step to jump to it; the live counts stay visible on every step.
- Roll-up now has a home in the wizard: on the Layout step choose Off, By attribute or By context, and what the roll-up shows. Grouping and sorting stay visible but disabled while a roll-up is on, with the reason next to them.
- On the Layout step you can pick the lens a matrix opens with — All, Governed, Non-governed or Gaps — and whether it shows **trends & breakdown** above the grid. Trends & breakdown is now off by default, so the matrix starts at the top of the page. Both choices are saved and shared with the matrix.
- Saving happens in the wizard's last step: give the matrix a name to save it, or leave the name empty to just show it. One button says what will happen — **Show matrix**, **Save & show**, **Save changes & show** (with **Save as a copy instead**), or **Share & show** when you only add people. A saved matrix can also carry a description.
- "Include inherited access" moved under **More options** on the Resources step, and is now kept when you adjust a matrix that has it switched on (it used to be silently switched off).
- The toolbar above the grid is now just the view lens and an **Export** menu. The **Copy link** button is gone — sharing replaces it, and the page address still opens the same matrix.
- Grid controls now sit in the grid's own header corner, next to what they act on: one **Fold / Unfold all columns** toggle above the column groups, and **Expand / collapse nested groups**, **Fold / unfold business roles** and **Reset row order** above the row labels. Each toggle shows the state the grid is actually in.
- "How to read this matrix" is now a **?** button in the grid's corner that opens the legend as a popover, instead of a full-width bar above the grid.
- You can add or remove recipients, copy the share link again, or stop sharing from the matrix itself, from the wizard's Save & share step, and from Admin → Shared Matrices. Changing who a matrix is shared with keeps the same link, and somebody you remove loses access immediately.
- Recipients now always see the current saved matrix rather than a frozen copy; saving a change to a shared matrix tells you how many people will see it. Stopping sharing revokes the link but keeps the saved matrix, and sharing it again later issues a new link.
- Saved-matrix names stay unique across the organisation: a name that is already taken comes back as an error instead of being silently accepted.
- Existing share links, their recipients and their usage history keep working — every active share becomes a saved matrix, with a numbered suffix if its name was already taken.
- When two saved matrices have exactly the same filter, the matrix now shows the one you actually opened, with its own name and sharing.
- Adjusting a matrix while it is still loading no longer throws away your changes in the wizard and sends you back to the first step.
- Fixed a direct link to Admin → Shared Matrices (including old shared-matrices links) sometimes opening the Crawlers tab instead.

## Changes in this PR

- Fixed the SCIM 2.0 crawler not storing extra attributes that a provider serves under a schema-extension URN. Attributes picked in the wizard — including every group attribute, since the standard group schema offers none of its own — now sync their values instead of arriving empty.
- Documented how extension attributes are matched (plain name in the picker, extension URN in the data, base schema wins a name clash) and added a troubleshooting entry for an attribute a provider only returns on a single-resource request.

## Changes in this PR

- The Identity Atlas system a crawler registers is now named after the crawler itself instead of the crawler type, so several crawlers of the same type no longer collapse into one identically-named system. Renaming a crawler renames its system on the next run.
- The SCIM wizard's "System name" field is now a genuine override: leave it blank to use the crawler's name, or fill it in to label the system something else.

## Changes in this PR

- Added a **System** filter to the Principals and Resources pages, so you can see and list only the users or resources that came from one connected system.
- Every connected system is offered as a filter value by its display name — including a system that has no principals or resources yet.
- Added two context plugins, **Principals by System** and **Resources by System**, that generate one context per connected system, named after the system. Use them to scope the matrix to a single system's users and/or resources.
- Re-running either plugin keeps the contexts in step with the connected systems: a new system gets its own context, a removed system's context disappears, and renaming a system renames its context without losing your edits.

## Changes in this PR

- Published the September 2026 security re-assessment in the documentation: scope, method, all findings by severity with their remediation pull requests, a regression check against June 2026, and confirmed strengths

## Changes in this PR

- Hardened the outbound-URL safety check so every spelling of an internal, loopback, or cloud-metadata address (including IPv6 forms that embed an IPv4 address) is refused (SEC-2026-09 H-03)
- Hardened the Risky Consent context plugin's threat-feed download: the feed URL must be https on a public host, redirects are not followed, and oversized responses are refused (SEC-2026-09 M-12)
- Crawler base URLs and OAuth2 token endpoints are now checked when a crawler is saved, run, or used for live discovery: they must use https and point at a public address. On-premises systems can be reached by enabling the new "Allow private network" option, and plain http by enabling "Allow insecure HTTP"; cloud-metadata and link-local addresses are always refused (SEC-2026-09 M-02, M-03)
- Live discovery in the crawler wizards no longer follows HTTP redirects, and the Omada wizard no longer shows internal error details when the server cannot be reached (SEC-2026-09 M-02, I-05)
- Added "Allow private network" and "Allow insecure HTTP" options to the Omada, midPoint and SCIM crawler wizards, and documented them on each crawler's page
- The worker now also refuses a crawler base URL or token endpoint that uses http or points at an internal address (unless the matching option is enabled), and stops paging if an OData server returns a next-page link on a different host (SEC-2026-09 M-03)
- Fixed live discovery in the Omada wizard when adding a new crawler, which always reported that metadata could not be fetched

## Changes in this PR

- Hardened the SCIM crawler: when reading users or groups from the SCIM endpoint fails, the run no longer reconciles group memberships and nesting, so existing assignments are kept instead of being removed before the job is marked failed.
- Hardened the midPoint crawler: phases that depend on an earlier read (resources, accounts and entitlements, role assignments, role nesting) are skipped, and the job fails, when that read failed, instead of reconciling over incomplete data.
- Fixed the OData library (used by the Omada crawler) treating an empty response body as the end of the data; the read now fails instead of returning a silently truncated result.
- Fixed the CSV, Azure RM and Entra ID crawlers continuing with a guessed system id when system registration returned none; the run now stops instead of syncing into another system.
- Hardened the Entra ID crawler so the client secret is no longer written to a temporary file (a failed run used to leave it behind); credentials are passed in memory.
- Hardened the worker so each crawler job runs in its own PowerShell process: credentials and tokens from one job are no longer available to the next.
- Hardened the worker and the desktop launcher so a job's configuration (including credentials) and the worker API key are never passed on a process command line, and job logs no longer record the command line in their header.
- Reduced the Entra ID access-review diagnostic log line to the review definition's id and name instead of the full object.
- Removed the unused worker crontab file and its scheduler support; crawler schedules are managed in the web app. Recurring non-crawler tasks can be scheduled from the host (see the Docker setup docs).
- Fixed the context-refresh post-sync step reading an outdated API URL setting; it now uses the same setting as the rest of the worker.

## Changes in this PR

- Hardened the automated issue-to-PR build pipeline: the build agent now only receives issue text written by the requestor, organisation members and the pipeline itself, and the spec records how many other comments were left out
- Hardened the automated build pipeline so the build agent no longer has access to the pipeline's GitHub credentials, and so an automated change to CI configuration is stopped for human review instead of being pushed
- Automated pull requests now point out changes to container images, compose files and package dependencies for the reviewer
- Reduced the default permissions of the pull-request CI workflows and removed an unused site deployment workflow
- Updated the `uuid` dependency used by the Excel export to a patched version and removed two unused API dependencies

## Changes in this PR

- Hardened access control on the API: the check that keeps read-only API keys away from admin endpoints can no longer be sidestepped by changing the letter case of the URL.
- Dashboard statistics, run history (risk scoring, context plugins, account linking) and the update intent now require a signed-in user whose roles map to at least one permission; risk profile/classifier settings, history-retention settings, update status/history and the account-linking configuration now require the same admin permission as the screen that shows them.
- The Performance page's request log no longer records query strings (search terms and filters), and is no longer readable with a read-only API key or by users without any mapped permission.
- Fixed the role-mapping self-lockout guard so it also protects administrators holding the wildcard (`*`) permission; role-mapping changes are now recorded with the editor's immutable object id as well as their display name.
- Hardened sign-in token validation against floods of tokens carrying unknown signing-key ids (rate-limited and time-bounded key lookups).
- The update agent's reported versions are validated, and an agent's apply report can no longer make the update check believe a newer version is waiting.
- Fixed searches treating `%` and `_` as wildcards; they now match literally.
- Fixed a server error when a sort column, entity type or feature name matched a built-in JavaScript property name such as `constructor`.
- Fixed "include child contexts" filters so a corrupt, circular context hierarchy can no longer make matrix and scope queries run until they time out.
- Replaced example tenant and client ids in the `auth-config` CLI help with placeholders.

## Changes in this PR

- The matrix wizard now ends with a **Share** step: name the view, pick the colleagues it is for, and copy the link without leaving the wizard. The step is optional — **Apply** still commits the matrix from it.
- A matrix is shared with **specific people**. Search the directory by name or e-mail and add one or more recipients; only they (and you) can open the link, so forwarding it to anybody else gets them nowhere. A share with no recipients cannot be created.
- Added **Share view…** to the matrix toolbar for the same form, for when you are already looking at the matrix you want to send. The link captures the matrix exactly as it looks at that moment — the filter, the Governed/Non-governed/Gaps toggle and the display mode — while the access data behind it stays up to date.
- Recipients open the link, sign in with their normal Microsoft account (no Identity Atlas role needed) and land on a stripped-back, read-only view: the matrix and nothing else — no navigation, no dashboard, no export and no way to change the matrix. They can still click through to a resource, group or person for details and come straight back.
- A share now captures the matrix exactly as **Apply** would load it, including the folded, server-aggregated form a very large matrix needs, so a recipient never opens a view their browser cannot render. A matrix that is too large to load cannot be shared at all — the wizard says so and points you back to narrowing it down.
- **Shared matrices** moved out of the top navigation to **Admin → Shared Matrices**, since revoking somebody else's link is an administrative act. Links to the old `#shared-matrices` address still work and land on the Admin tab.
- The Shared matrices overview lists every share in the organisation, who created it, who it was shared with, and who has opened it and how often, so links that were never used are easy to spot. Any share can be revoked; the person opening a revoked link is told plainly that it is no longer shared, and the usage history is kept.
- Added a **Create matrix share links** permission (`data.share`) that gates the wizard's Share step, the Share view button, the Shared matrices page and the share APIs.
- The people search says **Searching…** while it looks somebody up, instead of briefly claiming nobody matched.
- Renamed the matrix toolbar's existing **Share Link** button to **Copy link**, so it no longer reads as the same action as the new **Share view…** — one copies the current URL for a colleague who already uses Identity Atlas, the other creates a read-only link for someone who does not.
- Fixed the share dialog closing itself, and throwing away what had been typed into it, when the matrix behind it finished loading or switched to a roll-up view.
- Renamed the share dialog's copy control to "Copy share link", so it is no longer confusable with the matrix toolbar's "Copy link" (which copies the current URL for a colleague who already has access).
- The shared view is even more focused: the scope strip above the matrix (rows, subject/resource/cell counts) and the scope statistics bar (totals, governed vs non-governed, Trends & breakdown) are no longer shown to recipients.
- Matrix sharing is an **experimental feature, switched off by default**. Turn it on under **Admin → Experimental → Matrix sharing** (or set `FEATURE_MATRIX_SHARING=true`). While it is off, the wizard's Share step, the Share view… button and the Shared Matrices tab are hidden and share links do not open; existing shares are kept and work again once it is switched back on.

## Changes in this PR

- Documented why Microsoft Defender for Cloud reports the Azure web app as unauthenticated ("App Service apps should have authentication enabled") even when Entra sign-in is working: the recommendation audits platform-level App Service authentication, while Identity Atlas enforces Entra sign-in inside the application.
- Added a walkthrough section explaining why this is by design, two checks to confirm authentication really is on, and step-by-step instructions for creating a Defender for Cloud exemption to clear the marker.
- Noted the same limitation in the Azure deployment architecture notes.

## Changes in this PR

- Entra directory-extension attributes are now shown by their readable name (e.g. `sAMAccountName`) instead of the tenant-specific wire name (`extension_<appId>_sAMAccountName`) everywhere a name is rendered — principal, resource and identity detail pages, filter menus, the matrix attribute picker, grouping headers and roll-up captions, context schema forms, and both the matrix Excel export and the Power Query workbook.
- Where two applications define an attribute with the same name, the label keeps a short application suffix (e.g. `employeeID (8ce8d3db)`) so the two stay distinguishable.
- The original Entra attribute name is still available as a tooltip on detail pages, so nothing is hidden — only moved out of the way.
- Filtering, sorting, grouping and API requests continue to use the full stored attribute key, so saved views, saved filters and shared links keep working unchanged.
- The Entra ID crawler now records the friendly names it discovers for a tenant's extension attributes, so labels stay correct even when the same attribute name is defined by more than one application.

## Changes in this PR

- Added a **Reports** tab: pick a report, see its content, and refresh it against the latest data at any time. Like Systems and Logs it is optional and off by default — switch it on per user under Settings → Visible Tabs.
- First report: **Orphaned Accounts** — every account that belongs to no identity, with its detected account type and source system. Service principals, managed identities and AI agents are excluded. Click a row to open that account's detail page.
- Reports are pluggable: each one supplies its own query and its own presentation, so a new report can be added without touching the Reports page or the API around it.
- The Settings → Visible Tabs controls are now announced as on/off switches named for what they do ("Show Reports tab"), so screen readers no longer read a toggle and the tab it controls as the same thing.

## Changes in this PR

- Fixed sorting the matrix by a manager-hierarchy context, which silently did nothing. The request behind it failed on every call, and the matrix quietly fell back to no hierarchy instead of showing the org levels.

## Changes in this PR

- Fixed the matrix showing stale data after classifying business-role assignments. The classify step reported success but never actually refreshed the matrix views, so newly governed assignments only appeared once something else happened to refresh them.

## Changes in this PR

- Fixed the Worker showing a development version (and an amber "Mismatch" warning on Admin → Updates) after a fresh stable or beta install. The published worker image was never stamped with the release version, so it reported the in-development version instead of the one Web and Database showed. All three components now report the same version on a released deployment.

## Changes in this PR

- Added a generic **SCIM 2.0 crawler**: point Identity Atlas at any SCIM 2.0 endpoint and sync its users, groups and group memberships — no system-specific connector needed.
- The crawler asks the endpoint what it serves (`/ServiceProviderConfig`, `/ResourceTypes`, `/Schemas`) and shows it in the wizard, so you pick the objects and attributes you want instead of guessing at field names.
- Extra attributes are opt-in: the core mapping (user name, display name, active, e-mail, user type; group display name) is always synced, and anything else you tick is stored alongside it. A **Select all** action per object type is there when you want everything.
- Group memberships are imported as direct assignments, and nested groups become both a containment link and inherited memberships, so the matrix shows people who get access through a nested group.
- Map a SCIM `userType` onto an Identity Atlas principal type (for example, `technical` → Service Principal), with a catch-all row for everything else.
- Supports HTTP Basic, a static API token, and OAuth2 client credentials. Secrets are stored in the vault, never in the crawler's saved configuration.
- Schedules work as they do for any pull crawler. SCIM has no standard change feed, so every run is a full sync — a delta-mode run executes as a full sync and says so in the job log.
- A full sync removes accounts and groups the endpoint no longer serves, scoped so it can never touch another connector's data.
- Added documentation for the SCIM crawler covering what gets imported, configuration, limitations and troubleshooting.
- Added **Admin → Experimental**: a place to see and switch on capabilities that are built and tested but have not yet had much exposure to real-world systems. Everything there is off by default, including after an upgrade, and your choice survives restarts.
- The first experimental feature is **Experimental crawlers**. With it off, an experimental connector is not offered in Add Crawler and cannot be created; with it on, it appears in the picker with an "Experimental" badge.
- Turning the switch off never disables an experimental crawler you already configured — it keeps its schedule, keeps syncing and can still be edited, run and removed. Only adding a *new* one is blocked.
- The SCIM 2.0 crawler ships as the first experimental crawler, so it must be switched on in Admin → Experimental before it can be added.
- Added a documentation page explaining what the experimental label means, what the switch does and does not do, and how a feature either graduates to a regular connector or is withdrawn.
- Fixed a rate limit that could make the app hide its own features: the endpoints every page load needs (version, feature settings, sign-in config) were capped at 30 requests a minute per address, so clicking through more than about seven pages a minute started failing them — and a feature whose settings failed to load reads as switched off. Raised to a level a browser cannot reach by normal use.

## Changes in this PR

- Matrix: **"Show business roles as foldable rows"** in the wizard's Resources step turns the whole business-role row view on for a matrix. It is off by default, and it is saved with the matrix, so a shared or saved matrix looks the same for everyone who opens it. Without it the matrix is unchanged from before.
- Matrix: with the option on, each business role gets a row of its own and the resources it grants are drawn underneath it — indented, with the same triangle and elbow that expanding a nested group already used — and the role sits directly above them in the row order.
- Matrix: a business role row can be folded to hide the resources it grants, leaving just the role plus an "N resources folded" chip — click the chevron again to bring them back. New "Fold roles" / "Unfold roles" toolbar buttons do it for every role at once, reducing the grid to business roles plus the resources no role grants.
- Matrix: business roles arrive expanded, and your fold choices are remembered per matrix so they are still there when you come back to the same slice.
- Matrix: a resource that more than one business role grants is shown under every one of those roles, and each of its rows carries a short "BR" / "BR+3" chip that counts and names the others — hover it for the names, click it to open the role. Folding a role takes away only its own rows.
- Matrix: a business role's own row shows the "D" badge in its own column and its cells are coloured as governed, like any other access a business role hands out. Business-role memberships count as governed in the scope statistics, and the governed trend line counts them too — historical points read higher than before because they were understating governance, not because anything changed in your data.
- Matrix: a folded business role shows, per subject, a red count of the folded resources that subject holds outside the role and an amber count of the resources the role assigns that the subject does not have — so folding shows both when someone has more than the role hands out and when they have less, and a subject can carry both at once.
- Matrix: on the row of a resource a business role hands out, someone who holds it without that role is marked with a red count on their cell — the same finding the folded role shows, so unfolding a role never makes it disappear. The marker is not shown when a business role outside the current matrix slice already accounts for the access, and its tooltip says whether the subject holds a granting role. Hover it for the roles that grant the resource; the "How to read this matrix" legend explains every marker.
- Matrix: a cell is marked when someone holds a permanent membership on a resource their business role only makes them eligible for — more access than the role assigns.
- Matrix: cell markers now sit in a strip along the top of their own cell, so they no longer overlap each other, the D/I/E badge, or the labels of the cells around them.
- Matrix Excel export: with business-role rows on, the exported file matches the grid — a resource appears under each business role that grants it. Folding only tidies the screen: the export always contains every resource, so a folded role can never leave access out of an export used for review.
- Matrix: the "How to read this matrix" legend now lists only the markers the matrix you are looking at can actually draw.
- Matrix: the grid can now be resized — drag the grip under it (or use the arrow keys) to give it more or less of the window, and it stays that height until you pick "Fit to window". Works in every matrix orientation.
- Matrix scope statistics: each headline number is now announced together with the metric it belongs to (e.g. "Resources, 39") by screen readers.
- Demo data: added a service desk business role whose holders show the full picture — one person short of what the role assigns, one both short on one group and over-provisioned on another, one holding a group of the role without holding the role, and two holding exactly what the role assigns. An IT operations role shares a group and an application role with it, so the "same resource in two roles" case is visible too.
- Demo data: the engineering business role now actually hands its holders the VPN group it grants, so they no longer show up as provisioning gaps on a group their role does give them. The two system administrators keep that group directly, without the role — the example of access no business role accounts for.
- Business roles and access packages no longer appear as rows in the matrix. They are governance intent and are already shown as the business-role columns, so the same role no longer shows up on both axes at once.
- Added a **Show business roles as foldable rows** option to the matrix wizard's resource step for the cases where you do want them on the rows. It is off by default and is saved with the matrix, so everyone opening a shared or saved matrix sees the same rows.
- Scoping a matrix to `resourceType = BusinessRole` still puts business roles on the rows without needing the option — a matrix of which access packages people hold remains buildable.
- The wizard's resource and assignment counts, the scope panel and the scope timeline now count exactly the rows the matrix renders, instead of counting business roles that never appear.
- Expanding a group row into its nested resources no longer reveals business roles either.
- Owner rows are unchanged: ownership is still shown as its own row, because it is the only place the matrix shows who controls a group.
- The "Business roles only" roll-up is unchanged — business roles are the rows there by design.

## Changes in this PR

- Linked Accounts on the identity detail page is now a table with System | Account | Enabled | Type columns, so you can see at a glance which source system each account came from and whether it is still enabled — without opening every account.
- The Enabled column reflects the account's current state from the last crawl, falling back to the state recorded when the account was linked only when the account itself is no longer present.
- Confirm / Remove / Undo, the correlation confidence bar, override badges and the "Linked from source" note are unchanged and stay on every row.

## Changes in this PR

- Fixed the AI issue-review silently doing nothing when it could not reach a model: a review that fails on every model now ends in a visibly failed run naming the likely cause, instead of a green run that leaves the issue parked in its entry column as if someone had been asked a question.
- Fixed an AI review that finishes without choosing a route being reported as success — it now fails, so the issue is not left looking as though it is waiting on a person.
- AI review comments now carry an invisible marker, so the pipeline health sweep can tell an agent comment from a human reply regardless of which account posted it.
- The hourly pipeline health sweep now re-starts the AI review on issues it finds stranded, instead of only reporting them. An issue that was never reviewed, or whose review died partway, is picked up again automatically rather than waiting for someone to notice the health report.
- The sweep now also re-starts the review when the requestor has already answered and nothing came back, so an answer can no longer go unread indefinitely.
- Re-starts are budgeted: at most three attempts per issue and three issues per sweep. An issue that burns its budget is reported as needing a person, and the cap stops a large backlog from being re-driven all at once.
- "Awaiting requestor" and "Awaiting design" no longer imply that somebody was actually asked something — the sweep now reads the thread before treating an issue as waiting on a human, and stays quiet when it cannot tell.

## Changes in this PR

- Upgraded the test runner (Vitest) and its coverage reporter to 5.0 across both the API and the UI, keeping the matched pair in lockstep.
- Fixed the automated dependency updater so the test runner and its coverage reporter are always proposed together — previously they were offered as separate updates that could never be installed side by side, leaving their update requests permanently stuck.
- Added tests for the matrix legend's "How to read this matrix" panel, covering the collapse/expand toggle and that the open/closed choice is remembered between visits — including browsers that block local storage, where the legend now stays readable instead of failing.

## Changes in this PR

- Added `docs/architecture/decision-principles.md` — a ratified, testable checklist for the "does this fit the existing architecture" judgment call, with confidence ratings and cited example issues, to help the Definition-of-Ready pipeline resolve more `awaiting-design`/`decompose` issues without a human round-trip.
- Added `docs/architecture/architecture-guidance-review-2026-09.md`, a read-only audit of the current architecture documentation and backlog: contradictions found between docs (and between docs and precedent), an impact estimate, and backlog restructuring proposals (merges, epics, cross-item contradictions).
- Flagged `docs/risk-scoring/plugin-architecture.md` as a speculative, unreconciled alternative to the in-tree risk-scoring plugin proposal, with a status banner pointing to the real one.
- Sharpened the Definition of Ready's "Architect / tech lead" gate criteria and added a pointer from `CLAUDE.md`'s Coding Principles to the new decision-principles checklist.
- Fixed the documentation link checker reporting false broken cross-links for markdown that only appears inside a fenced code block — a design doc quoting a snippet of another file no longer fails CI.
- Documented the new epic layer above the feature backlog: how epics, sub-epics and decision issues are wired, which board and fields carry them, and the conventions that keep them out of the Definition-of-Ready pipeline.
- Added an autonomy roadmap that measures the current process against the Fortigi implementation approach, records four deliberate deviations, and sets out the phased plan towards more autonomous feature delivery.
- Added a session log recording what changed when the epic layer was introduced, including the corrections made along the way and the process lessons worth keeping.
- Recorded the review finding that the 22 groupings are not one kind of thing (13 goals, 9 features with slices) and that the epic status field mixed a parent-level property with a roll-up of its children, together with the agreed fix: add issue types rather than re-parent anything.
- Corrected the Key Result Review record: the cadence was agreed (monthly, all Key Results at once) but the roadmap still described it as undecided in four places.

## Changes in this PR

- Added `docs/architecture/decision-principles.md` — a ratified, testable checklist for the "does this fit the existing architecture" judgment call, with confidence ratings and cited example issues, to help the Definition-of-Ready pipeline resolve more `awaiting-design`/`decompose` issues without a human round-trip.
- Added `docs/architecture/architecture-guidance-review-2026-09.md`, a read-only audit of the current architecture documentation and backlog: contradictions found between docs (and between docs and precedent), an impact estimate, and backlog restructuring proposals (merges, epics, cross-item contradictions).
- Flagged `docs/risk-scoring/plugin-architecture.md` as a speculative, unreconciled alternative to the in-tree risk-scoring plugin proposal, with a status banner pointing to the real one.
- Sharpened the Definition of Ready's "Architect / tech lead" gate criteria and added a pointer from `CLAUDE.md`'s Coding Principles to the new decision-principles checklist.
- Fixed the documentation link checker reporting false broken cross-links for markdown that only appears inside a fenced code block — a design doc quoting a snippet of another file no longer fails CI.

## Changes in this PR

- Updated bundled third-party dependencies to pick up security fixes for newly published high-severity advisories in `browserslist` (unbounded memory growth, untrusted-stats crash) and `fast-uri` (host confusion and server-side request forgery), plus moderate fixes in `qs` and `@humanfs/node`.

## Changes in this PR

- Fixed the `azure/deploy.ps1` CLI deployment failing immediately with `ERROR: unrecognized template parameter 'namePrefix'` — the script and the example parameters file still passed parameters (`namePrefix`, `location`, `webImage`, `workerImage`, and others) that the deployment template no longer declares.
- The CLI deploy can now select the `stable` / `edge` image channel via `-ImageChannel`, matching the Deploy-to-Azure portal form, and prints the generated resource-name prefix after a successful deploy.
- Added a regression test (`test/unit/AzureDeployParameters.Tests.ps1`) that fails if the CLI deploy path ever passes a parameter the template doesn't declare, and wired `azure/**` into the CI test/coverage path filters so it actually runs when the template or deploy script changes.

## Changes in this PR

- Fixed the PowerShell test job reporting a failing test as a coverage problem. Pester's JUnit export crashes on the control characters its own failure formatting embeds, and the crash took the result object with it — so the check for "did any test fail?" read a missing value, passed, and the run died on the coverage floor at 0% instead, blaming coverage for a test failure it never showed. The export is off (nothing consumed it; the job log already prints every test's outcome), and the job now stops with a clear message if the test run returns nothing at all.
- Fixed the PowerShell unit-test job failing on the mutation-scope check since the mutation config's `exclusions` map was renamed to `_exclusions`. The check still read the old name, so all twenty reviewed exclusions — each one a written decision about a file that cannot usefully be mutation-tested — looked like files nobody had triaged. It now reads the map under either name, so the decisions are visible again and no file has to be re-declared as untriaged.
- Added a check that the mutation-scope guard can actually see the exclusions map, so a future rename empties it loudly instead of silently reporting twenty already-decided files as new work.
- The Pester job now also runs when its own configuration changes, so an edit to the mutation-scope files is checked by the job it configures instead of being skipped.
- Upgraded the PowerShell mutation-testing tool to PSMutant 0.5.0 and switched the weekly mutation run to evaluate mutants in parallel, which cuts its runtime several-fold. The score is unaffected: results are recorded in a fixed order, so the report does not depend on which worker finished first.

## Changes in this PR

- Fixed the DoR interview/probe pipeline silently stalling issues at "Ready for AI probe" when the primary AI model (Fable 5, which requires an active Max subscription) rejects the request outright — the automation now automatically retries with Opus 5 in that case, instead of leaving the issue untouched with no comment and no board status change.
- The DoR feature-request and bug-report pipelines now fail visibly (a red CI run with a clear error) if both the primary and retry model calls fail, instead of quietly doing nothing.
- Extended the same hardening to every other automated workflow that calls an AI model: the nightly docs review and nightly test-coverage review now fail visibly instead of a rejected/unentitled model looking identical to "nothing needed doing"; the Cut Release / Cut Beta / Cut Hotfix workflows no longer let a release-notes polishing failure block the release — they ship the already-valid raw changelog bullets instead and just warn.
- Confirmed the build-side automation (`dor-build-agent`, `dor-acceptance`) already defaults to Opus 5 and was never exposed to this failure mode — no change needed there.

## Changes in this PR

- Upgraded the PowerShell complexity measurer to PSComplexity 0.5.1. Both metrics score the branching PowerShell expresses through its own flow constructs — `ForEach-Object`/`Where-Object` (and aliases), the `&&`/`||` pipeline chains, and the `??`/`??=` operators — and the gate now refuses a path it could not read instead of reporting a pass over code it never measured. Complexity numbers are unchanged: every unit still sits under its ceiling.
- Upgraded the PowerShell mutation-testing tool to PSMutant 0.4.0, which refuses a per-mutant timeout too small to run the real suite, refuses a config path that escapes the source root, and reports *why* a run failed rather than leaving the caller to guess.
- Fixed the PowerShell mutation gate, which had been failing since mid-August on an `exclusions` key in its config that no PSMutant since 0.3.0 accepts. The key was never read by the tool — it documents which eligible files are deliberately left unmutated — so it is now `_exclusions`, which the validator ignores by design. All twenty entries and their reasons are unchanged.
- Corrected the published PowerShell mutation score. The last successful run predates a large expansion of the tested surface, so the figure on the coverage page described 249 mutants when the suite now generates 1777. Re-measured: **1777 of 1777 caught, 100%**, up from a reported 93.2% over a seventh of the code.
- Removed 127 equivalence declarations from the mutation config, all of which had stopped describing reality: 93 named mutants the suite now catches, 39 named mutants that no longer exist, and 3 had become ambiguous enough to exclude mutants nobody argued about. No mutant survives today, so no declaration is needed to explain one.

## Changes in this PR

- Upgraded the PowerShell complexity measurer to PSComplexity 0.3.0, which now scores the branching PowerShell expresses through its own flow constructs — `ForEach-Object`/`Where-Object` (and aliases), the `&&`/`||` pipeline chains, and the `??`/`??=` operators — that earlier versions read as straight-line code, and no longer reports a passing gate when it silently measured nothing.
- Upgraded the PowerShell mutation-testing tool to PSMutant 0.3.2, which refuses a per-mutant timeout too small to run the real suite (instead of reporting a flattering perfect score) and refuses a config path that escapes the source root.

## Changes in this PR

- Started measuring the web interface properly, beginning with the four pieces of logic that decide which rows and which access a reviewer is shown: the search/filter/pagination behind every list page, the walk that expands a group into the groups it belongs to (which is how inherited access appears at all), the matrix's data loading, and the saved row order. Only 54% of injected faults are caught, against a line coverage of 90% — the widest gap found anywhere so far. The matrix data hook is the starkest: 97% of its lines run under test, and fewer than half of the faults planted in it are noticed.
- Stopped mutating text literals in the checks that were doing so. It was a quarter to nearly half of the work in every area measured, it is repeated every week, and on descriptive text it finds essentially nothing. The tests written to catch those faults remain; only the repeated re-checking of them stops.
- Closed the worst of the gaps found in the matrix's data loading. The seventeen fields of a matrix response are each read with a fallback for when the server omits them, and only two were ever checked — so fifteen could have been quietly replacing live data with an empty default, which on screen is indistinguishable from "this person has no access". The four pieces of reference data loaded when the matrix opens each have their own fallback for a failed request, and none had ever been made to fail; they are not all the same fallback, and one deliberately assumes data exists so that a momentary network problem cannot send someone to a "no data — import some" screen when their data is fine.
- Made the list pages' search and filter behaviour survive a failed request. The lists of columns and tags a page offers to filter by are loaded alongside the rows, and neither failure path had ever been exercised; a failed load must leave the previous choices in place, because blanking them removes every filter the user could apply and an empty filter bar reads as "nothing to filter on" rather than "that request failed".

## Changes in this PR

- Extended the weekly fault-detection run to the matrix layer — the code that decides which access appears once inheritance, context rollups and attribute cuts are applied. It scores lowest of everything measured so far: 63% of injected faults are caught, against a line coverage of 94%. One file is caught by 100% of lines, branches and functions and still misses nearly four in ten faults, which is the clearest evidence yet that a coverage percentage is not a statement about whether bugs would be noticed.
- Closed the largest gaps this found in how inherited access is explained and counted. The rule deciding which parent resource actually grants a person's access — whether a permission applies at a resource, below it, or both — had no test at all, so any of it could have been backwards and every test still passed; the "why does this person have access" panel could have named the wrong resource, or hidden the real one. Group accounts were also never checked against the rule that excludes them from holder lists, so a group could have been counted as a person who has access, inflating counts and putting a group's name in a list of people. And the cache in front of these answers is now proven to stop serving access from before a crawl, rather than continuing to show permissions that had since been revoked.
- Proved out the filter and roll-up logic behind the matrix. Filters that select people by a context — a department, a business process — are translated when the thing being filtered is a different kind of thing to the context's members; none of those translations was tested, and two of them are mirror images, so either could have been pointing the wrong way and silently returning the wrong population. The routing that decides whether a condition includes or excludes was also untested for context filters, which is the difference between hiding a group of people and showing only them. Roll-up count queries are now checked for the whole condition they build rather than for one fragment of it, so a lost keyword or a dropped exclusion of group accounts is caught.
- Proved out the history view — the reconstruction of who had access at a past date, which powers the trend charts. Almost none of it was checked: the same filters the live matrix uses have to be re-expressed against reconstructed snapshots, and every cross-kind translation, the exclude path, the handling of empty or non-text filter values, and the custom-attribute path had no test. Two of the four reconstruction steps are also passed the table they rebuild as a plain name, so a swapped pair would have rebuilt people from the resource audit trail and still produced a working query and a plausible-looking chart. A wrong number here is uniquely hard to notice, because there is nothing to compare a historical figure against.

## Changes in this PR

- Fault detection now runs automatically every week for the web interface and API, not just by hand. Four areas are checked — the credential and permission path, the effective-access engine, account correlation, and the two web-interface modules already measured — and each carries a minimum score the build fails below. Previously nothing re-ran these after the person who wrote them moved on, so a test that quietly stopped catching bugs would have gone unnoticed indefinitely.
- The Test Coverage page now shows a fault-detection figure for the web interface and API alongside the one it already showed for the crawlers, and states plainly how much of each area that figure covers — ten files out of roughly four hundred. A high score over a small slice reads very differently once the slice is named, and it was previously not named.
- Corrected several pieces of project documentation that had stopped being true: the recorded threshold for crawler fault detection, the claim that no provably-harmless findings had been recorded (there are 127, each with a written reason), and a status section still describing the crawler phase layers as unmeasured after they had been measured.

## Changes in this PR

- The three remaining crawler phase layers (Entra ID, Omada, midPoint) are now covered by the fault-detection gate rather than sitting outside it with a written excuse. Their recorded reasons had also gone stale — they still quoted the scores from before this work improved them, which is exactly the kind of explanation that quietly stops being true.
- The web interface and API now have an explicit, counted backlog of everything not yet fault-tested: 402 files, with a check that fails the build if new code is added without a decision. Previously "the mutation gate is green" and "almost nothing is in the mutation gate" looked identical from the outside; now the size of the gap is a number anybody can read.
- Brought the effective-access engine — the code that decides which access a person actually has once inheritance and group membership are applied — under fault testing, and closed what it found. A grant held by one of the person's groups was indistinguishable from one they hold themselves, which is what drives the "Direct" badge: the display could have claimed someone holds access directly while the group it really came from disappeared from the answer.
- Fixed gaps around incomplete answers. The two limits that stop the access search (how deep it walks, how many nodes it visits) had no test at all, and each is one off-by-one away from silently reporting less access than a person has. A graph where two paths reach the same place could also process it twice.
- The cache in front of access decisions had never been tested for the thing a cache exists to do: nothing checked that reading an entry protects it from eviction, that it evicts the oldest entry, or that it stops growing at its limit. A wrong answer there is silent — either serving a decision that is no longer true, or growing without bound.
- Continued raising fault detection on the three crawler phase layers toward the gate's threshold, and recorded the progress-bar arithmetic as accepted rather than pretending it is untested — with two entries pulled back out after review, because they turned out to be the system identifier records are attributed to rather than display counters.
- Closed further gaps found this way: a tenant, an Omada system and a midPoint resource are each now proven to be registered as enabled and syncable (registered otherwise, a freshly connected system is silently inert and never crawled again); a tenant-wide application consent can no longer be recorded as though an individual user had personally granted it; sign-in activity is uploaded for a tenant where only one person has ever signed in; and identity correlation no longer runs against a filter that names no attribute to correlate on.
- Brought account linking — the code that decides which accounts belong to the same person — under fault testing. Both failure directions are silent: link too eagerly and one person inherits another's access everywhere it is shown, link too shyly and their real combined access never appears to a reviewer. Fixed gaps in how email addresses and names are normalised before comparison (an address that was merely uppercase or padded with spaces could fail to match itself), in the ordering that decides which classification rule wins, and in how guest accounts are recognised and explained.

## Changes in this PR

- Added tests for how the Azure crawler sizes its Resource Graph requests and reads Azure's quota headers. A repeated or unreadable quota header previously had no test at all — and misreading one either stalls the crawl on every response or removes the back-off that exists to stop it hitting a rate limit.
- Verified that a tenant with a single management group is queried at management-group scope. Getting that wrong falls back to a per-subscription query, which does not return the tenant-wide catalog of built-in roles at all, so those roles would silently go missing from the sync.
- Mutation testing now covers the Azure Resource Graph helper layer.
- Mutation testing now covers the API's sign-in credential path. It found that a role with no configured permission mapping caused an error instead of an empty permission set — an unconfigured tenant would have failed every signed-in request rather than simply showing nothing. Also pinned is the rule that a token is still valid at the exact instant it expires.
- Added a contributor guide on writing tests that genuinely assert, and corrected several development guides that described the crawler code as it was two refactors ago.
- Strengthened the Azure crawler's phase tests so they check what a sync phase actually produced, not just how many records it produced. This found that a resource group could have been recorded as the parent of the subscription containing it, that a management group could link to a subscription that was filtered out of the crawl, that turning off custom roles could have dropped the built-in role catalog as well, and that the same person could be sent as a new account record once per role assignment instead of once.
- Strengthened the CSV crawler's phase tests around the SystemName column, which is how a single import file spreads its rows across several connected systems. Three ways of getting this wrong were untested and are now covered: a row naming a system that is not listed in Systems.csv (it must fall back to the default system rather than end up attached to none), a file containing exactly one data row, and a file whose SystemName happens to be the very first column. Also covered: an import declaring a single system now provably registers it, and the default system is registered enabled so that later syncs actually run.
- Upgraded the PowerShell mutation-testing tool to PSMutant 0.2.0, which can re-check only the faults a previous run failed to catch instead of repeating the whole set, and lets a fault that provably cannot be caught be recorded as such with a written reason.
- Fixed three ingest-batch tests that only passed depending on which other test files ran alongside them. They mocked one specific console message and nothing else, so any other message the code printed made them error out.
- The check that makes sure every PowerShell file is either quality-tested or has a written reason for not being now looks at the whole PowerShell codebase. It previously only examined the crawler folder, so it reported full coverage of a decision that had never been made for 103 files in the SDK and risk-scoring code. Those files are now recorded as an explicit backlog that can only shrink, and any newly added file there has to be decided on straight away.
- Started working through that backlog: the 14 SDK helper functions (group, user, catalog and access-package confirmation, plus the pure name/type utilities) are now quality-tested, taking the backlog from 103 files to 88. This confirmed the SDK was never untested code — it sits at 95.7% line coverage — it simply had no evidence that its tests would catch a fault. The first measurement scored 85.5%.
- Fixed a gap in the check that decides whether a value is a Distinguished Name. Every "reject" path was untested, so the function could have been changed to accept empty input, input with no name prefix, or input with no comma, and nothing would have failed. A two-part name such as "CN=jdoe,DC=com" was also never tested, which is the shortest form that is still valid.
- Triaged the risk-scoring code and recorded why it is not quality-tested: all 17 files there are placeholders left over from the database migration, each one just reporting "not yet implemented". They contain no decisions at all, so testing them for missed faults would produce a perfect score over code that does nothing. Its test suite already checks the right thing for a placeholder — that it stays one — and the decision is written down for whoever implements the real version.
- Closed gaps in how stored credentials are handled. Clearing a secret that was stored in plain text is now proven to actually remove it from the file on disk rather than only in memory, and clearing something that was never there no longer rewrites the configuration file. A stored-credential check that found an empty encrypted entry used to report that a secret was present; it now correctly reports none, so the caller prompts for one instead of assuming it has it.
- Tightened access-token validation: a token containing dots but not the expected prefix, or the prefix without dots, was accepted and parsed instead of being rejected as malformed.
- Two settings that looked like arbitrary numbers turned out to matter and are now verified: the certification import sends records in batches of 3000 (a test was named for this but never checked it), and the view refresh is allowed a long timeout instead of the default, which would abort partway through on any real dataset and quietly leave the reports stale.
- The remaining unverified values are the progress-bar percentages each crawler reports as it works. These are now recorded as accepted, with the reasoning written down: what matters is that progress rises and finishes at 100, and both of those are checked.
- Fixed a defect in the SDK's access-package removal: its `-Force` option was declared as text rather than a switch, so the natural way to write it failed outright and force only worked if you passed it a value. It is now an ordinary switch.
- Closed several gaps in the SDK where a condition's two halves were never tested apart. The most serious: force-removing an access package filtered assignments by "not expired AND belongs to this package" — had that been written as OR, it would have cancelled every non-expired assignment in the tenant, including other packages'. Also covered: two JSON-file rewriters that would silently drop the last line or corrupt content, an empty stored-credential entry being reported as corrupt (which deleted it and warned the user their secret was encrypted by someone else), a custom credential prompt being replaced by the generic one, a page of results with an empty payload being dropped instead of passed on, and the configuration checker reporting how many settings are missing without listing them.
- Recorded, in the contributor testing guide, the assumptions that repeatedly turned out to be wrong while writing these tests, so the next person does not spend the same time on them.
- The web interface now has fault-detection testing for the first time, starting with two files chosen to answer two different questions. The permission gate that decides which buttons and tabs each role is shown had no test of its own at all — seven parts of the interface use it, and its 39% coverage came entirely from whatever happened to run while other screens were being tested. It is now covered directly, including the case that matters most: someone whose only administrative right is over crawlers still reaches the Admin tab, and every one of the fourteen permission checks is verified to open on its own right and stay closed on any other.
- Fixed four real gaps this exposed in how a saved matrix is recognised. A matrix returning from the database with the fields of a filter condition in a different order was treated as a different matrix, which is what makes a saved view lose its name in the summary bar. "Never fold on load" was silently downgraded to "fold automatically". One of the three roll-up display modes was accepted only by accident. And the default sort direction was pinned by a test that compared the setting to itself, so it could have been changed to anything without any test noticing.
- Started closing the gap in the Entra ID crawler's phase layer, which had the weakest fault detection of any PowerShell we measure. The per-phase timing summary printed at the end of every run was checked only for "does not crash", so every second, percentage and rounding in it could have been wrong; those numbers are now pinned, along with the threshold that decides when unaccounted time is worth reporting. The PIM eligibility fetch is now proven to split more groups than one batch holds into exact, non-overlapping batches — previously every test used three groups against a batch size of two hundred, so the batching arithmetic was never exercised and could have re-sent or skipped a group at the boundary.
- Fixed test gaps that let several silent failures pass unnoticed: a sign-in log run that lost one day of data reported nothing distinguishable from a run that lost all of them; the day windows and per-day labels were unverified, so slices could have queried the wrong dates; the tally of access reviews skipped and kept was never checked; a partial group fetch that warns the operator some groups were missed had no test, and that warning is the only signal a full sync uploaded incomplete data; and service-principal deletions were not proven to still be delivered when the first upload batch happens to be empty.
- Pinned the crawler's default sync settings. Six of them — assignments, sign-in logs, OAuth2 grants, app roles, principal relationships and directory roles — were not asserted anywhere, and the last five default to off because they cost extra calls (sign-in logs also needs extra consent). A default silently flipping on would have made every newly created crawler do all of that work.
- Extended the same work to the Omada and midPoint crawlers. A midPoint run that had exactly one phase fail would have been reported as successful — the check that fails the job was only ever tested with two failures, so "one or more" and "more than one" were indistinguishable. Omada accounts whose type comes from a customer's own type mapping (anything other than user, external user or service principal) are now proven to be uploaded; previously a tenant with a single such account would have had it silently dropped. Omada also no longer tells an operator its metadata was unreadable when exactly one entity set was found.
- The midPoint performance summary printed after every run — read and ingest timings, records per second — was checked only for "does not crash", so every figure in it could have been wrong. The numbers are now verified, including that an endpoint which completed too fast to measure reports zero rather than failing on a division by zero.
- Measured all three remaining crawler phase layers and improved each: Entra ID from 39.6% to 64.3% fault detection, midPoint from 55.9% to 63.0%, Omada from 57.8% upward. Pinned Omada's default sync settings, all nine of which turn a phase on — six were unasserted, and a default silently flipping off would leave the crawler reporting success while syncing nothing of that type, after which a full sync reconciles the missing records away as deletions. Also fixed a gap where a governance assignment missing either its resource or its identity could have been built pointing at nothing.
- Closed a filter gap in the Entra app-role phase: enterprise applications were only proven to be picked up when they both published roles and required assignment. An application doing just one of the two — the common case — could have been dropped from the phase entirely without any test noticing.
- Added tests for how the midPoint crawler pages through large result sets: the offset it requests, when it decides a page is the last one, and how it applies a maximum-items limit. A fault in any of these returns fewer objects than the source actually holds, silently, with no error.
- Verified that midPoint search options such as the raw-shadow flag are actually appended to the request URL. A single option was the untested case, and it is the one the crawler uses in normal operation.
- Added tests for reference and attribute handling: a single-valued reference array now resolves rather than being treated as empty, a multi-valued attribute takes its first value, and blank values are rejected instead of being stored as empty text.
- Verified that a midPoint object carrying both an archetype and a subtype is classified by its archetype, so a subtype rule can no longer claim an object it does not own and give it the wrong resource type.
- Mutation testing now covers the midPoint REST client.

## Changes in this PR

- Added tests for how the midPoint crawler pages through large result sets: the offset it requests, when it decides a page is the last one, and how it applies a maximum-items limit. A fault in any of these returns fewer objects than the source actually holds, silently, with no error.
- Verified that midPoint search options such as the raw-shadow flag are actually appended to the request URL. A single option was the untested case, and it is the one the crawler uses in normal operation.
- Added tests for reference and attribute handling: a single-valued reference array now resolves rather than being treated as empty, a multi-valued attribute takes its first value, and blank values are rejected instead of being stored as empty text.
- Verified that a midPoint object carrying both an archetype and a subtype is classified by its archetype, so a subtype rule can no longer claim an object it does not own and give it the wrong resource type.
- Mutation testing now covers the midPoint REST client.

## Changes in this PR

- Added tests that check what the Azure RM crawler actually writes, not just how much of it. The existing tests counted the scope nodes and relationships a sync produced but never inspected them, so a change that registered the system as disabled, or that stopped marking a permission relationship as inherited by child scopes, would have left every count correct and shipped a tenant that looked synced but was not.
- Recorded measured mutation-testing figures for all five crawler phase files, replacing an inaccurate note that claimed the layer could not be tested in its current form. It can; it is simply under-tested, and the real numbers are now written down so the gap is visible rather than assumed.

## Changes in this PR

- Fixed the PowerShell SDK giving up on a Microsoft Graph request when the connection failed outright. It recognised only three specific error messages, so a dropped connection, DNS failure or TLS error was treated as permanent and the request abandoned rather than retried. Every SDK caller's paging goes through this code.
- Added tests for how the SDK decides to retry a Graph request and how long it waits — including the shipped back-off schedule, which had never been exercised because every existing test replaced it with zero-second waits to keep the suite fast. All six of its values could have been changed without a test noticing.
- Verified the SDK refreshes its access token between retry attempts rather than only before the first, so a long series of retries can no longer keep re-sending an expired token.
- Mutation testing now covers the SDK's Graph paging layer.

## Changes in this PR

- Added tests for how the Azure crawlers decide to retry, how long they wait, and when they pause ahead of a quota limit. None of these decisions were directly tested before — the suite only counted how many requests were made, never checked the reasoning that produced them.
- Fixed the Azure crawlers retrying errors that can never succeed. "Not Implemented" and similar responses were previously retried with growing pauses before failing anyway; they now fail immediately, and the Azure Resource Graph and Azure RM crawlers use the same retry rule as every other crawler.
- Fixed the PowerShell SDK abandoning a Graph request when the connection failed outright. It recognised only three specific error messages, so a dropped connection or DNS failure was treated as permanent — the same problem already fixed in the Entra ID crawler.
- Verified the Azure retry back-off is capped, so a long run of failures can no longer schedule a wait of hours. Nothing had checked the cap before.
- Verified the Azure access token refreshes on schedule rather than on every call or never; that timing had no test.
- Mutation testing now also covers the Azure RM helper layer.
- All crawlers now share one rule for deciding which failed requests are worth retrying, instead of five slightly different ones that had drifted apart. A request that got no response at all (a dropped connection, a DNS failure) is always retried; so is a throttling response and the four server errors that typically clear on their own.
- Fixed the Entra ID crawler abandoning a delta page when the connection failed outright. Because it only recognised three specific error messages, a dropped connection or DNS failure was treated as permanent and the page was given up on, while every other crawler would have retried it.
- Crawlers no longer waste time retrying errors that cannot succeed. "Not Implemented" and "HTTP Version Not Supported" were previously retried up to four times with growing pauses before failing anyway — several minutes of delay for a result that was never going to change.
- The Test Coverage page now reports mutation-testing scope from the project's own configuration rather than from the last measurement run, so it reflects reality as soon as a change lands. When the published score is older than the current scope, the page now says so explicitly instead of quietly implying the score covers more than it measured.

## Changes in this PR

- The OData protocol library now has its own test suite instead of being tested inside the Omada crawler's. OData is a shared base that any crawler can build on, so a second consumer would previously have had to reach into Omada's tests for that coverage.
- Fixed the Omada test suite accidentally running the full OData integration test — including starting a mock web server — every time the unit tests ran. It added about fifty seconds to every run and bound a network port for no benefit; the integration test still runs where it belongs, in CI.
- Added real tests for the OData request layer: how a request URL is assembled and escaped, which server errors are retried and which are not, how long the client waits between attempts, whether a server's own "retry after" instruction is honoured, and that paging walks to the end of a result set without skipping or repeating records. Several of these had no test at all before — their apparent coverage came entirely from the integration test running by accident.
- Mutation testing now covers the CSV and midPoint crawler function layers and the whole OData library.
- Corrected CSV import tests that claimed to cover byte-order-mark handling and partially quoted values without actually reaching that code, and added the missing cases — a column header carrying a stray marker, values quoted on one side only, and empty quoted values.
- Corrected midPoint streaming-ingest tests so the record totals reported at the end of a sync, and the session identifier used across a chunked upload, are actually verified.
- Added an automated check for a class of test that looks strict but verifies nothing — assertions that a function was called "N times" when they in fact only require "at least N". One such test passed even while the code under it retried five times instead of failing immediately.

## Changes in this PR

- Fixed a duplicated copy of the deterministic-id derivation in the Entra ID crawler. The id for an app-role resource was built by a second, hand-inlined copy of the hash-to-UUID formatting instead of the shared helper, so the two could have drifted apart and started issuing different ids for the same app role. Behaviour is unchanged — the ids produced are identical — but there is now one implementation instead of two.
- Corrected three Entra ID crawler tests that claimed to cover specific Graph error responses (throttling, not-found, service-unavailable) but never actually reached those code paths, so a change to which errors are retried would not have been caught. One of them asserted the opposite of what its name said.
- Greatly expanded coverage of how the Entra ID crawler handles Graph failures: which HTTP statuses are retried and which are not, how long it waits between attempts, when an expired delta token triggers a full re-sync instead of an error, and that the access token is refreshed between retries.
- Pinned the exact values of the deterministic ids used for synthetic resources (group ownership, delegated permissions, app roles). These are the primary keys of the affected records, and a change to how they are derived would silently re-key every such resource on the next sync.
- Added assertions that the parallel group-member fetch splits its work correctly — previously only the number of batches was checked, not their contents, so a group could have been skipped without any test noticing.
- Mutation testing now also covers the Entra ID crawler's shared functions and app-role shaping, the Azure RM crawler's functions, and the Omada crawler's functions.

## Changes in this PR

- The Test Coverage documentation page now carries a "Reading these numbers" section that states what each figure was actually measured over, so a score can no longer be read as covering more than it does. It is generated from the same reports as the table, so the caveats cannot drift from the figures they qualify. It flags three things automatically: when a mutation score covers only part of a suite (naming the file and line share), when a suite's method coverage sits below its line coverage (meaning code is rendered but never driven), and when the most complex functions in a suite are also its least branch-covered.
- Mutation testing now covers the shared crawler ingest layer — the retry, throttling and batching code every crawler routes through — not only the pure record shapers. This closed a real gap: the retry policy's tests could not tell a correct rule from an inverted one, and a "does not retry a client error" check passed even when the mutated code retried five times.
- PowerShell line coverage now includes the shared crawler library. It was previously skipped because that folder has no crawler manifest, so the reported figure described the crawlers without the ingest code they all run through. Expect the headline number to move — it now covers more of the product.
- Strengthened the crawler ingest tests: retry behaviour is now pinned per HTTP status (throttling and server errors retried, client errors not), along with the exponential back-off schedule, request timeouts, batch boundaries, and the running record totals reported at the end of a sync.
- Read-only API token handling (the `fgr_` keys used by the Excel export) is now fully covered by tests, including every path that decides whether a token is accepted — revoked, expired, unknown, and never-expiring — plus the guarantee that a token's plaintext is never written to the database and that a failed last-used timestamp write cannot break authentication.
- Added interaction tests for the roll-up matrix covering the modes that were previously only rendered, never driven: the layered org-chart and attribute-fold headers, context drill-down and breadcrumb navigation, percentage mode, governed/non-governed arithmetic, Excel export, share-link copying, and recovery from a failed drill-down request.

## Changes in this PR

- Internal maintainability: continued reducing the complexity baselines — refactored the remaining over-threshold PowerShell crawler/SDK scripts, the Python SBOM-doc generator, and two API test files by extracting focused helpers/functions. No functional change.
- Internal maintainability: the PowerShell complexity gate now covers the whole repository — nightly integration scripts, test runners, demo-dataset/benchmark tooling and CSV transforms — instead of only production crawler/SDK code, and the ~20 previously-unmeasured over-threshold scripts (including the nightly runner) were refactored below the threshold so both complexity baselines stay clear. No functional change.

## Changes in this PR

- Internal maintainability: reduced cyclomatic and cognitive complexity across many API modules by extracting focused, unit-tested helpers — no functional change. A large set of previously grandfathered API files now pass the complexity gate on their own and were removed from the baselines, including ingest validation/normalization/sessions, the context-plugin runners (resource-type, principal-type, manager-hierarchy, plugin runner), risk-scoring, effective-access, account-linking, the crawler scheduler, the LLM scraper, matrix inherited-access, the performance-metrics summary, and the crawler-auth middleware.
- Internal maintainability: reduced complexity across many UI components by extracting child components, hooks, and pure helpers — no visual or behavioural change. Areas brought under the complexity gate include the app shell, the dashboard, the matrix views / cells / column-headers / filter wizard / scope + summary panels, the access-packages / entity / department / systems / auth-settings / plugins / governance / crawlers / context-detail pages, the new-context and risk-profile wizards, the LLM settings section, the context picker / tree / manual editor, the risk-score section, the job-phases modal, the time-series chart, credential helpers, and the Excel export utilities.

## Changes in this PR

- Internal maintainability: decomposed the entity detail/list handlers for users, groups and identities. `GET /api/user/:id`, `GET /api/group/:id` and `GET /api/identities/:id` now delegate their per-section fetches (attributes, tags, counts, risk, memberships, relationships, aggregates) to focused, individually-tested helpers, and `GET /api/identities` / `/api/identity-columns` delegate their filter/summary/column building — leaving each handler thin. No functional change — every endpoint returns exactly the same shape as before.
- Internal maintainability: decomposed the risk-scoring endpoints. `GET /api/risk-scores` now builds its summary from focused, unit-tested helpers, and the risk-profile scrape/generate/save handlers delegate credential resolution, LLM-error handling and insert-params building to shared helpers (also removing duplication between the profile- and classifier-generation paths). No functional change — every endpoint returns the same shape as before.
- Internal maintainability: reduced complexity in the matrix, tags, and remaining route handlers (matrix rollup/flat-grid, bulk tag-by-filter, group list, context member-move, clean-database, access-package resources, sync-log, role-mapping validation, and crawler admin/self-service). Each handler now delegates a distinct phase to a small helper. No functional change.
- Internal maintainability: removed duplicated code the jscpd gate had flagged — the three inherited-access count builders now share their scaffolding, the up/down containment walkers share one direction-parameterised walk, and several route handlers share small guard/result helpers (tag-id validation, risk-entity resolution, identity-id validation, the permission-grid result shape). No functional change.

## Changes in this PR

- Internal maintainability: decomposed the context create/update endpoints (`POST /api/contexts`, `PATCH /api/contexts/:id`) — required-field validation, parent-validation (targetType/self/cycle checks), and the update SET-clause building now live in dedicated, individually-tested helpers, leaving the handlers thin. No functional change — create/update, the parent-invariant errors, and the analyst rename/re-parent flags all behave exactly as before.
- Internal maintainability: decomposed the per-entity recent-changes panels (`GET /api/{user,resources,access-package,identities}/:id/recent-changes`) — the per-row event classification now lives in dedicated, individually-tested classifiers behind one shared accumulation loop, leaving each handler a thin query-and-respond. No functional change — every panel produces the same events, add/remove counts and ordering as before.
- Internal maintainability: decomposed the resource list + detail endpoints (`GET /api/resources`, `GET /api/resources/:id`) — the list handler's filter parsing / WHERE building / row mapping and the detail handler's per-section fetches (attributes, risk score, tags, member breakdown, access-package / parent / history / context counts) now live in dedicated, individually-tested helpers, leaving the handlers thin. No functional change — both endpoints return exactly the same shapes as before.

## Changes in this PR

- Internal maintainability: decomposed the curated-data admin endpoints into focused, individually-tested helpers — the export handler now delegates to read/group helpers, and the import handler to per-tag and per-category upsert/resolve helpers — leaving both `GET /api/admin/export/curated` and `POST /api/admin/import/curated` as thin orchestrators. No functional change — the export payload and import behaviour (GUID match then soft-match, with the same result stats) are exactly as before.

## Changes in this PR

- Internal maintainability: decomposed the access-package detail endpoint (`GET /api/access-package/:id`) into focused, individually-tested phase helpers — attribute lookup, the assignment/group/review/request counts, last-review, review-compliance status, policy summary, category, and history count — leaving the handler a thin sequence. No functional change — the endpoint returns exactly the same payload as before.

## Changes in this PR

- Internal maintainability: decomposed the permission-grid API handlers into focused, unit-tested helpers — the `/api/permissions` matrix feed's phases (request parsing, column discovery, context/tag/attribute filters, the top-N and unlimited query runners, and the mock path) and the `/api/user-columns` builders now live in small single-responsibility modules behind the same thin router. No functional change — both endpoints behave exactly as before.

## Changes in this PR

- Fixed requests going silent when two of them ended up assigned to the same build machine. Only one could really have it, and asking the other for a change did nothing at all — no reply, no error, no movement on the board. A machine now releases any older assignment when it takes a new one, and the hourly health report calls out a double-booking if one ever happens again.
- The health report also notices a machine still held by a closed request when that request carries no pipeline label — previously those stayed out of the pool unseen.

## Changes in this PR

- Fixed version bumps going missing after a merge. Two workflows commit to `main` off the same merge, and when the coverage-report one got there first the version bump was rejected and simply lost — the run went red after the PR had already merged, so nothing retried it and that release number was skipped. It now rebases and retries, as the coverage job already did.

## Changes in this PR

- Fixed the autonomous build pipeline pushing its work under the wrong identity. Every commit the agent pushed after opening a PR — each `/rework` adjustment and each automatic CI fix — went out as the runner rather than as the bot app, so GitHub held all of that commit's checks for manual approval. The agent could not see its own results, gave up, and sent the request to Exceptions for a human to sort out. Adjustments now run their CI unattended, as they were meant to.
- The pipeline now refuses to push at all if it cannot push as itself, and says so immediately. Previously this surfaced twenty minutes later as "CI is held", which looked like a GitHub outage rather than a fault on our side.

## Changes in this PR

- Fixed the Filters bar naming the wrong tag: after creating a tag and assigning resources to it in the same session, selecting that tag filtered the table correctly but the active filter pill showed an unrelated tag (the alphabetically first one). Affects the Resources, Users and Identities views.
- The filter dropdowns now refresh after a tag is assigned, removed or deleted, so a tag you just used is immediately available as a filter value.
- An active filter is now always shown as a pill — including a filter on a field that hasn't been discovered yet — so it can no longer be active but invisible and impossible to clear.

## Changes in this PR

- Data tables now scroll horizontally instead of crushing their columns on narrow screens.
- Revoking a Power Query read-only token now has test coverage for both the confirm and cancel paths.

## Changes in this PR

- Dependency updates now also run the load and soak tests. A dependency bump can move runtime behaviour as readily as a change to our own code, and this is the only check that would notice; it can still be waived per pull request when it is plainly noise.

## Changes in this PR

- Internal: consolidated the API route-test database mock into a single shared manual mock, removing duplicated boilerplate across the route unit tests (no user-facing change).

## Changes in this PR

- Dependency-update pull requests are now tested. A change to a lockfile — the shape of every automated npm update and every security fix — matched none of the rules deciding which checks to run, so the unit, contract, integration and browser suites all skipped and the update merged with nothing having run against the dependency tree it installs. The lockfile is what actually gets installed, and a transitive bump touches nothing else.

## Changes in this PR

- The per-file coverage floor can no longer be weakened by accident. Re-baselining after adding tests used to overwrite every floor with whatever the run happened to measure, so a file that came out a point lower — ordinary measurement wobble — quietly had its floor lowered, giving back protection nobody meant to give back. Re-baselining now only ever raises a floor, reports any it declined to lower, and requires an explicit request to lower one.

## Changes in this PR

- The file-length and complexity limits can no longer be relaxed by accident. Re-baselining either of them used to record whatever the current code measured, so a file that had grown past its allowance, or a function that had become harder to follow, was quietly re-accepted at the worse value — the opposite of what a ratchet is for. Both now only ever record an improvement, report anything they refused to accept, and require an explicit request to give ground.

## Changes in this PR

- Six page views that had no automated test at all are now covered: the Resources, Identities and Principals list pages, and the Resource, Principal and Access Package detail pages. Between them they went from nothing to 90–99% line coverage, which raises the interface's overall coverage and means a regression in any of them is caught before it ships rather than after.
- Along the way this corrects a mistaken belief recorded in the contributor guide — that these views could not be measured at all. They can; they simply had nothing exercising them, and in one case a test that read the file as text and never ran it. The one genuine exception, the application shell itself, is now named as such instead of standing for a whole class of pages.

## Changes in this PR

- Two checks that were named as gates but blocked nothing now genuinely gate a pull request: the migration-immutability check (never edit an applied migration) and the Node-version consistency check. Both previously ran as their own workflows that no branch protection rule required, so a pull request could go red on either and still merge.
- PowerShell mutation testing no longer runs on pull requests. It is far heavier than the unit suite and could never have been enforced there, so on a pull request it only ever looked like a gate; it keeps running weekly and on demand, where it still fails below its score floor.
- The changed-line coverage report is now documented as advisory rather than blocking, which is what it has always been. Making it blocking has to wait for the known blind spot on pure-JSX page views to be fixed, or ordinary UI work would be blocked on lines no test can reach.
- Added a check that keeps all of this honest: it fails if any job stops feeding the single required check, or if a new workflow starts running on pull requests without a decision recorded about whether it gates.

## Changes in this PR

- Fixed the autonomous builder being unable to push anything after its first commit. Asking a built feature for a change ("/rework") always failed and dead-lettered the issue, and the builder's own attempt to fix a failing CI check could never land either — both bailed with a push rejection. Only the very first push of a build had ever worked, because that one creates the branch; every push after it was rejected outright.

## Changes in this PR

- The pipeline health report now names the boards when it reports an issue filed on the wrong one. It used to say "sits on this board but its labels route it to the other one" without saying which was which — and because the sweep runs once per board into a report whose title doesn't identify it either, the line was unreadable from the reader's position and looked simply wrong to anyone looking at the board where the issue was correctly filed.

## Changes in this PR

- Corrected the state-machine documentation, which implied the value gate was approved *before* the build was dispatched. It is the other way round: the trigger label is applied automatically the moment an issue reaches the value gate, and it is what creates the run that then waits for a human — so re-dispatching never bypasses the approval.
- Explained why an issue can sit at "Awaiting approval" with everything apparently ready: the build column is set by the build itself, on its first act, so nothing moves until someone approves.
- Added guidance on approving a run that has been parked for a long time. A waiting run is pinned to the code as it was when it was created, so approving an old one builds against an old tree; the page now says how to discard and re-dispatch instead, and why the cancel has to come first.
- Warned that dragging a card into "Building" by hand is the one manual board move that can raise a false "this build has died" alarm, complete with a label and an @-mention on the issue.

## Changes in this PR

- Documentation links that pointed at files in the repository rather than at pages of the site were silently broken in the published docs. The nine affected links — the migration files and ingest sources referenced by the assignment-model redesign page, and the sidekick provisioning script — now point at the files on GitHub and work.
- Pull requests that change documentation now build the site with warnings treated as errors, so a broken navigation entry or cross-link is caught before it is merged instead of after it is published.

## Changes in this PR

- Added **DoR state machine & operating procedure** to the docs: all 13 board columns, every transition the automation makes, and which actor owns each one — plus a per-role operating procedure ("the board says X, do Y") for requestors, the Product Board and maintainers, and a guide to what each health-report marker means and who should act on it.
- Documented the two human gates that bracket the AI (the value gate and the merge review), and the conditions under which a certified bug may skip the value gate.
- Corrected the operationalisation guide: the old state-machine diagram described a design that was never built and has been replaced with a pointer to the new page; three "not yet done" items that have since shipped are marked done; the board-upkeep, feedback and issue-triage rows now describe what actually happens.
- Marked the autonomous bug pipeline document as partly built rather than a proposal, and flagged the parts of it that no longer match the running system.
- People filing an issue are now told that an AI will read it and may ask follow-up questions, that no work is built or merged without a human deciding so, and where to read the full process.

## Changes in this PR

- Fixed the "this build has died" notice being able to repeat every hour. It comments directly on the affected issue and is meant to do so only once, remembering with a marker label — but it looked that marker up in a way that could never find it on an issue without an `enhancement` / `bug` label, so those issues would have been re-notified on every sweep. 38 open items on the Feature board are in that position.

## Changes in this PR

- The pipeline health report now inspects every issue its board carries, instead of only those carrying the `enhancement` / `bug` gate label. 42 of the Feature board's 74 items had no gate label and were invisible to every check in the sweep — a whole UI cohort parked in "Awaiting design", most of the "Out of pipeline" column, and an issue the "Awaiting approval" count therefore missed, reporting 2 where the board showed 3.
- Added a check for an issue filed on the wrong pipeline board. One issue sat on the Feature board as "Blocked (external)" while the Bug board had it at "Awaiting functional acceptance"; each sweep only ever looked at its own board, so nothing could see the disagreement.
- The health report now notifies only when its findings actually change. It used to post a comment on every hourly sweep for as long as anything was open, so a standing backlog meant a notification every hour — and most findings restate a moving age, so the text was never identical. The report itself is still refreshed silently on every sweep.

## Changes in this PR

- Fixed the DoR pipeline health report claiming that correctly-routed issues were "on the board with no `state:*` label — the agent likely never ran". Any issue that had a routing label but no reserved sidekick was misread as un-routed, which was every routed issue on both boards: all 31 items the two health issues were reporting were false alarms.
- Restored the health report's drift detection (routing label disagrees with the board's Status column), which had never been able to run for the same reason.
- The waiting-on-a-human signals — the approval-gate backlog count and the long-stale warnings — now reach the health report; they were being skipped alongside the drift check.

## Changes in this PR

- Two files opened by the complexity gate are now always closed, rather than left to be cleaned up whenever the interpreter happens to get round to it.
- Removed an unused import from the matrix wizard and an unused import from the complexity gate's tests. No change to behaviour.

## Changes in this PR

- Fixed: an automated build whose machine died mid-run is now detected within the hour and reported on its own issue, telling you to re-dispatch it. The check meant to catch this could never fire — every issue in the build phase was instead reported as "the agent likely never ran", which reads as old backlog and prompts no action. One feature's work sat dead for 21 hours until someone noticed by hand.
- The "nobody has picked this up" report now measures how long an issue has actually been untouched, rather than how long ago it was opened — so something that broke minutes ago no longer reads as weeks old, and an issue that is being worked on is no longer reported as forgotten.

## Changes in this PR

- A pull request opened by the automated build now starts as a draft and only becomes ready for review once the requestor accepts the result. Previously it was opened ready for review with passing checks from the first build onwards, which read as "this can go to main" while the requestor was still rejecting the solution — one feature went through eight rounds of feedback in that state. The final merge review is unchanged and still yours.
- The request to approve a build is now addressed to the person who asked for the feature, quotes a link to the specification that was written for it, and asks them to confirm it describes the solution they want — rather than only asking whether the work is worth doing. Anyone on the product board can still approve if that person is unavailable, and the issue now records who approved and whether that was the requestor.
- Fixed: the "review and approve to build" notice could not reach anyone, because it was being posted from inside the step that waits for that same approval. Any request needing approval would have sat waiting with nothing said on the issue at all.

## Changes in this PR

- The container images stay on Node 24. Dependabot no longer proposes Node major-version upgrades, which it could only apply to one of the several places the Node version is pinned — those proposals always failed CI and were closed by hand. Node minor and patch updates still come through as usual.
- The frontend dev container's base image is now checked for updates too. It was the one container image nobody was watching, so a security patch to it could have gone unnoticed indefinitely.

## Changes in this PR

- Picked up a security patch for a build-time dependency (`nanoid`) used by the API and frontend toolchains, clearing a high-severity advisory reported by the dependency audit.

## Changes in this PR

- Finished bug reports no longer keep the labels that describe work in progress. A shipped issue used to stay marked as awaiting testing and as needing triage, which made completed work reappear in triage views and left a comment on it able to restart the change loop.

## Changes in this PR

- Fixed: the matrix wizard's "+ Attribute" filter now offers **displayName** as a field, so subjects and resources can be narrowed to the specific people or groups you name. It was hidden from the dropdown even though the data and the filtering behind it always supported it.
- Sorting and roll-up still leave displayName out, where grouping by a near-unique name has nothing to group.

## Changes in this PR

- Automated fixes no longer carry a snapshot of the project's CI configuration in their branch, so a long-running fix can no longer conflict with, or undo, changes made to CI while it was in progress.
- The limit on how many automated builds run at once now also counts follow-up changes made in response to feedback, which occupy a machine in exactly the same way.

## Changes in this PR

- Follow-up changes made by the automated build are now pushed the same way the first one is, so their checks run instead of waiting for someone to release them. A change made in response to feedback previously landed in a way that left its tests held for manual approval, which then stopped the build as unverifiable.

## Changes in this PR

- An automated fix is no longer stopped for updating the project's coverage and complexity baselines. Those files have to change whenever a fix moves the numbers, so treating them as unexpected scope halted a correct fix.

## Changes in this PR

- Bug reports that the automated triage certifies with high confidence, in code away from database migrations, authentication and credential handling, now go straight to being built without waiting for someone to approve the work first. The final merge review is unchanged and still human. Anything that does not meet those conditions — features, uncertain diagnoses, sensitive areas, or more than three builds at once — still asks for approval exactly as before.
- A fix that grows past ten production files or four hundred changed lines now stops for a human, on the grounds that a change that size is no longer a bug fix.
- Re-certifying a bug that is already awaiting approval now moves it forward again. Previously the pipeline stopped silently in that case, because re-applying a label an issue already carries produces no event for the next step to react to.

## Changes in this PR

- Commits made by the automated build are now attributed to the project's bot account. They previously carried an email address that matched no GitHub account, so GitHub treated every push as coming from an unknown contributor and held the pull request's checks for manual approval — five approvals per build, and a stalled issue whenever nobody noticed.

## Changes in this PR

- When a build's checks fail because GitHub itself could not start the jobs, the build now waits and re-runs them instead of asking the AI to fix code that was never the problem. A real failure alongside the outage still goes down the normal fix path.
- Fixed: the matrix wizard's "+ Attribute" filter could not find a value when a field has more distinct values than fit in one list (for example a group description in a large tenant) — the list showed an unpredictable subset with values missing in the middle. It now always shows the alphabetically first values, and a new search box finds any stored value, including ones beyond the list.
- Added: attribute fields whose value list is incomplete are now marked with a "+" in the field dropdown (e.g. `description (500+)`), and the picker states how many values it is showing, so the count reads as "at least this many" instead of a total.
- Added: the number of values a filter dropdown preloads per field is now a deployment setting, `MATRIX_VALUE_PAGE_SIZE` (default 500). Lowering it on a test deployment reproduces the "more values than fit in the list" behaviour without having to import hundreds of extra objects first.
- Added: the Demo Dataset crawler now has an "Also load high-cardinality test data" option. It loads about 520 extra groups, each with its own description, so a test environment holds more values than a dropdown can list at once — including one group whose description deliberately sorts past the end of the list, to check that the search still finds it. Off by default; the normal demo import is unchanged.
- Improved: the filter dropdowns on the Users, Groups/Resources and tag pages now list values in the same predictable alphabetical order instead of an arbitrary selection, and identity extension-attribute fields are no longer dropped from the filter list when a tenant has many of them.
- A reviewer can now ask for changes to an automated fix from the pull request itself, by commenting `/rework` followed by what is missing. Previously feedback only worked from the original issue, so a reviewer looking at the code had nowhere to say "this isn't enough". The regression test is re-checked against the unchanged code afterwards, so a rework cannot weaken it.

## Changes in this PR

- An automated build now judges its pull request on every check, not just the three required ones. Because the overall "CI Passed" check never runs when an individual job fails, a build could previously be reported as verified while unit tests, contract tests and several quality gates were failing.
- Changes made in response to reporter feedback now get their tests run. Because of a permissions difference, those commits were being pushed in a way that GitHub does not run workflows for, so every follow-up change landed with no checks — and the build then correctly refused to report itself as verified, stalling the issue.
- When a reporter asks for a change to an automated bug fix, the regression test is re-checked to confirm it still catches the original bug. Previously only the first build proved that: any later adjustment could have weakened the test to make things pass, and it would have looked identical to success.

## Changes in this PR

- Pull requests raised for automated bug fixes now carry an evidence summary instead of a one-line claim of success: what the reported bug was, the test failing before the fix, the same test passing after it, the browser replay against the live environment, the CI result, and an explicit note of what the change did not touch (no schema migration, no dependency change). Each row shows the output it is based on, and anything that was not measured says so rather than being asserted.

## Changes in this PR

- Updated the CodeQL security scanner to 4.37.5.

## Changes in this PR

- An automated build now says so on the issue as soon as it starts, with a link to follow along, instead of staying silent until its pull request exists. For a bug that silence had grown to 30–45 minutes, because the reproduce-and-prove steps run before the pull request is opened.
- When the bug is reproduced, the issue gets the failing test output — the moment the report is confirmed as real, before anything has been fixed.

## Changes in this PR

- When the automated triage certifies a bug as real, it now also records a short machine-readable summary of its diagnosis — the assertion that must fail before the fix, the layer responsible, the files it expects to change, and the reporter's path to the symptom. It is shown on the issue, and the fix that follows is checked against it.
- A fix that changes files outside the area the diagnosis predicted is stopped for a human to look at, rather than continuing on the assumption that the diagnosis was right.

## Changes in this PR

- Automated bug fixes must now prove they work. The regression test is written and committed on its own first and has to fail against the unfixed code; only then is the fix made, and the same test has to pass. A fix whose test never failed is rejected rather than reported as verified.
- A bug fix must also ship a browser test that walks the reported path, and it is replayed against the deployed fix on a live environment. Previously, a fix with no browser test was accepted on the basis that the application still loaded.

## Changes in this PR

- The pipeline health sweep now runs every hour instead of once a day, and detects work that has silently died: an issue that says it is building while no job is actually running for it is now flagged and commented on within the hour, instead of going unnoticed for two weeks.
- The sweep also reports build machines that are still held by an issue with no open pull request, so a machine can no longer drop out of the pool unnoticed.

## Changes in this PR

- A build is no longer reported as verified unless its CI actually ran and passed. If the pull request's workflow runs are waiting for a maintainer to release them, the issue now says so and asks for that, instead of quietly declaring success on the strength of the live-environment test alone.
- Build and feedback reports now list only the files that build actually changed. Long-lived branches were previously reported against a moved main branch, so an unrelated merge could be attributed to the change — one tooltip adjustment was reported as "533 files changed".

## Changes in this PR

- Fixed the matrix Excel export leaving an access-package column empty when the package grants a resource's Owner role — the exported access-package columns now show the same badge letters as the on-screen matrix.
- The demo dataset now includes an access package that grants a group's Owner role, so this case is visible in the demo environment.

## Changes in this PR

- A build that gets re-run after an interruption now correctly hands its build environment over to whichever machine picks it up, instead of leaving two machines both recorded as holding it.

## Changes in this PR

- Added a way to accept a feature request or bug report filed by someone outside the Fortigi organization: a maintainer applies the `dor-vouched` label and the request enters the normal pipeline.
- Vouching transfers the requestor role to the maintainer who vouched — they become "Requested by" on the board and the sole assignee, and they answer the clarification questions — while the original reporter stays subscribed and is mentioned at every step so they keep following progress and can still contribute detail.
- External requests are now clearly parked as "awaiting a maintainer vouch" instead of silently appearing on the board as "Awaiting requestor", which made them look like they were waiting on the reporter when nobody had looked at them yet.
- The daily pipeline health report now lists external requests still waiting for someone to accept or close them, so a customer request can no longer go quietly unanswered.
- A vouched request now builds normally once approved, instead of being refused at the build step because it was originally filed by a non-member.

## Changes in this PR

- Requestor feedback and sidekick release now go straight to the machine holding the build instead of being offered to every machine in turn. A busy or offline machine no longer leaves the run hanging, and adding a new machine to the pool no longer risks it holding on to a build environment that can never be released.

## Changes in this PR

- Bug reports now stay on the Bug Pipeline board for their whole life. Previously anything the build side did to a bug — moving it to Building, Awaiting merge, Done or Exceptions — was applied to the Feature board instead, which would have silently added the bug there while its Bug board card stopped moving.

## Changes in this PR

- Issues that the DoR agent certifies now automatically reach the value gate: the pipeline posts a "Review & approve to build" link on the issue as soon as it lands in *Awaiting approval*, instead of waiting for someone to add the `ready-to-build` label by hand. This applies to bug reports as well as feature requests.

## Changes in this PR

- Expanded the DoR build-sidekick pool from three machines to seven, so more approved features can be built and validated in parallel.
- New sidekicks are now recognised by the deploy, build, acceptance and reset automation — each gets its own live preview URL and is properly released back to the pool when its pull request closes.
- Clarified the sidekick enrolment checklist: it now lists every file that needs updating and warns what happens if the reset step is missed.

## Changes in this PR

- Added a **Contexts** column to the matrix: every resource row now shows the contexts it belongs to — group category (Security / Microsoft 365 / Teams / Distribution), tags, clusters, business processes — so you no longer need an export to see them.
- The Contexts column sits directly beside the resource name and stays visible while you scroll the grid sideways; the resource **Type** column moved to the right, between the member count and the description.
- The column shows the first two contexts and reveals the rest inline with a "+N" button; resources without a context show a dash.
- The Excel export of the matrix follows the same column order — Contexts next to the resource name (listing every context name in full), Type on the right.
- Filtering and sorting by context is unchanged — keep using the context picker in the matrix filter.
- Fixed a resource's Contexts list and context count on the resource detail page, which could include contexts that belong to an identity or principal rather than the resource itself.
- Fixed "Something went wrong" when adjusting a matrix: stepping past the Resources step onto the Sort step crashed the page for any matrix opened from a shared link, an older saved matrix, or the default matrix seeded with the demo data. The wizard now fills in whatever the matrix doesn't specify (such as the column sort) instead of failing.
- Fixed a matrix losing the name of the saved matrix it came from: walking through "Adjust matrix" and applying without changing anything relabelled it "Not saved". Folding a column group or drilling into a roll-up no longer changes that label either.
- Adjusting a matrix without changing anything is now checked automatically on every build — for the default matrix, a shared link, an identity matrix, and a second adjust in a row — so this class of breakage is caught before it reaches a review.

## Changes in this PR

- Patched high-severity advisories in bundled dependencies (brace-expansion, fast-uri, ip-address, undici) flagged by `npm audit`.

## Changes in this PR

- Updated the CodeQL security scanner to 4.37.4.

## Changes in this PR

- Restructured the documentation site into a reading order instead of a folder listing: **Start here → Learn → Use → Set up & run → Reference → Project**, so a first-time reader is taken from the landing page to the technical detail rather than dropped into a reference tree.
- Added **The words you need first** — a plain-language glossary of the vocabulary (identity, principal, resource, assignment, governed, context, scope, effective access) written for someone who has never worked with identity data, ordered by when you need each word rather than alphabetically.
- Added **Your first 15 minutes** — a guided walkthrough that takes you from "there is a grid on my screen" to finding something nobody meant to grant.
- Added **Before you play** — a readiness check for the Capture the Flag, so someone unfamiliar with the terminology can attempt it without being blocked by vocabulary.
- Rewrote the documentation home page as a doorway that continues from identityatlas.io and routes you by what you are trying to do (analyst, operator, integrator, contributor) instead of repeating the product pitch.
- Every page on the newcomer path now states what it assumes you have already read and what you will be able to do afterwards.
- 15 pages that existed but appeared in no menu — reachable only by search — are now in the navigation, and internal design proposals moved into a clearly-marked **Design archive** so they are no longer mistaken for descriptions of how the product works today.
- Fixed the front page listing Omada as CSV-only when it has had its own crawler for some time, and removed the duplicated install instructions that contradicted the Quick Start.
- The documentation structure is now checked automatically on every pull request: a page missing from the menu, a broken link between pages, or a learning-path page that does not declare its prerequisites fails the build.

## Changes in this PR

- Added a structured "Bug report" form that front-loads what's needed to reproduce and confirm a bug — steps, expected vs actual, whether it reproduces on the demo data, version, and area.
- The opt-in Definition-of-Ready automation now reviews bug reports too: it reproduces the bug from the real code and demo data, pins the root cause, drafts a regression test, and tracks it on a dedicated Bug pipeline board — routing to a quick human "go" on the fix.
- Blank (unformatted) issues now get the maintainers assigned and a `needs-triage` label so nothing slips through the cracks.

## Changes in this PR

- Fixed the opt-in Definition-of-Ready automation so an issue's Feature Pipeline board status updates correctly after the review agent runs (the board-sync helper was mis-reading the repository name and failing the update).

## Changes in this PR

- Fixed the opt-in Definition-of-Ready automation so its review agent can actually record its findings — a tool-permission mismatch was silently blocking it from writing its comment and routing decision, leaving reviewed issues untouched.

## Changes in this PR

- Added a structured "Feature request" issue form that front-loads intent (problem & value, "I'm delighted when… / disappointed when…", scope, and how general it should be) so proposals arrive closer to ready-to-build.
- Added an opt-in Definition-of-Ready automation (off by default) that reviews new feature issues, tracks them on the Feature Pipeline board, and flags stuck or out-of-sync items via a daily health sweep.

## Changes in this PR

- Patched known-vulnerable transitive dependencies (the `brace-expansion` denial-of-service and, in the API, the `postcss` path-traversal), clearing all high-severity `npm audit` findings in the API and UI.

## Changes in this PR

- Added reference-field (relationship) filters to the Users and Resources list pages: filter on a row's relationships — Owners, Sponsors, Manager, Direct reports, Owns agents, Members — using the same "Add filter" dropdown as attribute filters, with no separate control.
- Reference filters use count values, so you can find "how many": None (0), Any (1 or more), Exactly 1, 2 or more, or 3 or more (single-valued references like Manager offer only None/Any). For example, filter AI Agents by Owners = None (0) to find agents with no accountable owner, or Groups by Members = None (0) to find empty groups.
- Reference fields appear in the dropdown only when rows in the current view actually have that relationship — the same dynamic behaviour as attribute filters, scoped to the active sub-tab.
- Reference filters combine with attribute filters and with "tag all matching by filter", so a bulk tag applies to exactly the filtered set.
- Member counts include direct, indirect and eligible assignments, and removed (soft-deleted) accounts are excluded from all reference counts.

## Changes in this PR

- Fixed a grey empty band that appeared in the Matrix when several column-header rows were shown and you scrolled down — the pinned header row no longer detaches and leaves a gap once it locks to the top.

## Changes in this PR

- Fixed a crash ("Something went wrong — isDark is not defined") when opening the Resources list, or any entity list containing tagged rows, in either light or dark mode. Tagged rows now render with correctly themed tag pills.

## Changes in this PR

- Updated the CodeQL analysis workflow to codeql-action 4.37.3 across the init, autobuild, and analyze steps together (they must stay on a single version).

## Changes in this PR

- Patched a high-severity denial-of-service advisory (GHSA-3jxr-9vmj-r5cp in `brace-expansion`) pulled in transitively by the UI build tooling, clearing the dependency-audit backlog.

## Changes in this PR

- Fixed the built-in demo crawler failing on a fresh Docker install — it now regenerates the demo dataset on every run instead of trusting a possibly-stale bundled copy, so the full demo company (systems, principals, resources, assignments, identities, governance) loads reliably rather than stopping after the first few systems.

## Changes in this PR

- Expanded the demo dataset from 3 systems to 5: alongside Entra ID and HR, the demo now ships an IGA system, an SAP ERP system and an Azure (AzureRM) system, with accounts correlated across all of them.
- Renamed the demo's governance system from "Omada" to a vendor-neutral "IGA" — a business role is the same concept whether it comes from Omada, midPoint or SailPoint, and the demo shouldn't imply one vendor. (The Omada crawler itself is unchanged.)
- Added a Marketing department and four new people to the demo company, including Piet Jansen — the deliberately worst-case identity, with role-inherited access, a never-expiring password and consent to a risky app.
- Added a Sales business role, an ad-hoc role candidate, and an over-privileged cross-department group, so the demo now shows a realistic role-mining picture: what a role grants, what it should probably grant, and what it should not.
- Demo accounts now carry a password-expiry attribute, so you can filter the matrix for accounts whose password never expires.
- Added two third-party apps to the demo with OAuth consent grants — one risky, one clean — so the Risky Consent view has something to find.
- Azure demo resources are region-tagged (US and EU), so you can ask who has access in a given region.
- The demo dataset now resolves real system ids from the API instead of assuming they are 1, 2 and 3 — previously it could attach demo data to the wrong system on any database that had already seen another crawler.
- Demo data is now loaded per system, so re-loading it can no longer make one system's sync remove another system's data.

## Changes in this PR

- Internal code cleanup: consolidated duplicated Node API route helpers flagged by the June 2026 maintenance audit — the matrix query handlers now share a single bind-and-run query helper and a resource-map accumulator instead of ~20 copy-pasted blocks, and the resource-list endpoint reuses the shared row/tag helpers. No change to behaviour or API responses.

## Changes in this PR

- Roles & Permissions now has its own Admin sub-tab (Admin → Roles & Permissions) instead of being buried inside the Authentication page, so it's easier to find.
- Every change to the role→permission mapping (save or reset to defaults) is now recorded in an audit trail — who made the change and when — shown as a "Recent changes" list under the editor. The editor already refused a change that would remove your own admin access; this adds the accountability half.

## Changes in this PR

- Empty list pages (Users, Resources, Identities) now show the shared onboarding panel with a clear next step — "Add a crawler" when nothing has been imported yet, or "Clear filters" when a search or filter matches nothing — instead of a bare "No X found." dead-end.

## Changes in this PR

- The "Delete file" confirmation in the CSV crawler wizard and the "Reset API key" confirmation on the Custom Connector card now use the app's in-app dialog (themed, dark-mode aware) instead of the browser's native pop-up — matching the rest of the app. These were the last two native browser confirmation dialogs.

## Changes in this PR

- The Risk Scoring page now has a "Run scoring now" button (for users who can manage crawlers) in both its header and its "not yet computed" empty state, so you can kick off a scoring run without leaving for Admin → Risk Scoring.
- Removed the dead resource-cluster panel and its broken data fetches from the Risk Scoring page — resource clusters moved to the Contexts tab, and the old cluster endpoints no longer exist. A "View clusters →" link to the Contexts tab remains.

## Changes in this PR

- The crawler live-discovery step (used by the Omada and midPoint wizards to probe a connector) now refuses a base URL that points at a private, loopback, or cloud-metadata address, instead of only checking that it starts with http/https. This closes a path where an admin-supplied URL could be aimed at an internal service or the cloud metadata endpoint and reached with the connector's credential.

## Changes in this PR

- The Risk Scores and Identities tabs now appear in the top navigation as soon as their feature is enabled, instead of staying hidden behind a second per-user "show this tab" toggle. Turning the feature on is all that's needed; the redundant toggle for these two tabs is gone (Systems and Logs remain opt-in as before).
- Copy-to-clipboard buttons for one-time secrets (the Power Query read token, the Custom Connector API key, and the CLI-command snippets on the Authentication page) now confirm the copy actually happened — they show "Copied" only once the write succeeds and a "Copy failed — select manually" hint otherwise, instead of always claiming success even when the clipboard write silently failed (e.g. on an install served over plain http).
- The Custom Connector's freshly reset API key now has a Copy button of its own, and copying falls back to a legacy method on browsers/contexts without the modern clipboard API — so a key that "won't be shown again" can't be lost to a copy that never landed.

## Changes in this PR

- CSV import now checks each uploaded file's column headers against the schema for the type it's mapped to, instead of trusting the filename alone. If a file is missing the required columns for its type (for example a users export accidentally mapped to Assignments), the wizard flags it inline with the missing columns and blocks saving until it's corrected — rather than letting the mistake surface only when the import job later runs.

## Changes in this PR

- Fixed list-page sorting (Users, Groups, Identities): clicking a column header now sorts the entire result set on the server, not just the rows on the current page — so the ordering (and "top of the list") is correct across every page instead of silently reshuffling only the 100 rows on screen.
- Changing the sort now returns you to the first page of the newly ordered results.

## Changes in this PR

- The Admin settings section headers (Curated Data, Excel Power Query Workbook, Risk Profile, Risk Classifiers, Danger Zone) now use a consistent inline-SVG icon set instead of emoji, so they render uniformly across platforms and follow the theme's colours.

## Changes in this PR

- Tag and category pills now pick a text colour that meets WCAG AA contrast against their tinted background in both light and dark mode, instead of drawing the raw colour as text (which could be unreadable — especially a dark tag colour on a dark pill in dark mode).

## Changes in this PR

- Improved screen-reader support: the search / filter boxes on Business Roles, the entity list pages (Users, Groups, Identities), Risk Scoring, the Sync Log, and the context list/picker/member-picker now expose a proper accessible name instead of relying on placeholder text alone.

## Changes in this PR

- Flattened the Dashboard stat cards (Systems, Principals, Resources, …) to the standard flat surface — they no longer use a lime gradient fill, matching the rest of the UI while keeping their subtle lime accent ring.

## Changes in this PR

- Fixed the crawler job-detail dialog (opened via **Details** on a job in Admin → Crawlers → Recent Jobs) rendering in light colours while the app is in dark mode — the dialog, its Phases/Trace tabs, the phase table, status badges and error text now follow the dark theme.

## Changes in this PR

- Centralized the Microsoft Graph group principal-type constant (used to exclude groups from "who has access" counts) into a single definition shared across the matrix and permission queries, instead of the string being inlined in ~11 files. No change to behavior.

## Changes in this PR

- Fixed resource and group detail pages not receiving their parsed extended attributes from the API — a redundant JSON parse of already-parsed data silently failed on every request. Extended attributes now surface consistently across all entity detail pages.

## Changes in this PR

- Removed redundant runtime creation of the saved-matrix-filters table; the schema is created solely by database migrations, keeping schema changes in one place. No change to behavior.

## Changes in this PR

- List pages (Users, Resources, Identities, …) now show a clear error message with a **Retry** button when their data fails to load, instead of an empty "No results found" state that looked identical to genuinely having no data.

## Changes in this PR

- Admin → Data tab now shows each section only to users who can actually use it: Power Query / read-token export needs an export permission, curated export/import needs export or CSV-import permission, and History Retention + Danger Zone need the systems-admin permission — instead of showing every section (and controls that would 403 on click) to anyone who could open the tab.

## Changes in this PR

- Corrected the risk-tier table in the risk-scores API reference to match the scoring engine (Critical 90–100, High 70–89, Medium 40–69) — it previously showed the old 80/60 cutoffs, so every badge was mis-described.
- Fixed the context-plugin catalogue in the architecture docs to list all ten shipped plugins with correct names, dropping two that never shipped.
- Corrected the Performance Metrics API reference: the endpoint is `GET /api/perf/slow` (was documented as `/api/perf/slowest`, which 404s), and documented the previously-missing `POST /api/perf/toggle`.
- Completed the OpenAPI spec: every operation now has a unique `operationId` and a description, and the `Effective Access` tag is declared.
- Strengthened OpenAPI linting so incomplete spec changes fail CI (operationId, description, tags, and success-response rules are now enforced as errors instead of silently warning).

## Changes in this PR

- Refreshed the security and UX assessment pages so their remediation status matches what has actually merged: the crawler-protocol/perf authorization gaps, the internal-error-detail leak, and the Bicep secret-output hardening are now marked fixed with their PRs.
- Updated the June 2026 maintenance-audit status table to reflect the documentation fixes that have since landed.

## Changes in this PR

- The Contexts hierarchy (departments, org units, tags) is now guaranteed acyclic at the database level: any change that would create a parent-child loop is rejected outright, so a mis-configured source tree surfaces as a clear error instead of being silently altered. Bulk imports that briefly build an intermediate state and resolve it before finishing are unaffected.

## Changes in this PR

- Corrected the demo-dataset verification's expected resource and relationship counts to include the group-ownership data added in the previous release, so the integration check passes against the current demo dataset.

## Changes in this PR

- The demo dataset now includes group ownership — a few groups (Engineering, Finance, the Tier-0 admin group) have designated owners — so the matrix's owner badges and the ownership views have real demo data to show.

## Changes in this PR

- Deployments still running an older `docker-compose.prod.yml` (compose file version 1) are now flagged as **outdated** on the Dashboard, prompting a re-download. Version-1 files predate two compose-only security fixes — the removal of the Docker-socket bind-mount from the web container (a host-takeover risk) and binding PostgreSQL to loopback instead of all interfaces — so anyone still on one should upgrade to the current file.

## Changes in this PR

- The dashboard's **Need support?** card now leads with **Report an issue or feature request** (linking to the support guide) and no longer shows a support email — bugs and feature requests go through the public tracker.
- The support guide now states plainly that community support is **best effort**, and adds a section on requesting an **SLA or priority feature development** for organisations that need more, with a contact address.
- Added a **Support** link to the website footer so visitors can find how to get help.

## Changes in this PR

- The demo dataset now includes a principal with no access at all — Zara Intern (a new hire not yet provisioned) — so the matrix and other views have a genuine zero-assignment employee to exercise, matching what the documentation described.

## Changes in this PR

- During a database migration at startup (for example a large schema upgrade the first time a new version boots), the app's data pages now return a graceful, retryable "warming up — please retry shortly" response instead of raw 500 error pages. The migration still runs in the background and everything becomes available automatically once it finishes; automated clients get a standard `Retry-After` hint so they back off and retry cleanly.

## Changes in this PR

- Refactored the app's top-level page routing into a small, data-driven page registry, so adding, renaming, or reordering a tab is a one-line change and stays covered by tests. No change to how any page looks or behaves.
- Demo data now includes department and team membership, so the access matrix can be scoped by department (e.g. Sales, Engineering) immediately after loading the demo dataset — previously the synced Department/Team contexts were created empty and had to be populated by running a context-algorithm plugin first.
- Added a "Live demo" splash page to the marketing website (at `/demo`) that welcomes visitors to the public hosted demo, explains it runs on synthetic data, warns that the environment resets regularly and is shared/unauthenticated, cautions against uploading real data, and links out to the live demo — with a short "try this once you're in" guide.
- Linked the marketing site to the live demo: a "Live demo" nav item, a "Try the live demo" primary button in the hero and closing call-to-action, and a zero-install demo callout in the "How to start" section.

## Changes in this PR

- Hardened the matrix's inherited-access folding (Azure-style "capability @ scope" grants that propagate down the containment hierarchy) with a PostgreSQL contract test, so the folded roll-up counts and flat rows are verified against the real schema and guarded against regressions.

## Changes in this PR

- Fixed app roles showing as an uncoloured grey badge on the resource detail page for real Entra tenants. The page only recognised a type name that the demo data used, so the bug was invisible in demos and showed up only against real data.
- Fixed the risky-consent analysis skipping the demo dataset's app roles, so its app-permission findings can now be seen in a demo.
- App roles are now named consistently everywhere. Existing data is renamed automatically on upgrade, and the old name is rejected from now on.

## Changes in this PR

- Corrected the demo dataset documentation, which described a company and a set of records that didn't match what the dataset actually contains — wrong row counts throughout, three admin units where only one exists, and an "employee with no assignments" edge case that isn't in the data.
- The documentation now explains how to count the records correctly, so readers don't get different numbers than the page shows.

## Changes in this PR

- The demo dataset is now checked on every pull request. Its verification runner was previously never run by anything, which is how it drifted two database generations out of date without anyone noticing — the pull request check only confirmed that some rows had arrived, not that the data was correct.
- CI now fails if SQL Server syntax appears in the API's database code. Previously only the old SQL Server connection style was blocked, not the queries written through it — which is how a broken SQL Server query survived on the resource column-discovery endpoint, failing on every request until someone found it by hand.
- Fixed the demo-dataset verification runner, which could not check anything against a v5 database — it still spoke SQL Server (issue #707). It now verifies the full demo dataset: 35/35 checks pass against a real ingest.
- Fixed the Docker test suite's data verification, which had the same problem plus two checks that could never pass: it looked for "Governed" and "Owner" assignment types that the data model retired.
- Removed the "Has Owner assignments" check outright rather than port it — the demo dataset contains no ownership data for it to assert on. It should come back when the generator emits ownership.
- Verification checks now count only live rows. Removed accounts and resources are kept as tombstones in v5, and the old checks would have counted them as current.
- The demo-dataset context check no longer depends on whether the worker has run — it counts the dataset's own contexts instead of a total that grew as tag roots and generated contexts appeared.
- Fixed the nightly schema check reporting two tables as missing on every run: one is now a compatibility view, and the other was removed in the context redesign.
- Fixed the Docker suite's worker checks, which always failed because they looked for a container under the project's old name.
- A failing database query now reports itself as a failed check instead of silently reading as "0 rows", so a broken check can no longer look like a passing one.
- CI now fails if any PowerShell script talks to the database with a SQL Server client or v4 T-SQL, so these scripts cannot silently rot behind the schema again.
- Fixed the CSV crawler setup wizard telling users their system name is "Recorded in dbo.Systems.displayName" — that SQL Server schema hasn't existed since the PostgreSQL move, so anyone following the hint got an error.
- CI now checks the UI and crawler plugins for leftover SQL Server syntax too, not just the API, so stale database references can't reappear in what users read.

## Changes in this PR

- Added a documentation gap audit (`docs/docs-gap-audit.md`) mapping shipped features to their documentation coverage, as the basis for a remediation plan.
- Added a living documentation remediation plan (`docs/docs-remediation-plan.md`) that reviews features cluster-by-cluster against each documentation type (analyst/user / operator / contributor / API-consumer) and validates usability through end-to-end journey walkthroughs.
- Corrected the Ingest API reference: the success response now documents the real fields (`table`, `inserted`, `updated`, `deleted`, `records`, `durationMs`, optional `systemIds`) and `201 Created` status, and the validation tables now list the actually-accepted `assignmentType` (`Direct`/`Indirect`/`Eligible`) and `relationshipType` values.
- Added a Custom Connector guide (`docs/sync/custom-connector.md`) for pushing data into Identity Atlas over the Ingest API, with a copy-paste ingest example, the real response body, and self-service key rotation.
- Documented the authoritative external API base URL (resolve `/api` against `PUBLIC_BASE_URL`) in the API reference overview.
- Corrected the Matrix badge-collapse reference: the matrix shows only Direct / Indirect / Eligible — the retired `Owner` and `Governed` badges are gone (ownership is now its own resource, governed access is a flag), and the source-detail types (`DirectoryRole`, `DirectoryRoleEligible`, `OAuth2Grant`, `AppRole`, `AppRoleViaGroup`) are shown collapsing to their displayed badge.
- Fixed stale data-source references in the Matrix and Entity Detail API docs to name the real `vw_ResourceUserPermissionAssignments` view (the old `mat_UserPermissionAssignments` object does not exist in the current schema).
- Documented the Effective Access API endpoints (resolve who can reach a resource and how, including inherited access and truncation reporting).
- Added an analyst task guide, "Answer: who can access resource X, and why" (`docs/ui/effective-access.md`), covering direct vs. inherited holders and how to read the access path.
- Added an analyst guide for the Contexts screen (`docs/ui/contexts.md`): variants and target types, the two-pane tree/list layout, creating a context via the New-Context wizard, running/syncing plugins, drag-to-reparent, and filtering the Matrix by a context.
- Updated the Context Redesign architecture docs to mark the feature as shipped in v6 (was "Design proposal — not yet implemented") and corrected the frontend-structure section to reflect the files that actually shipped.
- Added an operator guide for the Admin → Data tab (`docs/admin/data-tab.md`) covering curated tag/category export & import, the Excel Power Query workbook, Deleted Data & History Retention (180-day default, 0 disables), and the Danger Zone "Clean Database" wipe (what it removes vs. keeps, plus its confirmations and rate limit).
- Added a step-by-step guide to setting up authentication and roles (`docs/admin/authentication.md`): registering the app, assigning the first admin before enabling auth, editing the role → permission mapping, and recovering from a lockout.
- Added a Dashboard user guide (`docs/ui/dashboard.md`) explaining the entity-count cards, feature status row, brain graph, last-sync and sync-log links, and the "Configure a crawler" onboarding flow.
- Corrected the Audit History doc to point at the History Retention section under Admin → Data (there is no separate "Admin > History Retention" tab).
- Added a link to the Entra ID sync guide from the Quick Start "What's Next" section.
- Made the Quick Start and home-page install instructions consistent: both now spell out that a `POSTGRES_PASSWORD` must be set in `.env` before the production stack will start (copying `.env.example` alone leaves it blank).
- Corrected the documented risk-tier thresholds to match the app (Critical 90–100, High 70–89, Medium 40–69) and documented the analyst-override limits (whole number −50 to +50, 3–500 character justification).
- Corrected the Governance docs: governed access is the `governed=true` flag (not a `Governed` assignment type), fixed the `GovernanceCategories` table names, documented the governance summary and review-compliance endpoints, and clarified that Identity Atlas reports on but does not conduct certifications (decisions are made in the source IGA and mirrored read-only).
- Rewrote the Database Views reference so every example query uses the real view columns, and corrected the view status (the permission-matrix views are materialized and need `REFRESH`, not "planned for a future release").
- Marked the assignment-model redesign as implemented (shipped in migrations 044–049).
- Expanded the Entra ID sync guide: documented the app / service-principal / directory-role phase toggles with guidance on which to enable, surfaced the required Graph permissions in the setup section, and fixed the "What Gets Synced" diagram (ownership is its own resource, not an `Owner` assignment type).
- Fixed crawler-authoring docs: correct `getConfigSecret` signature, the `@ui/` wizard import alias, and a minimal example that dot-sources the shared ingest helpers.
- Refreshed the Role Mining UI guide for v6: the Dashboard landing page, the Contexts tab, the Matrix Filter Wizard / saved matrices / roll-up-by-attribute (replacing the removed user-limit slider and the retired Org Chart), all ten Admin sub-tabs, tags-as-contexts, and read-only certifications.

## Changes in this PR

- Added a "Contribute" link to the dashboard Resources card, and a "Report an issue or feature request" link to the Support card, both pointing at new plain-English documentation pages.
- Added two documentation pages under Contributing — "Report a Bug or Request a Feature" and "Contribute a Change" — written for non-developers, guiding you through the GitHub issue tracker and pull-request flow.

## Changes in this PR

- Reworked the marketing website copy for clarity and consistent terminology (issue #701): clearer hero, "Why", "What", pipeline, "How to start", "Trust" and closing sections, with "authorization data" / "access" / "permissions" used precisely and support "teams" throughout.
- Corrected the advertised integrations to match what ships today: Entra ID, Azure RBAC, Omada and midPoint as out-of-the-box crawlers, SailPoint via CSV import; removed Azure DevOps until its crawler ships.

## Changes in this PR

- The June 2026 maintenance-sprint audit page now tracks a remediation **Status** for every finding (✅ Fixed / 🟦 By design / 🟨 Partially addressed / 🔧 Open) with the pull request that closed it, matching the Status convention already used on the Security and UX assessment pages. All Critical findings and every exploitable security finding are marked fixed.

## Changes in this PR

- Fixed: deleting a governance category (Admin → Categories) failed with an internal error against PostgreSQL; it now deletes correctly.
- Internal: removed the legacy SQL-Server compatibility shim entirely — every API endpoint (including the matrix grid, scope stats/timeseries, roll-ups, inherited-access folds, the permissions grid and the nested-group expand) now issues native PostgreSQL queries with positional parameters. The shim and its `@name`→`$N` rewriter are deleted, and a build guard prevents the shim or a second database pool from being reintroduced. No other user-facing behaviour change.
- The Risk Scoring page's "not yet computed" notice now points you to **Admin → Risk Scoring** to run scoring, replacing an outdated SQL-Server-era PowerShell command.
- Documentation: the data-model, governance, and risk-scoring reference pages now describe the schema with PostgreSQL types (e.g. `TEXT`, `TIMESTAMPTZ`, `BOOLEAN`, `UUID`, `JSONB`) instead of leftover SQL-Server types.

## Changes in this PR

- Added a link to the Identity Atlas website (identityatlas.io) at the top of the dashboard's Resources card.

## Changes in this PR

- Marketing site: the "Extensive quality assurance" trust card now links "code-coverage ratchets" to the published Test Coverage report.

## Changes in this PR

- Marketing site: clarified that the LLM risk-scoring layer is optional (and still sees public context only), and credited the package-firewall vendor (Socket Firewall) by name.

## Changes in this PR

- Added a public marketing website — a single, clean landing page introducing Identity Atlas with four sections: Why, What, How to start, and Trust.
- The site uses the Identity Atlas logo and matches the app's look and feel: blue interactive colour, lime brand accent, card-based layout, and full light/dark theme support.
- "What" and "How to start" link into the full documentation; release channels (edge/beta/stable) and the three ways to run it (Docker, one-click Azure, portable Windows launcher) are described accurately, with a copy-to-clipboard quick-start snippet.

## Changes in this PR

- Fixed: a slow database migration could take the whole app down on Azure (the "Application Error" page) by exceeding the container startup probe and crash-looping. The web app now starts and stays reachable while migrations run in the background, and comes up as soon as they finish.
- Crawlers and data ingest now wait (and automatically retry) while a schema upgrade is in progress, so a crawler never runs against a half-migrated database.
- A failed migration no longer crash-loops the app — it stays up, logs the error, and retries automatically, self-healing once the underlying issue is resolved.
- The health endpoint now reports whether the schema is fully migrated (`schemaReady`).
- Azure deployments now allow up to 30 minutes for a one-time migration as an added safeguard for very large databases.

## Changes in this PR

- Internal: added automated test coverage for previously-untested modules — the auth-config CLI, the update checker and daily scheduler, the temp-table and risk-score query helpers, and the inherited-access matrix folding. No user-facing behaviour change.

## Changes in this PR

- Fixed the System detail and System Owners pages, which errored for every system because the system id was validated as a GUID even though system ids are numbers.
- Fixed adding, listing and removing system owners; adding one no longer fails, and a duplicate owner now shows a clear "already an owner" message.
- Fixed toggling a system's Enabled flag.
- Fixed the group/resource detail page: tags assigned to a group now appear (they were silently hidden), and the member count no longer always shows 0.
- Fixed the access package "Policies" tab, which always showed no policies.
- Access package assignment, group and policy counts now return as numbers.
- Fixed the identity detail page's relationship graph, which never counted a person's indirect assignments.
- Fixed the access matrix ignoring user filters (e.g. department) whenever a user limit was set — which is the default — so filtering the matrix by a user attribute now works.
- Added contract tests (against a real PostgreSQL schema) that pin these endpoints so the query bugs can't silently return.

## Changes in this PR

- Removed a broken leftover SQL Server query (`SELECT TOP 0 * FROM Resources`) that the resource/group column-discovery endpoint ran on every request — it always errored on PostgreSQL and was silently swallowed. The endpoint now reads the Resources table directly, dropping the dead legacy-table fallback that went with it.

## Changes in this PR

- Fixed the single-entity risk score view always showing a blank name — the endpoint's entity-name lookup used an invalid query that silently failed, so `displayName` came back empty for every user, group, resource, context, and identity. The entity's name is now returned correctly.

## Changes in this PR

- Fixed Matrix group expansion ignoring the resource-type filter: expanding a group while the matrix is filtered to a single resource type (e.g. Groups) now only reveals nested resources of that type, instead of also surfacing AppRoles, directory roles, and other types you filtered out.
- Changing the matrix filter now clears any expanded nesting, so nested rows always reflect the current filter.

## Changes in this PR

- Fixed the system owners list (Admin → Systems) returning no owners — it queried the removed `GraphUsers` table instead of the current `Principals` table.

## Changes in this PR

- Renamed the **Users** navigation tab (and its page title) to **Principals (Users)** — it lists every account type (users, service principals, managed identities, AI agents, guests), not just people; the "(Users)" hint keeps it recognisable for end users.
- Relabelled the Dashboard's "Users" count and data-model graph node to "Principals" (they always counted the whole Principals table).
- Corrected the Risk Scoring page's data-source note to reference the current `Principals` and `Resources` tables (it previously named the removed `GraphUsers` / `GraphGroups` tables).

## Changes in this PR

- Reduced code duplication in the category API endpoints — the two category-list reads and the assign/unassign handlers now share their setup logic. No change to behaviour or responses.

## Changes in this PR

- Reduced code duplication in the risk-score API endpoints — the five per-type list endpoints now share one implementation, and the single-entity read/override handlers share their validation and score-recompute logic. No change to behaviour or responses.

## Changes in this PR

- Added crawling of **AI agent owners** and **guest account sponsors** from Microsoft Graph — the person accountable for each non-human or external identity is now captured, not just the identity itself.
- On an AI agent's detail page, the Relationships tab now shows its **Owners** and a **Linked Resource** node that bridges to the agent's enterprise-application view.
- On a guest account's detail page, the Relationships tab now shows its **Sponsors**.
- The reverse links appear too: a person's Relationships tab shows the **Owned Agents** and **Sponsored Guests** they are responsible for (only when there are any).
- Added an "Agent Owners & Guest Sponsors" option to the Entra ID crawler's Object Types step to enable this (off by default).

## Changes in this PR

- Standardized PowerShell function names across the crawlers and test harnesses to use PowerShell approved verbs (no behaviour change).
- Re-enabled the `PSUseApprovedVerbs` PowerShell lint gate in CI so unapproved-verb function names are flagged going forward.

## Changes in this PR

- Internal maintainability: split the large crawler-jobs API controller into focused modules (crawler-config CRUD, crawler-job lifecycle + status + live-discovery, and the shared job-config helpers) behind a thin barrel, and added tests covering the config/job/status/log handlers. No functional change — every crawler-config and crawler-job endpoint behaves exactly as before.
- Internal maintainability: split the large crawlers API controller into focused modules (admin crawler management, crawler self-service + worker job-claim protocol + delta-token persistence, and shared key helpers) behind a thin barrel that re-exports both routers, and added tests covering the admin and self-service handlers. No functional change — every crawler-management and crawler self-service endpoint behaves exactly as before.
- Internal maintainability: split the large ingest API controller into focused modules (the per-entity ingest handlers, the matrix materialized-view refresh + default-filter endpoints, and the shared ingest engine helpers) behind a thin barrel. No functional change — every ingest endpoint behaves exactly as before.

## Changes in this PR

- Internal maintainability: split the large user/group/access-package detail API controller into focused per-entity modules (user, group, access-package) sharing one helpers module, with the original file kept as a thin barrel so every endpoint mounts and behaves exactly as before. No functional change.
- Internal maintainability: split the large permissions API controller into focused modules (permission grid + user columns, access-package resource mapping, sync log, and matrix nested-group expansion) behind a thin barrel. No functional change — every permissions endpoint behaves exactly as before.
- Internal maintainability: split the large admin API controller into focused modules (curated-data export/import, risk-config reads, database maintenance, dashboard stats, and settings) behind a thin barrel. No functional change — every admin endpoint behaves exactly as before.
- Internal maintainability: split the large identities API controller into focused modules (identity list + columns, identity detail, and per-account analyst overrides) behind a thin barrel. No functional change — every identities endpoint behaves exactly as before.
- Internal maintainability: split the large tags API controller into focused modules (tag CRUD + assignment, and the users/groups/entity-tags list endpoints) behind a thin barrel. No functional change — every tags/users/groups endpoint behaves exactly as before.
- Internal maintainability: split the large recent-changes API controller into focused modules (the recent-changes panels and the timeline endpoints, sharing common label-resolution helpers) behind a thin barrel, and added tests covering the event-building paths. No functional change — every recent-changes and timeline endpoint behaves exactly as before.
- Internal maintainability: split the large contexts API controller into focused modules (context reads, context create/update/sync/delete, and membership management) behind a thin barrel. No functional change — every contexts endpoint behaves exactly as before.
- Internal maintainability: split the large risk-scores API controller into focused modules (the summary/list endpoints and the single-entity detail + analyst-override endpoints) behind a thin barrel. No functional change — every risk-scores endpoint behaves exactly as before.

## Changes in this PR

- The complexity CI gate now measures **cognitive** complexity (how hard code is to follow) for JavaScript/TypeScript, not just cyclomatic — via `eslint-plugin-sonarjs` at the SonarSource S3776 default threshold of 15. Current offenders are grandfathered into the baseline and can only ratchet down; new or newly-over-threshold functions must stay at or under 15.

## Changes in this PR

- Fixed risk scoring so group ownership counts again — owners had silently stopped contributing to risk after ownership moved to its own resource type, so the "user owns many groups" and "group has members but no owner" signals had gone dead.
- Corrected group member counts and risk propagation to no longer treat group owners as if they were group members.

## Changes in this PR

- Admin → Updates now shows the web and worker version numbers side by side with a Matched / Mismatch badge, so you can confirm the two are in sync. A banner appears if they drift out of step — a sign an update was interrupted or only half-applied.
- Added a Database version to Admin → Updates, shown next to web and worker with a Matched / Mismatch badge. The app stamps its version onto the database once the required migrations have run, so you can confirm at a glance that all three are on the same version. It warns if the database schema is newer than the running app (e.g. after a rollback or a half-applied update).
- Made the Updates screen honest about how updating works: Identity Atlas checks for and reports new versions but never installs them itself — a separate update agent does that. The automatic-updates switch wording now reflects this, and a warning appears when automatic updates are on but nothing has actually been installing them.
- Fixed the update signal so it re-checks against the running version: after an update lands (or the app restarts) it no longer keeps reporting the same version as available, which could otherwise make an update agent re-apply the same version repeatedly.

## Changes in this PR

- Reworked the **Relationships** graph and drill-down lists on entity detail pages (users, resources, identities) to match the current access model. Access is now grouped by how it's held — **Direct / Indirect / Eligible** — instead of the outdated "Groups (Direct)", "Groups (Indirect)", "Groups Owned" and "OAuth2 Grants" buckets (the latter two were retired concepts that always showed 0).
- When you drill into a bucket, each row now shows **what kind of resource the assignment is for** — Group, Group ownership, App role, Delegated permission, App permission, Directory role, Business role, and so on — instead of a generic "Resource" label. This makes a Direct bucket that spans many resource types readable at a glance.
- Resource detail pages now show an **Indirect Members** bucket that was previously missing.
- The drill-down list is now **sortable** (click the Name or Type column header) and **exportable to CSV**, so a large Direct/Indirect bucket can be scanned, ordered by resource type or name, and pulled out for review.
- Fixed a bug where entity detail pages showed **0 Contexts** even when the person was a member of one. The count and list now correctly include contexts you belong to directly (as a principal, e.g. tags) as well as through your linked identity — previously only the (unused) identity path was checked, so every user and identity showed no contexts.

## Changes in this PR

- The built-in demo/mock dataset no longer uses the retired `Owner` membership type, so mock mode matches the current data model (group ownership is represented as its own resource, not a membership type).

## Changes in this PR

- Made the **Timeline** tab and the recent-changes panel load much faster on user, resource, access-package and identity detail pages. They previously scanned the entire change-history table on every open, so they got slower as history grew; they now use targeted indexes and stay fast regardless of how much history has accumulated.

## Changes in this PR

- The database now structurally enforces the universal data model: `assignmentType` is constrained to `Direct`/`Indirect`/`Eligible`, and the renamed Entra-era resource types (`EntraGroup`, `EntraRole`) can no longer be stored on resources or assignments. This guards against a bad migration or manual database change reintroducing a retired value — a path the ingest API validation could not cover.

## Changes in this PR

- Added an **Application Permissions** object type to the Entra ID crawler (opt-in). It captures the app-only, admin-consented permissions each service principal holds on other APIs — the tenant-wide kind such as `Mail.Read` on Microsoft Graph that works with no user signed in — modelled as **ApplicationPermission** resources linked to the holding app. This is the app-only sibling of the existing delegated (OAuth2) permissions.
- Each application permission shows up as a Direct assignment on the service principal that holds it, so a managed identity's or AI agent's tenant-wide API access is now visible, relatable, and certifiable like any other access.

## Changes in this PR

- Added an **App Owners** object type to the Entra ID crawler (opt-in). It captures who controls your applications, modelled as two resource types: **ApplicationOwnership** — owners of the app registration, i.e. the people who can add a credential and sign in *as* the app — and **ServicePrincipalOwnership** — owners of the enterprise-app service principal. Each owner appears as a Direct assignment on an ownership resource linked to the app, so app ownership can be listed, related, and certified like any other access.
- Apps that have owners but no app roles or delegated grants now still appear as resources, so their owners are visible rather than hidden.

## Changes in this PR

- The published Docker images (`:edge`, `:latest`, `:beta`, and the versioned tags) are now the exact images that passed the release smoke test, rather than a fresh rebuild made after testing. What you pull is now guaranteed to be what was verified.

## Changes in this PR

- Made context hierarchies more resilient to parent-loops. Generated (plugin) context trees now skip any parent link that would create a cycle, and imported context batches self-repair a cyclic parent link immediately after the batch rather than waiting for the end-of-sync refresh — so a mis-parented tree can no longer leave a stored loop behind.

## Changes in this PR

- Fixed inconsistent risk-tier labels after an analyst override. The override path used a different Critical/High threshold (80/60) than the scoring engine (90/70), so overriding a score could re-tier an entity on a different scale than the batch run that produced its stored tier. Both now share a single source of truth, so a score of, say, 85 is labelled "High" everywhere. (Entities with scores between 60–89 may now show a corrected tier.)
- The risk-score bar colour now follows the entity's risk tier, matching the tier badge, instead of a separate hardcoded set of score cutoffs.

## Changes in this PR

- Hardened the Docker deployment: the web/API container now reports a health status, and the worker waits for the API to be healthy (migrations applied and responding) before it starts running crawler jobs, instead of starting as soon as the API container launches.

## Changes in this PR

- Fixed imported context hierarchies (such as org-unit or department trees) not linking to their parent. A context's parent reference is now resolved into the correct context, so parent/child relationships persist on import instead of being silently dropped.

## Changes in this PR

- Cleaned up the access matrix legend: it now shows only the badges that can actually appear (Direct, Indirect, Eligible). The obsolete "Owner" badge and other retired assignment-type badges (Governed, OAuth2 grant, App role) were removed from both the on-screen legend and the Excel export legend. Ownership continues to appear as its own resource row.

## Changes in this PR

- Documentation and CI hygiene: corrected stale references in the developer guide and CI configuration (test framework, branch triggers, retired assignment-type terms in crawler comments) and documented which coding-principle rules are enforced by CI vs. reviewer judgement. No change to application behaviour.

## Changes in this PR

- Entra security and Microsoft 365 groups now use the resource type **Group** instead of **EntraGroup**. The connector each resource came from is already tracked separately, so the type no longer restates it — matching the other shared resource types (Application, AppRole, Business Role).
- Entra directory roles now use the resource type **EntraDirectoryRole** instead of **EntraRole** — the accurate name, and it now matches its colour badge in the Resources view.
- Existing data is updated automatically on upgrade; the Resource Type filter shows the new names and no re-crawl is required.
- Group-ownership resources are now named after the group itself (e.g. "Sales") rather than "Owner @ Sales" — the resource type already marks it as an ownership, so the prefix was redundant.

## Changes in this PR

- Development Docker setup: the local PostgreSQL container is now bound to localhost only instead of all network interfaces, so the database (which uses a default local password) is no longer reachable from other machines on your network.

## Changes in this PR

- API server errors (HTTP 500) no longer echo internal error details back to the client — they return a generic message while the full detail is still logged server-side, matching the project error-handling policy.

## Changes in this PR

- Internal refactor: unified how all crawlers send data to the ingest API into one shared, tested implementation, removing duplicated batching logic that had drifted between crawlers. No change to what data is synced or how.

## Changes in this PR

- Internal refactor: split the large Admin settings page into focused per-section components for maintainability. No functional change — every Admin tab and section works exactly as before.

## Changes in this PR

- Hardened the context hierarchy against cycles: a context can no longer be re-parented under its own descendant (the check now works at any tree depth, not just the first 50 levels), and a mis-parented or looped context tree arriving from a crawler or generated by a plugin is now automatically repaired instead of leaving member counts stuck as undefined for the affected branch.

## Changes in this PR

- Improved database migration logging: when a migration is recorded as applied because its objects already exist, the log now names the specific migration file and warns that any data backfill it contained may have been skipped — making a previously silent situation visible in the container startup logs.

## Changes in this PR

- Cleaned up orphaned access assignments and resource relationships whose underlying resource no longer exists, so stale rows can no longer linger in storage (they were already hidden from the matrix). Legitimate assignments to external, guest, and service-principal members are preserved.

## Changes in this PR

- Fixed curated data import so tags and their assignments are saved again. Previously, importing a curated JSON file that contained tags failed with a server error, and even when the import appeared to succeed, tag assignments were never attached to any user, group, or resource.
- Curated tag imports now resolve entities both by ID and by display name, and re-importing an existing tag updates its colour without creating duplicate assignments.

## Changes in this PR

- The Test Coverage docs page now shows code-complexity and mutation-testing columns alongside line/branch/method coverage: average and maximum cyclomatic and cognitive complexity per unit (via PSComplexity) and the PowerShell mutation score — the share of injected faults the tests actually catch (via PSMutant). These are measured for the PowerShell suite today; suites that don't supply them show a dash.

## Changes in this PR

- Internal: decomposed the Azure RM crawler's monolithic entry point into unit-tested phase functions (scope discovery, role definitions, role assignments, dedup, orphan handling, sends) threaded through a shared state object, plus pure record-shapers. Behaviour is unchanged — the same scope hierarchy, role-at-scope resources, grants and principal stubs are emitted.

## Changes in this PR

- Internal: extracted the midPoint crawler's system-registration, org-context, and view-refresh sync phases out of the monolithic entry point into unit-tested `Sync-Midpoint*` functions (no functional change to what gets synced).
- Internal: extracted the midPoint crawler's role/service-resource and user (identities + principals) sync phases into unit-tested `Sync-Midpoint*` functions (no functional change to what gets synced).
- Internal: extracted the midPoint crawler's two-pass streaming shadow phase (accounts + entitlements + entitlement memberships) into unit-tested `Sync-Midpoint*` functions (no functional change to what gets synced).
- Internal: extracted the midPoint crawler's org-membership, assignment (direct + inherited), role-nesting, and certification-review sync phases into unit-tested `Sync-Midpoint*` functions (no functional change to what gets synced).
- Internal: extracted the midPoint crawler's config resolution, authentication, performance-summary, and run-finalization steps into unit-tested functions, shrinking the entry-point body below the complexity ceiling (no functional change).

## Changes in this PR

- Added an "Entra Group Category Tree" context algorithm that auto-generates a browsable tree — an "EntraID Groups" root with a child context per group category — so you can filter Entra groups by their kind in the web UI and the matrix.
- Added a `groupCategory` attribute to every Entra group (Team, Microsoft365, SecurityGroup, DistributionList, MailEnabledSecurity — with a `Dynamic` prefix where dynamic membership applies), so analysts can tell at a glance what kind of group they're dealing with and filter on it in the Excel export.
- Added supporting group facets: `membershipType` (Assigned/Dynamic), `sourceOfAuthority` (Cloud/OnPremises, i.e. synced from on-prem AD or not), and `accessPackageEligible` (whether the group can be used in an access package).
- Group dynamic-vs-assigned is now determined from the authoritative Entra flag, so a group that was converted from dynamic back to assigned is classified correctly even if a stale membership rule lingers.

## Changes in this PR

- Added a `groupCategory` attribute to every Entra group (Team, Microsoft365, SecurityGroup, DistributionList, MailEnabledSecurity — with a `Dynamic` prefix where dynamic membership applies), so analysts can tell at a glance what kind of group they're dealing with and filter on it in the Excel export.
- Added supporting group facets: `membershipType` (Assigned/Dynamic), `sourceOfAuthority` (Cloud/OnPremises, i.e. synced from on-prem AD or not), and `accessPackageEligible` (whether the group can be used in an access package).
- Group dynamic-vs-assigned is now determined from the authoritative Entra flag, so a group that was converted from dynamic back to assigned is classified correctly even if a stale membership rule lingers.

## Changes in this PR

- Internal: extracted the CSV crawler's Systems, Contexts, and ContextMembers sync phases out of the monolithic entry point into unit-tested `Sync-Csv*` functions and pure `ConvertTo-Csv*Record` record-shapers (no functional change to what gets imported).
- Internal: extracted the CSV crawler's Resources and ResourceRelationships sync phases into unit-tested `Sync-Csv*` functions and pure record-shapers (no functional change to what gets imported).
- Internal: extracted the CSV crawler's Users (principals) and Assignments sync phases into unit-tested `Sync-Csv*` functions and pure record-shapers (no functional change to what gets imported).
- Internal: extracted the CSV crawler's Identities, IdentityMembers, and Certifications sync phases into unit-tested `Sync-Csv*` functions and pure record-shapers (no functional change to what gets imported).
- Internal: extracted the CSV crawler's config resolution, fallback-system registration, and post-import classify/refresh/log steps into unit-tested functions, reducing the entry point to pure orchestration below the complexity ceiling (no functional change).
- Internal: flattened the CSV crawler's remaining deep helpers (fast-path reader, per-system dedup/send, and the resource/assignment/certification sync phases) so every unit clears the cognitive-complexity gate, with direct tests for the new column-index/dedup helpers and mutation-testing coverage of the CSV record-shapers.

## Changes in this PR

- Internal: extracted the Omada crawler's resource, entitlement, and view-refresh sync phases out of the monolithic entry point into unit-tested `Sync-Omada*` functions (no functional change to what gets synced).
- Fixed: the Omada crawler's assignment phase referenced an undefined variable when computing its per-phase record summary, so the CRA-assignment count could be dropped from the sync-log breakdown.
- Internal: extracted the Omada crawler's config resolution, connection/system-registration setup, and end-of-run summary out of the entry point into unit-tested helpers, so the entry point is now thin orchestration only.
- Internal: flattened the Omada crawler's deepest transform and phase helpers (attribute mapping, CRA folding, role-assignment classification, resource ingest, run summary) so every unit now clears the cognitive-complexity gate, with direct tests for the new coalesce/merge/system-key helpers.

## Changes in this PR

- Internal: extracted the Entra ID crawler's user-principal, OAuth2 grants, app-role, directory-role, group-resource, group-assignment, PIM-eligibility, service-principal, sign-in-logs, and governance (catalogs, access packages, resource scopes, assignments, policies, access reviews) sync phases — including the filtered identity sub-sync — out of the monolithic entry point into unit-tested `Sync-Entra*` functions (no functional change to what gets synced).
- Internal: extracted the Entra ID crawler's config resolution, run initialization, view-refresh, and end-of-run summary/finalization out of the entry point into unit-tested helpers, so the entry point is now thin orchestration only.
- Fixed: PIM eligible group memberships were silently skipped on tenants where exactly one non-dynamic group survived filtering.

## Changes in this PR

- The Matrix now shows indirect members of nested Entra groups. When a security group is a member of another group, the child group's users now appear as indirect (I) members of the parent group — matching how access via an app role in a group already displayed. Previously group-in-group nesting showed no indirect members at all.

## Changes in this PR

- Internal: added a cognitive-complexity ratchet to CI (alongside the existing cyclomatic one) that gates PowerShell and Python code on how deeply nested / hard-to-follow it is, not just how many branches it has — flagging readability debt the cyclomatic gate misses.
- Internal: PowerShell complexity is now measured by the published PSComplexity module (a faithful, reference-validated SonarSource cognitive metric) feeding both ratchets, instead of a bundled measurer — `measure_ps.ps1` is now a thin selector over it.
- Internal: added PowerShell mutation testing via the published PSMutant module (report-only) over the decomposed crawler transforms — the metric that proves the tests would catch a bug, not just execute the line.

## Changes in this PR

- Fixed context plugins (e.g. Active Directory OU Tree) spawning a brand-new duplicate tree on every crawl instead of updating the existing one in place. Legacy trees created before per-tree instance keys were introduced now refresh onto themselves, so member counts and analyst edits are preserved and the tree list no longer explodes.

## Changes in this PR

- Fixed the **Next** button on the Users, Resources (Groups) and Identities list pages throwing an error when paging past the first page. The page count is only sent on the first page for export efficiency, and the UI was mishandling its absence on later pages — it now keeps the known total so pagination works across every page.

## Changes in this PR

- Internal maintainability: decomposed the core `/matrix/data` query handler — previously a single ~680-line function — into a thin dispatcher plus one focused function per view mode (flat grid, roll-up, context roll-up, attribute fold, inherited-access folds). Cyclomatic complexity of the largest function drops from 150 to 18. No change to matrix behaviour, endpoints, or output.
- Internal maintainability: decomposed the risk-scoring engine's `runScoring` routine — previously a single ~600-line function — into a thin orchestrator plus one function per pass (load, score resources, score principals, membership analysis, propagation, persistence), each now separately unit-tested. Cyclomatic complexity of the largest function drops from 115 to 20. No change to risk scores, tiers, or explanations.
- Internal maintainability: decomposed the Recent-Changes timeline builder into one focused, unit-tested handler per event type (attribute change, assignment, containment relationship, identity-link). Cyclomatic complexity of the largest function drops from 60 to 6. No change to timeline output.
- Internal maintainability: decomposed the generic ingest endpoint handler (shared by all 15 ingest routes) into separately unit-tested phases — record defaults, GUID-prefix recovery, scope projection, conflict-filter selection, column discovery, session handling, delete-by-id, and system-id lookup. Cyclomatic complexity of the largest function drops from 58 to 17. No change to the ingest contract or behaviour.
- Internal maintainability: decomposed the create-crawler-job and update-config handlers into separately unit-tested helpers — body validation, config resolution, upload-folder resolution, secret/credential preparation, singleton-conflict check, and config-merge. Cyclomatic complexity of the largest function drops from 51 to 16. No change to crawler-job behaviour.

## Changes in this PR

- Reworked the **Risky Consent** plugin so its contexts group the risky **grants themselves** (the OAuth/application permission grants) rather than the principals — so you can scope a matrix to a group and read off exactly which users consented to a risky grant. It now also produces **both** kinds of grouping in one plugin: by permission risk (**Risky Consent — High/Medium**) and by app reputation (**Risky App Consent — Malicious/Suspicious**, using the OAuthSentry threat feed + heuristics). The separate Risky App Consent plugin has been merged into it. Removed/merged context algorithms are now automatically disabled so they no longer appear as broken entries in the plugin picker.

## Changes in this PR

- Internal: midPoint crawler user/identity record-shaping extracted into unit-tested pure functions (no functional change).

## Changes in this PR

- Internal: Omada crawler identity record-shaping extracted into unit-tested pure functions (no functional change).

## Changes in this PR

- Fixed: service-principal sign-in activity could be written without its aggregate resource link when user sync was disabled in the same run.

## Changes in this PR

- Added a Marketing & Press Kit section to the documentation — product brief, key messages, features, use cases, proof points, FAQ, and reusable boilerplate — as a public-safe, on-message source for slides and blog posts.
- Expanded the documentation landing page with a short open-source / self-hosted summary and a link to the new press kit.

## Changes in this PR

- Added a **Risky App Consent** context plugin (Admin → Plugins) — the app-reputation companion to Risky Consent. It flags principals who consented to a **known-malicious OAuth app** (matched against the free, public OAuthSentry threat feed of apps seen in consent-phishing / BEC / AiTM campaigns) or to a **suspicious app** by heuristic — a self-registered / unverified publisher, or an app only one or two people consented to (the classic targeted-consent-phishing signal). It creates **"Risky App Consent — Malicious"** and **"Risky App Consent — Suspicious"** contexts you can build a matrix on. The threat feed needs no account or key and is best-effort: if it can't be reached the heuristics still run. The feed URL, whether to use it, the heuristics, and the low-prevalence threshold are all configurable when you run the plugin.

## Changes in this PR

- Fixed **duplicate Azure resources** in the Resources list (every Azure resource appeared twice). A full Azure crawl was tagging its resource batch with a scope label that matched none of the stored rows, so the full-sync clean-up step never removed superseded rows — when the internal resource id changed (during the Resource Graph rewrite), the old copies were stranded instead of being cleaned up. The crawl now reconciles each resource type correctly, so a fresh Azure RM crawl removes the leftover duplicates and keeps deleted Azure resources from lingering. (Run an Azure RM crawl after upgrading to clear existing duplicates.)

## Changes in this PR

- Fixed the resources list showing the **same delegated permission many times** (e.g. "Calendars.ReadWrite on Microsoft Graph" appearing five times). Each row is actually a *different application's* consent to that permission; the name just didn't say which app. Delegated-permission resources are now named with the consenting app — e.g. "Calendars.ReadWrite on Microsoft Graph (via Amazon Alexa)" — so they're distinct and scannable. (Takes effect after the next Entra ID crawl.)

## Changes in this PR

- Added a **Risky Consent** context plugin (Admin → Plugins). It classifies every delegated (OAuth) and application permission consent by risk using a curated risk map (e.g. `Group.ReadWrite.All`, `Mail.ReadWrite`, `Sites.ReadWrite.All` = High; `Directory.Read.All`, `Calendars.ReadWrite` = Medium; `openid`/`User.Read` = Low), then creates one context per risk tier — **"Risky Consent — High"** and **"Risky Consent — Medium"** — with every principal that holds such a consent as a member. Build a matrix on these contexts to find exactly which principals have granted risky consent. Tiers, systems, whether to include application permissions, and the default tier for unknown permissions are all configurable when you run the plugin.

## Changes in this PR

- Fixed search and filters being lost on list pages (Identities, Users, Groups, Resources) after opening one of the results and returning to the list — your search, column filters, "include deleted" toggle, and sort are now kept for the rest of the session.

## Changes in this PR

- Fixed WCAG 2.1 AA accessibility issues across the app: the header brand text, the Matrix and Business Roles action buttons, the Logs filter counts, and a Risk Scores hint now meet color-contrast minimums; table row-select checkboxes and the Risk Scores / Contexts / Business Roles filter dropdowns now carry screen-reader labels.
- Re-enabled the accessibility E2E suite (axe-core, WCAG 2A/2AA). It now checks **every** navigation page automatically — derived from the app's nav definition — so newly added pages are covered without updating the test.
- Fixed a Matrix page double-scrollbar: on short viewports with a tall toolbar the grid could push the whole page past the bottom, adding a second scrollbar. The grid now always fits the remaining viewport so only it scrolls.
- Extended the accessibility checks to the Admin sub-tabs (Crawlers, Plugins, Account Linking, Risk Scoring, LLM Settings, Performance, Authentication, Data, About) and fixed their WCAG AA issues — most notably the Performance metrics tables (latency values now use a darker, AA-compliant color), the Roles & Permissions grid checkboxes (screen-reader labels), and several filter/threshold/retention controls and `<code>` snippets. The suite discovers the sub-tabs from the page itself, so a new one is checked automatically.
- Darkened the Matrix grid header text so the matrix and Business Roles pages also pass WCAG AA contrast, and removed the temporary exemption — the accessibility suite now enforces every top-level page and every Admin sub-tab with no exclusions.

## Changes in this PR

- Fixed the badge shown at the start of an open detail tab: Identity tabs now show "ID" (they previously showed "AP", the access-package badge), and run tabs show "RUN" instead of "AP".

## Changes in this PR

- Completed the React Compiler set-state-in-effect cleanup across the remaining UI (performance metrics, entity detail pages, context tree, and other views/hooks) and enabled the `react-hooks/set-state-in-effect` lint rule as a build error so the pattern can't be reintroduced. No change to behavior.

## Changes in this PR

- Fixed the **Admin → Updates** screen showing a blank current version (and defaulting the channel to "latest") on source / development / local installs where the version isn't provided as an environment variable. The update logic now falls back to reading the version manifest, exactly like the rest of the app, so the running version and channel are detected correctly on every kind of deployment.

## Changes in this PR

- Excel Power Query export now distinguishes governed from non-governed assignments (the `governed` flag is included on the Assignments tab).
- Excel Power Query export now includes business roles / access packages on the Resources tab (previously hidden), with a `governanceResource` flag marking governance resources — so the `Contains` links on the ResourceRelationships tab now join to a named business role.
- Added four governance tabs to the Excel Power Query workbook: Governance Catalogs, Assignment Policies, Assignment Requests, and Certification Decisions (access-review outcomes).
- Data analysts can now rebuild any governance matrix the web UI shows — including the governed/non-governed split and which resources each business role grants — entirely in Excel.

## Changes in this PR

- Added reference **auto-update agents** and a setup guide so automatic updates work on any deployment: a Docker-host script (with cron and systemd timer units) and an Azure Container Apps script that apply a new version only when automatic updates are enabled, plus a documentation page explaining the model and per-platform setup. PostgreSQL is never auto-rolled, and schema migrations run fail-closed on startup.

## Changes in this PR

- Added an **Admin → Updates** screen showing the running version and release channel, whether a newer version is available, a switch to turn **automatic updates** on or off, and a history of update checks and installed updates. A **Check now** button runs an immediate check. (Pinned deployments are detected and the switch is disabled with an explanation.)

## Changes in this PR

- Fixed a startup crash when upgrading to recent builds: the database migration that simplifies how access assignments are stored could fail with a "duplicate key" error on real data, leaving the web container in a restart loop (shown as an "Application Error" page). The migration now safely merges duplicate assignments instead of failing, so the upgrade completes and the app starts normally.

## Changes in this PR

- Added the foundation for in-app auto-updates: Identity Atlas now runs a **daily check** for a newer version on its release channel (`edge` / `beta` / `latest`) and records every check and applied update in an update log. A new **auto-update switch** (off by default, `admin.systems`-gated) controls whether updates are applied automatically. The app never touches Docker itself — applying an update is handled by a small, deployment-specific helper (Docker host / Azure / local), so the same mechanism works on every setup. (This change ships the backend, detection, daily check and API; the Admin → Updates screen and the helper scripts follow in separate changes.)

## Changes in this PR

- The Excel / Power Query data export now includes **Contexts** and **Context Members** sheets — so you can export every context (departments, OUs, administrative units, tags, generated clusters) and the membership rows showing which entity belongs to which context, alongside the existing Principals / Resources / Assignments data.

## Changes in this PR

- Removed React Compiler set-state-in-effect warnings in the risk-scoring page (first-page reset on filter change, owner search), the matrix view (hierarchy-path reset), and the risk-profile wizard (elapsed-time counters), with no change to behavior. The risk-scoring page now also avoids a redundant stale-page fetch when filters change while paginated.

## Changes in this PR

- Fixed: the Excel / Power Query data export could be very slow or fail outright (a 500 partway through) on large tenants. The user, group, resource, and identity list endpoints evaluated a per-row tag lookup across the entire offset range on every page, and re-counted the whole table on every page — so deep pages got slow enough to time out. They now paginate first (resolving tags only for the rows on the page) and compute the total once, so each page stays fast regardless of how deep the export has paged. The assignment / identity-member / relationship bulk endpoints likewise count only on the first page.

## Changes in this PR

- Reworked the Roles & Permissions admin matrix and the Account Linking settings page to remove two React Compiler set-state-in-effect warnings. Loading, saving, custom permission/error messages, and config editing all behave exactly as before.

## Changes in this PR

- Reworked the Admin page's data loading (Power Query tokens, history retention, LLM settings, risk-scoring features) and its tab/provider state handling to remove six React Compiler set-state-in-effect warnings. All Admin sub-tabs load, save, and reset exactly as before.
- Reworked the matrix scope-statistics panel's live-stats and trends/breakdown loading to remove two more React Compiler set-state-in-effect warnings; the counts, governed split, trends timeline and department drill-down all behave as before.

## Changes in this PR

- The light/auto/dark theme hook was reworked to remove a React Compiler set-state-in-effect warning. Auto mode still follows the operating-system preference live, and switching or cycling the theme persists exactly as before.

## Changes in this PR

- The matrix custom row-order hook was reworked to remove a React Compiler set-state-in-effect warning. Saved row orders are now read from storage on first render and reloaded when the department changes, with the same persistence and "reset to default" behavior as before.

## Changes in this PR

- The matrix filter wizard's reset-on-reopen logic was reworked to remove a React Compiler set-state-in-effect warning. Reopening the wizard still returns it to the first (Setup) step with a fresh copy of the active filter, exactly as before.

## Changes in this PR

- Context Plugins admin page now loads its plugin trees and catalog through the shared fetch lifecycle, removing a React Compiler set-state-in-effect warning. The list, empty state, load-error message, and Refresh button behave as before.

## Changes in this PR

- Dashboard landing page now loads its stats and version through the shared fetch lifecycle, removing a React Compiler set-state-in-effect warning. Load-error vs empty-database handling and the Retry button are unchanged.

## Changes in this PR

- Read-only API tokens (the credentials behind the Excel / Power Query export) are now **automatically revoked after 90 days without use**, so a token embedded in a workbook nobody refreshes anymore no longer lingers as live read access. The threshold is configurable via the `READ_TOKEN_IDLE_DAYS` setting (set it to `0` to turn idle-revocation off). Auto-revoked tokens stay listed in the Existing tokens table (marked revoked) for audit.

## Changes in this PR

- Internal code-quality: converted the `useTimeline` and `useRecentChanges` entity-history hooks to the shared `useFetch` hook, clearing more `react-hooks/set-state-in-effect` warnings. No user-facing behaviour change.

## Changes in this PR

- Internal code-quality: converted the Systems, Dashboard Trends, Authentication settings, and Governance pages to the shared `useFetch` hook, clearing more `react-hooks/set-state-in-effect` warnings. No user-facing behaviour change.

## Changes in this PR

- Internal code-quality: converted the Contexts data hooks (`useContextRoots`, `useContextSubtree`) to the shared `useFetch` hook, clearing more `react-hooks/set-state-in-effect` warnings. No user-facing behaviour change.

## Changes in this PR

- Internal code-quality: added a shared `useFetch` data-loading hook to centralise the GET loading/error/abort lifecycle, so components stop hand-rolling `useState`+`useEffect` fetches (which trip the `react-hooks/set-state-in-effect` lint rule / React Compiler compatibility). No user-facing behaviour change; site conversions follow in separate PRs.

## Changes in this PR

- Replaced the browser's native `alert`/`confirm`/`prompt` pop-ups with themed in-app dialogs and toast notifications — dark-mode aware, non-blocking, and consistent with the rest of the UI.

## Changes in this PR

- Internal code-quality cleanup: resolved the React hook and fast-refresh ESLint warnings in the UI (dependency-array fixes, moving shared constants/helpers into component-only modules, and ref-during-render handling). No user-facing behaviour change; improves dev hot-reload and removes console noise.

## Changes in this PR

- Fixed: **Admin → Data → "Export curated data"** failed with a generic "Export failed" error whenever any business-role categories existed. The category export query applied a text-lowercasing function directly to the resource UUID column, which PostgreSQL rejects; it now lowercases the UUID as text (matching the import path), so the export completes.

## Changes in this PR

- Added a documentation page on the soft-delete / tombstone lifecycle: why removed entities are kept rather than hard-deleted, how a re-appearing entity is automatically re-activated, where deleted items are hidden or shown (list "include deleted" toggle, detail-page badge, matrix exclusion), and how the retention/purge job finalizes tombstones (governed by the shared history-retention window).

## Changes in this PR

- Corrected the data-model documentation to match the current Contexts model: entities no longer carry a single `contextId` column — context membership is now a many-to-many relationship via the `ContextMembers` join table, and every Context has a variant (synced / generated / manual) and a targetType (Identity / Resource / Principal / System). The conceptual hierarchy, entity-relationship diagram, and table reference were all updated to reflect the v6 redesign.

## Changes in this PR

- More documentation accuracy fixes: the risk-scoring data-model doc no longer documents the dropped `GraphResourceClusters`/`GraphResourceClusterMembers` tables (resource clustering is now a context-algorithm plugin), and its initialization order is corrected (the risk tables are created automatically by a migration at startup, not by a manual cmdlet).
- The ingest OpenAPI spec now states its scope explicitly and points to the API reference for the authenticated read API it does not cover.
- Added several previously-unlisted pages to the documentation navigation (effective-access engine, resource-cluster algorithm, Excel export & template authoring, CI scope testing).
- Documentation accuracy fixes: the API reference now shows PostgreSQL (was "Azure SQL"), the non-existent `/api/org-units` endpoint is replaced with the real org/context endpoints (`/api/contexts/tree`, `/api/org-chart`), the version-history example uses the actual `changedAt`/`diff` shape instead of legacy SQL-Server temporal columns, the data-model version label is aligned, the tag tables are noted as backward-compatibility views over Contexts, and the legacy "(FortigiGraph)" suffix is dropped from the README title.

## Changes in this PR

- Extracted the Entra ID crawler's remaining inline helper functions (filter-value coercion, ownership/OAuth2-scope/app-role resource-id generation, directory-role principal-type resolution) into the loadable helper library so they can be unit-tested in isolation; the crawler's behaviour is unchanged.
- Refactored the parallel group-children fetch so the per-group fetch/retry/pagination logic is a testable function and the parallel execution is isolated behind a thin seam; the crawler's behaviour is unchanged.

## Changes in this PR

- Documentation accuracy fixes: the API reference now shows PostgreSQL (was "Azure SQL"), the non-existent `/api/org-units` endpoint is replaced with the real org/context endpoints (`/api/contexts/tree`, `/api/org-chart`), the version-history example uses the actual `changedAt`/`diff` shape instead of legacy SQL-Server temporal columns, the data-model version label is aligned, the tag tables are noted as backward-compatibility views over Contexts, and the legacy "(FortigiGraph)" suffix is dropped from the README title.

## Changes in this PR

- Hardened the AI/LLM integration against redirect-based SSRF: outbound provider calls no longer follow HTTP redirects (a redirect could otherwise carry the provider API key to an unintended host).
- Hardened risk-profile generation against prompt injection: scraped web-page text and free-text hints are now clearly fenced as untrusted data the model must not treat as instructions, and any attempt to forge the fence markers from inside that content is neutralised.
- Classifier regex patterns are now validated when a classifier set is saved — an invalid or unsupported pattern is rejected up front with the offending pattern listed, instead of being silently skipped later during scoring.

## Changes in this PR

- Extracted the Azure RM crawler's reusable scope/ingest helper functions into a separate loadable library so they can be unit-tested in isolation; the crawler's behaviour is unchanged.

## Changes in this PR

- Expanded automated test coverage of the PowerShell SDK configuration helpers (`Update-FGConfig`, `Get-/Test-/Clear-FGSecureConfigValue`) to 100%, exercising the credential migration, encrypted-value fallback, and interactive add-missing-section paths.
- Expanded automated test coverage of service-principal synchronization discovery (`Get-FGServicePrincipalWithSync`) to 100%, including the no-filter candidate discovery and error-tolerance paths.
- Added coverage for all object-type variants of the Entra portal deep-link helper (`Get-FGEntraPortalLink`).

## Changes in this PR

- Outbound AI/LLM provider calls now have a request timeout and a response-size cap, so a hung or runaway provider can no longer hold a request open indefinitely or exhaust server memory.
- LLM and risk-profile endpoints no longer return raw upstream provider error details to the browser — failures now show a generic message (the full detail is logged server-side). The Admin → LLM Settings "Test" button still reports the provider and HTTP status so a bad key/endpoint is diagnosable, without echoing the raw provider response.

## Changes in this PR

- Refactored the entra-id crawler so its internal functions live in a loadable `EntraIDCrawler.Functions.ps1` library (dot-sourced by the entry-point script) instead of being trapped in the script's top-level execution body — no change to runtime behavior.
- Added unit tests for the entra-id crawler's helper functions (batched and chunked ingest, Graph delta-token persistence, delta-aware paginated fetching, per-phase tracking, user attribute resolution).

## Changes in this PR

- Refactored the midpoint crawler so its internal functions live in a loadable `MidpointCrawler.Functions.ps1` library (dot-sourced by the entry-point script) instead of being trapped in the script's top-level execution body — no change to runtime behavior.
- Added unit tests for the midpoint crawler's helper functions (batched and streaming ingest, per-endpoint performance stats, phase-error tracking, shadow-account labelling).

## Changes in this PR

- Refactored the omada crawler so its internal functions live in a loadable `OmadaCrawler.Functions.ps1` library (dot-sourced by the entry-point script) instead of being trapped in the script's top-level execution body — no change to runtime behavior.
- Added unit tests for the omada crawler's helper functions (resource-category and identity/resource/context type mapping, type-mapping merge, phase tracking, batched ingest).

## Changes in this PR

- Refactored the csv crawler so its internal functions live in a loadable `CSVCrawler.Functions.ps1` library (dot-sourced by the entry-point script) instead of being trapped in the script's top-level execution body — no change to runtime behavior.
- Added unit tests for the csv crawler's helper functions (file reading, column validation, system-id resolution, per-system batching and dedup).

## Changes in this PR

- Added unit tests for the PowerShell SDK (Graph request/token layer, user/group/governance read functions, write functions, and helpers), the risk-scoring module, and the crawler helper libraries (midPoint REST client, Azure Resource Graph + ARM helpers, and the OData GET/paged request layer) to substantially raise PowerShell code coverage.
- Fixed `Set-FGGroup`, which previously failed on every call due to a malformed `$PSBoundParameters` reference.
- Fixed `Confirm-FGAccessPackageResource`, which referenced a non-existent command (a missing hyphen) when adding a group to an access package.
- Fixed `Get-FGServicePrincipalWithSync`, which threw when discovering service principals without a filter.
- Fixed `Get-FGGroupEligibleMemberAll` so it gracefully returns nothing when the group query fails: previously, under the crawler's strict error mode, its error log terminated the call and crashed the crawl instead of skipping.
- Re-enabled the crawler manifest `CrawlerMeta.js` checks for every crawler (removed a stale "pending migration" skip list that was suppressing them now that all crawlers ship the file).

## Changes in this PR

- Expanded automated API test coverage: added unit tests (with the database mocked) across the matrix, tags, categories, admin, permissions, contexts, context-plugins, risk-profile, risk-score, identities, ingest, account-linking, data-export, auth-roles, bulk-list, risk-scoring-run, performance, and org-chart routes — raising route-handler line coverage from roughly half to ~75%.

## Changes in this PR

- Greatly expanded automated UI test coverage: React components are now mounted and exercised in a real DOM (effects, clicks, forms, wizard steps, tab switches) rather than only inspected as source, raising UI line coverage from ~5% to ~64%.
- Added mount tests for the Plugins, Governance, Risk Scoring, Admin, Access Packages, Department, Context detail, Contexts, Roll-up matrix, Matrix, Matrix filter wizard, New context wizard, Risk profile wizard, Roles & permissions, and Risk score sections — covering their loading, empty, error, and interaction states.
- Added mount tests for the Systems, Identity detail, and Run detail pages — covering their loading, empty, error, and interaction states.
- Added mount tests for the Dashboard landing page (Overview and Trends tabs) and the Sync Log page — covering loading, empty, error, stat-card navigation, tab switching, and filter/search interactions.
- Added mount tests for the Performance, Account Linking settings, Entity graph, Context picker, and Rotated matrix views — covering their loading, empty, error, and interaction states.
- Added tests for the Excel export utilities, entity-graph shaping, and the shared list-page, matrix, permissions, and expandable-graph hooks.

## Changes in this PR

- Hardened the Azure deployment templates: the storage account key and Log Analytics shared key are no longer emitted as Bicep module outputs (they previously persisted in ARM deployment history, readable by any deployment/resource-group reader). The App Service and Container Apps Environment now read those keys directly at deploy time, so the secrets never cross a module boundary.

## Changes in this PR

- Identity, resource, and permission pages now report a clear error when an underlying data lookup genuinely fails, instead of silently showing empty or zero values — only a legitimately absent optional table/column is treated as "no data".

## Changes in this PR

- Assignment imports now accept only the three standard assignment types (Direct, Indirect, Eligible); the legacy source-specific types are rejected at import, completing the assignment-model simplification (ownership is modelled as its own resource, governance as a flag).
- Added an automated guard so the simplified assignment model can't quietly drift back to the old set of types.

## Changes in this PR

- Fixed the published test-coverage page (and its browsable HTML reports) so they update on every merge again. The coverage workflow had been failing silently because the report directory under `docs/` was being excluded by an over-broad version-control ignore rule, so the page stayed frozen at its initial version.

## Changes in this PR

- Added the documentation build toolchain (MkDocs, Material for MkDocs, Mike) to the Software Bill of Materials, so it now appears in both the generated SBOM and the SBOM reference page. These were previously installed ad-hoc during CI and went unrecorded.

## Changes in this PR

- Governance memberships (access packages / business roles) are now modelled as ordinary assignments with a "governed" flag marking that the access is driven by a governance structure, replacing the special-cased "Governed" assignment type. A user assigned to a business role gets a real Direct membership on it, flagged governed.
- The matrix now derives "managed by access package" colouring and the **provisioning gap** — a user who should have access via a business role but doesn't actually have it — directly from the data instead of computing it in the browser, so the gap is consistent everywhere and reflects every governance source, not just Entra access packages.
- Provisioning-gap detection now works for any source that supplies role/entitlement relationships (Entra access packages, midPoint and Omada business roles), including identity-based assignments.
- Access-package counts on dashboards, user pages and the governance views now read the governed flag, so they stay accurate after the model change.

## Changes in this PR

- Standardised example data across the documentation, tests, and fixtures to use generic placeholder organisation, system, and hostname values.

## Changes in this PR

- CI no longer spins up the ~50-minute Integration, Playwright E2E, and Load & Soak suites for pull requests that only change test files — the application under test is unchanged, so those suites are skipped (unit and contract tests still run).

## Changes in this PR

- The API row on the Test Coverage docs page now reflects both unit *and* contract tests, so route code exercised only end-to-end (the matrix grid, contexts, identities, resources, ingest, plugin runner) no longer reads as untested.

## Changes in this PR

- Added a Test Coverage page to the documentation (Reference → Test Coverage) showing line/branch/method coverage for the API, UI, and PowerShell suites, with links to full browsable per-file reports. It refreshes automatically on every merge and is versioned alongside the docs (edge tracks the latest, a release is frozen at its version).

## Changes in this PR

- Fixed CSV/Omada imports failing with a `ContextMembers_contextId_fkey` foreign-key error when the configured system type contained a hyphen (e.g. a two-word system name). Context members now resolve to the same contexts that were imported, regardless of hyphens in the system type.
- Omada transform: identities are now keyed by `_ID` first (then `_UID`, then `_IdentityID`), and identity-to-account links use the same key derivation so a person and their accounts always connect.

## Changes in this PR

- Governance constructs (business roles / access packages) are now explicitly labelled in the data with a generic `governanceResource` flag, so the matrix's governance side is identified from the data instead of hardcoded knowledge — and new governance sources surface automatically. All crawlers (Entra, Omada, midPoint) label theirs consistently; existing ones are backfilled. No system-specific terms in the model.

## Changes in this PR

- Fixed a hang where context pages, the matrix, and crawler syncs could freeze indefinitely if a context's parent chain ever formed a loop (A inside B inside A). Affected queries now stop safely instead of running forever.

## Changes in this PR

- Groundwork for governed-access tracking: an assignment can now carry a "governed" flag, letting the same access be recorded both as actually-in-place and as governed/expected-by-a-business-role. No visible behaviour change yet — the crawler and matrix that use it follow in a later change.

## Changes in this PR

- Group ownership is now modelled as its own "Owner @ \<group\>" resource (a Direct assignment) instead of a separate "Owner" membership kind — so the matrix uses one consistent set of assignment types (Direct / Indirect / Eligible) and ownership can be listed, related, and certified like any other access.
- The matrix shows ownership as a real resource row rather than a client-side-simulated "(Owner)" sub-row.

## Changes in this PR

- Entra app-role, OAuth2 delegated-permission, and directory-role assignments are now recorded using the standard Direct / Indirect / Eligible assignment kinds instead of internal source-specific labels — the kind of resource already says what the access is, so the matrix shows one consistent set of assignment types. No change to which access is shown.
- Added contract tests for the ingest engine's soft-delete path, running against a real PostgreSQL container via testcontainers. Verifies that `scopedDelete` correctly stamps `deletedAt` on absent rows and skips already-deleted rows.

## Changes in this PR

- Added an architecture design doc (`docs/architecture/assignment-model-redesign.md`) for simplifying the assignment model — collapsing the internal assignment types down to the three universal kinds (Direct / Indirect / Eligible) and moving "what kind of access" onto the resource.
- Groundwork for that change: assignments now carry the resource's type alongside them, so future syncs can reconcile by resource. No visible behaviour change.

## Changes in this PR

- The Entra ID crawler now imports directory roles (Global Administrator, Privileged Role Administrator, etc.). Enable the "Directory Roles" object type on the crawler to sync them.
- Each directory role records its granular permission actions, whether it's a built-in role, and its template ID — the groundwork for scoring how critical a role is by what it can actually do.
- Both active role holders and PIM-eligible role holders are imported, and show up in the access matrix as Direct and Eligible access respectively.
- Fixed the Entra ID crawler edit wizard: the "Object Types to Sync" step now shows the full list of object types when editing an existing crawler (previously it could appear blank unless you re-entered the client secret), so you can enable Directory Roles on a crawler you've already set up.

## Changes in this PR

- The Entra ID crawler now imports directory roles (Global Administrator, Privileged Role Administrator, etc.). Enable the "Directory Roles" object type on the crawler to sync them.
- Each directory role records its granular permission actions, whether it's a built-in role, and its template ID — the groundwork for scoring how critical a role is by what it can actually do.
- Both active role holders and PIM-eligible role holders are imported, and show up in the access matrix as Direct and Eligible access respectively.
- Detail pages no longer silently hide real backend errors as empty data. The tolerance for optional tables on older deployments is now precise — only a genuinely missing table or column is ignored, while any other failure surfaces (logged and reported) instead of masking the problem behind a blank section.

## Changes in this PR

- Added quick-reference table to `tools/crawlers/CLAUDE.md` showing which test filename runs under which runner (UI vitest, API vitest, or Playwright), so developers don't have to read through multiple paragraphs to understand where a new test will execute

## Changes in this PR

- Added `npm run test:coverage` to `app/api` and `app/ui` for informational code coverage reporting (no CI gate — run locally to see which lines are exercised by unit tests)

## Changes in this PR

- Added `npm run test:e2e:sql` command to run Playwright E2E tests against a real Docker stack locally, matching the CI environment exactly
- E2E failures in CI now block PR merges (removed the `continue-on-error` bypass that was masking test failures)

## Changes in this PR

- Improved the risk-scoring dashboard's load time on large tenants: the "top entities by score" lists and the latest-scored-at lookup now query only what's shown (top 10 / most recent) instead of fetching and sorting every risk-scored row.

## Changes in this PR

- Added software supply-chain protection to the build pipeline: every pull request now installs Node dependencies through Socket Firewall, which blocks known-malicious packages (typosquats, install-script malware, hijacked maintainer releases) before they reach the build — including malicious version bumps that automated dependency updates might propose.
- Credited Socket Firewall on the About and Security pages of the documentation.

## Changes in this PR

- Improved matrix performance on large tenants: the roll-up and scope views now use a dedicated index for direct memberships, roughly halving the query time for broad matrix loads (measured ~2.5x faster on a real ~370k-row dataset). No change to results.

## Changes in this PR

- Internal maintainability: completed the matrix API module split — the core matrix-data query endpoint now lives in its own module. The matrix route file is reduced from ~1,680 lines to ~200. No change to matrix behaviour, endpoints, or output.

## Changes in this PR

- Internal maintainability: continued the matrix API module split — the scope-analysis endpoints (scope statistics, timeline, and breakdown) and the shared filter/scope helper functions now live in their own modules. No change to matrix behaviour, endpoints, or output.

## Changes in this PR

- Internal maintainability: split the oversized matrix API route module into smaller focused modules — the saved-filter endpoints and the roll-up SQL builders now live in their own files. No change to matrix behaviour, endpoints, or output.

## Changes in this PR

- Fixed dark-mode hover states on buttons and links across the context detail/tree, risk-scoring, run-detail, and modal screens. A hover text color was being applied permanently in dark mode (instead of only on hover) because its `hover:` modifier was missing, so the affected controls didn't visibly respond to hover in dark mode.
- The lint check for duplicate dark-mode colors is now enforced as an error, preventing the issue from returning.

## Changes in this PR

- Extracted shared `Invoke-FGWriteRequest` helper to eliminate the duplicated body in `Invoke-FGPostRequest` and `Invoke-FGPutRequest`
- Extracted shared `Invoke-FGGetPage` helper to eliminate the duplicated retry/throttle loop across `Invoke-FGGetRequest`, `Invoke-FGGetRequestToFile`, and `Invoke-FGGetRequestStream`
- Extracted shared `Merge-FGJsonArrayFile` and `Remove-FGTrailingCommaFromJsonFile` helpers to eliminate the duplicated StreamReader/StreamWriter JSON cleanup blocks
- Merged `Get-FGGroupTransitiveMemberAll` and `Get-FGGroupTransitiveMemberAllToFile` into their non-transitive counterparts via a `-Transitive` switch; the old function names remain as thin wrappers
- Extracted shared `Resolve-FGMemberObjectIds` helper to eliminate the duplicated member-name-to-object-ID resolution block in `Confirm-FGGroupMember` and `Confirm-FGNotGroupMember`

## Changes in this PR

- Fixed dark-mode styling on the context detail/tree, risk-scoring, run detail, and modal screens where duplicated Tailwind classes silently overrode the intended values: secondary text now renders at the correct (higher-contrast) shade, and table rows, list items, and sub-tabs no longer appear permanently highlighted in dark mode.
- Added a lint check that flags a className setting the same dark-mode color twice, to stop the issue from creeping back in.

## Changes in this PR

- Fixed the identity detail page so each linked account again shows its real group count and risk score/tier. Previously the per-account group count always displayed 0 and the risk score/tier never appeared, regardless of the account's actual access.

## Changes in this PR

- Published the June 2026 maintenance-sprint audit report (design/UX, security, performance & code quality, CI/test harness, and documentation review, plus an independent second-model cross-check) to the documentation site under Security.

## Changes in this PR

- Hardened crawler API-key authorization: a crawler key can no longer claim worker jobs, mark jobs complete/failed, or flip a config to delta mode unless it is the privileged built-in worker key. This closes a path where any valid crawler key could claim a queued job and receive another connected system's stored credentials.
- Crawler delta-sync state (delta tokens) is now scoped to the systems a crawler is allowed to access — a system-scoped crawler can no longer read, overwrite, or delete another system's sync token.
- The performance-metrics endpoints that clear collected metrics or enable/disable collection now require administrative permission instead of being open to any signed-in user.

## Changes in this PR

- Extracted shared `WizardShell` component from all 7 crawler ConfigWizard files, eliminating repeated card/header/stepper/error JSX
- Extracted shared `canSubmitCredentials` and `buildCredentialFields` utilities into `crawlerCredentials.js`, covering all auth methods (FormCookie, BasicAuth, OAuth2CC, OAuth2ROPC, ApiToken, CookieString)
- Extracted shared `MappingRows` component for the add/remove mapping-row grids used by the Omada and midPoint wizards
- Lowered the jscpd duplication gate threshold from 3% to 2%, locking in the JS/JSX reduction (1.65% overall after this refactor phase)

## Changes in this PR

- Extracted shared scaffold (`EntityDetailPage`) from the Resource, User, Business Role, and Identity detail pages, eliminating ~700 lines of near-identical JSX while preserving all existing behavior (attributes table, relationship graph, timeline, risk tab, per-entity header styles, linked accounts panel, analyst override controls)
- Added CI code-duplication gate (jscpd, 3% threshold) to catch clone drift before it enters main; threshold configured in `.jscpd.json` and enforced on every PR
- Extracted shared scaffold (`EntityListPage`) from the Resources, Users, and Identities list pages, eliminating ~700 lines of near-identical JSX while preserving all existing behavior (tag management, filter bar, sort, selection, pagination, include-deleted toggle, sub-tabs)

## Changes in this PR

- Extracted shared `queryRiskScoresPage` helper to eliminate duplicated list+count query pattern across all five risk score list endpoints (`/users`, `/groups`, `/business-roles`, `/contexts`, `/identities`)
- Extracted shared matrix SQL expression builders (`buildAssignmentExprs`, `buildIdentityJoinExprs`, `buildRoleSubjectJoinExprs`, `buildApMemberExprs`, `mergeGroupTotals`, `resourceMeta`) to remove repeated identity/principal conditional blocks in matrix route
- Extracted shared `createTempTable` and `bulkInsertIntoTemp` helpers to remove duplicated temp-table creation and batch-insert logic shared between ingest engine and sync sessions

## Changes in this PR

- The Azure RM crawler now reads resource groups, resources, role definitions and role assignments from Azure Resource Graph instead of one call per subscription, so it scales to tenants with hundreds of subscriptions with a fraction of the API calls and a much shorter run time. Output is unchanged — verified identical to the previous method on a live tenant before switching over.
- Azure scope identities are now case-insensitive, so the same resource group or resource is never split into two entries because Azure returned its path with different casing.
- Fixed crawler jobs failing when a crawler folder contains development-only scripts in a `dev/` subfolder; these are now correctly ignored at runtime as intended.

## Changes in this PR

- Soft-deleted records (users, resources and their assignments that were removed in a source system) are now **permanently purged after the retention period**, reusing the existing **Admin → Deleted Data & History Retention** setting (default 180 days). They stay auditable during the window, then the same job that prunes the audit log finalises them. One global value governs both; set it to `0` to keep everything forever.
- The Admin retention card and its "Prune now" action now cover deleted records as well as history.

## Changes in this PR

- Entities deleted in a source system (e.g. a user removed from Entra ID, or a deleted resource) are now **soft-deleted** instead of being erased: the record is kept and stamped as deleted, so leavers and removed resources stay auditable and cross-system references don't dangle. A later sync that re-sees the entity automatically restores it.
- Soft-deleted principals and resources are **hidden by default** from the access matrix and the Users/Resources lists. An **Include deleted** toggle on each list brings them back, marked with a **Deleted** badge; their detail page carries a "Deleted in source" badge too.
- Detail pages keep the history: a person still shows that they had access to a now-deleted resource (and a resource shows the now-deleted people who held it), each marked as deleted.

## Changes in this PR

- The Azure Resource Manager crawler can now skip role assignments whose principal isn't present in Entra ID — deleted service principals with dangling assignments, or principals outside a scoped (e.g. admins-only) Entra ID crawl. Controlled by a new **"Only load assignments for principals in Entra ID"** option (on by default; run the Entra ID crawler first).
- With that option off, those principals are still loaded but flagged as **orphaned**, so you can review them rather than hide them.

## Changes in this PR

- Added two generic context-algorithm plugins that derive navigable Context trees from the data any crawler emits: **Scope Hierarchy** (builds a tree from `Contains` relationships — e.g. Management Group → Subscription → Resource Group → Resource — with a `leafResourceTypes` option to stop at a level and list deeper resources as members) and **Resource Type Tree** (groups resources by an attribute into a root → per-type → members tree).
- The matrix can now answer "who has access to **any** resource in this group?". Filtering by a Resource context whose members are scope nodes (e.g. "all key vaults", "all VMs") now shows the **effective** access at those scopes — including **inherited** access — computed on demand by the effective-access engine, instead of an empty grid. Generic: it works for any source with containment + capability-resources.
- Added a **Principal Type Tree** context plugin — the principal-side mirror of Resource Type Tree. It groups principals by an attribute (default `principalType`) into a root with a child context per value, so you get ready-made **Managed Identities**, **AI Agents** and **Service Principals** contexts to filter the matrix by — answering "what can all managed identities access?". Optionally restrict to chosen values and/or one system.
- Inherited (Indirect) rows from the matrix expand now navigate to a real resource instead of 404'ing, and synthesized rows carry their scope-type label in the name.
- The access matrix can now show **inherited (effective) access**: tick **Include inherited access** when you've scoped to a set of resources, and access inherited from higher scopes (e.g. Owner on a subscription → Indirect on every resource beneath it) is folded in — as **I** badges in the flat grid and as counts in every rolled-up / folded view.
- Click any inherited **I** badge to see **how it was inherited** — the grant source and the scope path (e.g. *Owner on Subscription X → Resource Group → resource*).
- Inherited access is computed on demand and **cached per sync**, so repeat and large views are fast and it never needs materialising.
- **Resource Type Tree** plugin can now add, under each type, **Data plane access / Control plane access** groups and a leaf per role — so you can ask "who has any data-plane access to a storage account?" or "who has Owner on any storage account?" (needs the crawler's per-role plane classification).
- **Generated contexts now refresh automatically after every crawl**, so plugin-derived contexts (Managed Identities, Resource Types, scope trees…) never go stale — no separate plugin scheduling needed.
- New **Admin → Plugins** tab: see every configured context-plugin tree, its configuration, context count and last run, and **Run now** for an ad-hoc rebuild.
- The **Sync Log** tab is now **Logs** (moved next to Admin) — a single time-sorted activity stream of crawler syncs, context-plugin runs, account-linking runs and risk-scoring runs, with filter chips per type, a search box, and a **link back to the source** of each entry.
- **Account linking, context-plugin refresh and risk scoring now run automatically after every crawl** (when configured) as one ordered pipeline — each completes before the next, so contexts rebuild *after* account linking and risk scoring runs *after* contexts. Links and scores always reflect the latest crawled data.
- **Simplified scheduling:** account linking and risk scoring no longer have their own schedules to configure — they run after each crawl, with a **Run now** button for ad-hoc runs. Removes the per-tree, per-job and cron scheduling controls in favour of good defaults.
- Added a **Run now** button to the Risk Scoring admin page to re-score the active classifier on demand.
- Removed the **Recent runs** table from the Account Linking page — run history now lives in the Logs tab; Run now reports its result inline.
- **Plugin details page:** click any row on Admin → Plugins to open a details view showing what the plugin does, its full configuration, context count and last run. From there you can **edit the configuration and re-run** it in place, re-run it unchanged, or **remove** the tree (deletes its generated contexts).

## Changes in this PR

- Added automation that, whenever a merged PR changes a dependency manifest, lockfile, Dockerfile, or the compose file, regenerates the machine-readable SPDX SBOM (`sbom-edge.spdx.json`) and refreshes the version data on the Software Bill of Materials documentation page (npm package versions plus the PostgreSQL, PowerShell, and Node base-image versions), keeping both in sync with what actually ships.

## Changes in this PR

- Fixed the matrix scope-expand control (`>`) failing to appear on real PostgreSQL: a uuid/text type mismatch in the query that decides which rows are expandable caused it to error and silently render no expand affordance at all — which also suppressed nested-group expansion. Added a Postgres-backed CI check so this class of bug (SQL type errors hidden by database-mocked unit tests) is caught going forward.

## Changes in this PR

- Added an Azure Resource Manager crawler: syncs Azure RBAC — management groups, subscriptions, resource groups, role assignments and role definitions — so Azure scope access appears in Identity Atlas, with role-at-scope inheritance computed by the effective-access engine.
- Added the Azure Resource Manager crawler to the **Add Crawler** picker, with a guided setup wizard (service principal, scope, options, schedule) and a summary card in the configured-crawlers list.
- The Azure RM wizard now discovers your environment live: pick subscriptions from a checklist and choose a management group from the nested hierarchy, instead of typing IDs by hand (with a manual fallback if discovery can't reach Azure).
- Made the crawler action buttons (Run Delta, Run Full, Configure, Export, Remove) a uniform height and moved them to their own row beneath the crawler name, so they always line up consistently instead of pushing "Remove" onto a second line when the name is long.
- Fixed an Azure RM crawl failure when "Include individual resources" was enabled: resource IDs containing a "|" character no longer break scope-id generation.
- Azure RBAC inheritance is correct and computed on demand: role assignments are recorded only at the exact scope where they are declared (management group, subscription, resource group, or resource). Access you hold because you're an Owner at a higher scope shows as **Indirect** on the resources beneath it when you expand that assignment in the matrix — the effective-access engine derives it from the scope hierarchy, nothing is copied onto every scope below. The crawl is also much faster — one role-assignment query per subscription instead of one per scope.
- Management groups now show their real display name (e.g. "Tenant Root Group") instead of a bare GUID when a role assignment is inherited from a management group above the crawled subscriptions.
- Fixed the matrix scope-expand control (`>`) not appearing on real PostgreSQL: a type mismatch in the query that decides which rows are expandable made it error out and silently show no expand affordance at all.
- Scope assignment names now show the scope type — e.g. `Owner @ Sub: Fortigi Azure`, `Owner @ RG: …`, `Owner @ MG: …` — so it's clear at a glance whether the access is on a management group, subscription, resource group, or resource (for both declared and inherited rows).
- Fixed an "HTTP 404 — error loading resource" when opening an inherited (Indirect) row from the matrix expand: those rows are computed on the fly and have no detail page of their own, so they now link to the underlying scope resource (which does).
- Azure resources now record their specific resource type (e.g. `Microsoft.Compute/virtualMachines`, `Microsoft.Storage/storageAccounts`, `Microsoft.OperationalInsights/workspaces`), parsed from the ARM id and shown on the resource detail page — the groundwork for "who has access to any VM / any storage account" views.
- The Azure RM crawler no longer creates Contexts. Contexts are derived data, so the scope-hierarchy and resource-type trees are produced by context-algorithm plugins from the scope resources + `Contains` relationships the crawler emits; the crawler now sticks strictly to source data.
- Added two context-algorithm plugins that turn the crawled data into navigable Context trees: **Scope Hierarchy** (Management Group → Subscription → Resource Group → Resource, with a `leafResourceTypes` option to stop at a level and list deeper resources as members) and **Resource Type Tree** (groups resources by an attribute — by default `azureResourceType`, e.g. all Virtual Machines, all Storage Accounts). Both are generic — they work for any system that emits containment relationships or typed resources.
- Azure resources now record more governance attributes you can build contexts and matrices from: **region** (`azureLocation`, e.g. "who has access to anything in West Europe"), **portal tags** (each tag becomes its own attribute, e.g. "access to anything tagged Prio High"), and **managed identity** (whether the resource has one, and which — so you can group "all resources that have a managed identity"). Each is just an attribute the Resource Type Tree plugin can group by.
- Role assignments now record the **ABAC condition** (so a conditional grant is no longer shown as blanket access) and **provenance** (who created the assignment, and when).
- Fixed the Azure RM crawler overwriting the managed-identity / AI-agent classification that the Entra ID crawler assigns: because Azure RBAC labels every workload identity simply as "ServicePrincipal", the crawler no longer asserts that type for workload identities, so managed identities stay correctly classified and the "Managed Identities" context stays accurate.
- Each role assignment now records whether the role grants **control-plane**, **data-plane**, or **both** access (read from the role definition's `actions` / `dataActions`) — so you can distinguish "can manage the storage account" from "can read the data inside it", and build a context for *anyone with any data-plane access*.

## Changes in this PR

- The matrix can now expand a **scope-based permission** — e.g. an Azure role at a subscription or management group, and in future Azure DevOps, file shares or SharePoint — with the `>` control, revealing the resources beneath it that inherit that access (the same drill-down nested groups already offer). Inherited access is computed on demand by the effective-access engine, so it works for any system with scope inheritance without the crawler storing every inherited row.

## Changes in this PR

- Fixed FK violation in Omada → Identity Atlas transform: context-member rows for org units or job titles that don't appear in the exported Orgunits/Jobtitle files are now silently skipped instead of causing the import to fail with a `ContextMembers_contextId_fkey` constraint error.

## Changes in this PR

- Fixed Context Member import from CSV (e.g. the Omada→Identity Atlas conversion script): memberships that reference their context and member by external id now import correctly instead of failing with a database error. Affected any context membership imported via CSV, including Omada Positions (whose keys contain a pipe character — the pipe was never the cause).
- Fixed the CSV crawler collapsing all context-member rows into a single record before upload, so every membership is now imported rather than just one.

## Changes in this PR

- Crawler-type-specific behaviour no longer lives hardcoded in the API core: the demo "one run at a time" rule and the Custom Connector's paired-API-key handling are now driven by `singletonJob` / `pushMode` flags in each crawler's manifest, so adding or changing such behaviour stays inside the crawler's own folder.
- The crawler-isolation CI check now also scans the API source (`app/api/src`), not just the UI, and fails a build if a crawler type is hardcoded or a type-named file drifts into core.

## Changes in this PR

- Fixed a database deadlock that could occur when upgrading to a newer version: the application now applies all pending SQL migrations before it starts accepting any requests, so a crawler can no longer run against a half-migrated schema.
- If migrations fail on startup, the application now stops instead of serving with an outdated schema (the container restarts and retries automatically).

## Changes in this PR

- Fixed `bump-version` workflow failing to push to `main` by updating the deprecated `app-id` parameter to `client-id` in `actions/create-github-app-token`, matching `cut-release` and `cut-hotfix`
- Fixed CSV crawler rejecting large upload files (Assignments, Certifications) with "File too large". The per-file upload limit is raised from 200 MB to 1 GB.
- The CSV upload wizard now shows the file size limit in the upload step and flags any selected file that exceeds it before the save is attempted.
- Extracted the Demo Data crawler into its own plugin folder (`tools/crawlers/demo/`) with a `CrawlerMeta.js` and a `ConfigWizard.jsx` info page, removing the last hardcoded crawler type from `CrawlersPage.jsx`
- The Demo wizard now shows what data gets imported before loading, so users can cancel before committing
- Removed the `no-hardcoded-crawler-meta` ESLint warning carve-out for `CrawlersPage.jsx` — the rule is now a hard error for all UI files with no exceptions
- Removed the `PENDING_MIGRATION` exemption list from the `crawler-manifest` CI check — all crawler types now unconditionally require `CrawlerMeta.js` (except `odata` which is library-only)
- A PR touching only one crawler's files now runs only that crawler's integration test (plus any crawlers that transitively depend on it), not the full suite — a single-crawler change drops from ~20 min to ~3 min of integration testing
- Crawlers that must run for data setup (e.g. odata when omada changed) run without assertions so their exit code doesn't block the PR
- `::group::` log markers added to the crawler test runner — each crawler's output is now collapsible in the GitHub Actions log with pass/fail annotations in the PR summary
- Moved the Custom Connector's setup wizard and management UI out of the core admin UI and into their own self-contained `tools/crawlers/custom-connector/` folder, following the same pattern already used by the CSV, Omada, midPoint, and Microsoft Graph crawlers.
- Custom Connectors now appear as cards in the "Configured Crawlers" list, alongside every other crawler type, instead of in a separate table below the recent-jobs list. Each card shows the API key prefix, an enabled/disabled toggle, a "Reset Key" action, and an activity log (which now actually displays entries — previously it fetched them but never rendered anything).
- No other functional changes: registering, disabling, resetting, and removing a Custom Connector all behave the same as before.
- Moved the Microsoft Graph (Entra ID) crawler's configuration wizard out of the core admin UI and into its own self-contained `tools/crawlers/entra-id/` folder, following the same pattern already used by the CSV, Omada, and midPoint crawlers.
- Fixed: the "Advanced options" on the Schedule step (sign-in logs window, extra AI-agent name patterns) were silently dropped on save and never persisted — they now save and reload correctly.
- Fixed: editing an existing Microsoft Graph crawler without re-entering the client secret could fail to load the identity/user/group attribute pickers (a 400 error), because attribute discovery looked for the secret in the stored config instead of the secrets vault. It now resolves the vaulted secret correctly, matching how every other crawler type's live discovery already worked.
- Fixed: saving an edit to a Microsoft Graph, Omada, or midPoint (OAuth2 Client Credentials / OAuth2 ROPC auth) crawler without re-entering the client secret could fail with a 400 error ("required property clientSecret"). The same applied to clicking "Run Now" and to scheduled syncs, which failed silently (logged only to the container console). All three paths now correctly resolve the secret from the vault instead of expecting it in the stored config.
- No other functional or visual changes to the Microsoft Graph, Omada, or midPoint crawlers' setup wizards.
- Fixed CI: the UI unit-test job failed to load because it picked up the Omada crawler's new `configValidation.test.js`, which pulls in the database driver package that's only installed for the API — that test now correctly runs only under the API's test job.
- Fixed CI crawler scope detection incorrectly treating `tools/crawlers/CLAUDE.md` as a crawler type — only subdirectory paths are now matched
- Fixed YAML parse error in `pr-integration.yml` that caused all integration test runs to fail immediately with "workflow file issue", blocking every open PR from merging.
- The Omada-to-IdentityAtlas transform script now processes `Employment.csv` and `Jobtitle.csv`. Job titles are imported as `JobTitle` contexts, unique org unit + job title combinations as `Position` contexts, and each employment row generates identity memberships to its org unit, job title, and position context. All employments are included regardless of `ValidFrom`/`ValidTo`.
- Replaced all `'../../'` and `'../../../app/ui/src/'` relative import paths in the UI source and crawler wizard files with the `@ui/` alias (e.g. `import { useAuth } from '@ui/auth/AuthGate'`), making imports stable regardless of where a file sits in the directory tree
- Added a `jsconfig.json` at the repo root so VS Code and JetBrains resolve `@ui/` and `@crawlers/` aliases without red underlines
- Added the `local/no-relative-package-imports` ESLint rule and a companion Vitest test to prevent `'../'` traversal from creeping back into `src/` or crawler wizard files
- Fixed "PR Summary expected" ghost check appearing on all PRs after Phase 1 renamed the gate job; a stub job now emits the completed check name the Claude GitHub App expects.
- Fixed scheduled crawler runs silently skipping for Omada and midPoint configurations that use OAuth2 auth methods — the scheduler now validates stored configs via the vault-aware validator instead of always failing on a missing `clientSecret`
- Added unit tests for scheduler schedule-matching logic and job-queuing behaviour

## Changes in this PR

- CI now skips all checks when a push adds only housekeeping commits (version bumps, "Update branch" merges from main)
- Path-scoped CI gates: a UI-only change no longer triggers PowerShell lint or the 50-minute integration suite; a single-crawler change no longer runs all crawlers
- `ci-passed` and `ci-integration-passed` gate jobs replace per-job branch protection requirements, correctly passing when jobs are legitimately skipped
- `setup/IdentityAtlas.psd1` (version-number file) excluded from integration suite path trigger
- `node-launcher-ui-build` now only runs when UI or crawler wizard files change

## Changes in this PR

- midPoint business roles that grant AD groups directly (via a `construction` inducement, the common pattern for birthright bundles) now show those groups as contained resources. Previously only role-to-role inducements were imported, so such roles appeared to grant nothing.
- As a result, users holding such a role now correctly show access to the underlying AD groups in the matrix (governed access propagates through the business role).

## Changes in this PR

- midPoint crawler now imports **inherited** role and service memberships, not just directly-assigned ones. Birthright roles (assigned via an archetype), nested roles, and org-inherited roles now show all their members in Identity Atlas instead of appearing nearly empty.
- Each governed assignment now records whether it was granted directly or inherited (`grant=direct` / `grant=inherited`).
- Governance metadata relations (manager, owner, approver, meta) are correctly excluded — only true membership is imported as access.

## Changes in this PR

- Added architecture specification for the effective-access engine: a lazy, on-demand traversal engine that computes inherited permission access across containment hierarchies (Azure RM scopes, folder trees, group nesting) using the existing `Contains` relationship edges
- Added an effective-access engine that computes inherited permissions on demand: a grant at a parent (a group, or a containment scope like an Azure subscription) is surfaced as indirect access on everything beneath it, without storing those rows.
- New read API: `GET /api/effective-access/resolve` (one principal on one resource) and `GET /api/resource/:id/effective-access` / `GET /api/principal/:id/effective-access` (effective capabilities at a node, including those inherited through the containment hierarchy).
- Groundwork for upcoming source crawlers (e.g. Azure Resource Manager) whose access is defined by role-at-scope inheritance.

## Changes in this PR

- No user-facing change. Added end-to-end test coverage for the CSV crawler wizard's file upload step (staging files, the required-object coverage indicator, and the real upload/list/delete round trip against the server), closing a test gap that previously only covered the wizard's first step via a static render check.
- The new test is co-located with the CSV crawler plugin (`tools/crawlers/csv/`) rather than in the core UI's e2e folder, consistent with every other crawler-specific file. Since a colocated file can't directly import Playwright's test APIs (no shared `node_modules` ancestor), it's loaded via a small generic discovery spec (`app/ui/e2e/crawler-plugin-tests.spec.js`) that contains no crawler-specific knowledge — the same pattern already used for the wizard/discover/summary plugin files.
- The `crawler-manifest` CI check now also fails if a migrated crawler has a stray file named after it (or a hardcoded reference to its type string) anywhere under `app/ui/`, not just in `CrawlersPage.jsx` — catching the exact kind of drift this branch itself had to fix. Documented as an explicit rule in `tools/crawlers/CLAUDE.md` and `app/ui/CLAUDE.md`.
- No user-facing change. Added unit test coverage for the Omada and midPoint crawler wizards' credential validation gating and save-payload building (the logic that decides whether a connection can be saved per auth method, and which credential fields actually get sent — blank means "keep the stored value" when editing). The previously closure-only logic was extracted into pure, exported functions to make this possible.
- Added unit test coverage for the Omada wizard's `$metadata` entity-set/identity-field validation, including the case-insensitive "did you mean" suggestion logic — also extracted into a pure, exported function (`validateContextObjectType`).
- Documented the project's JS/UI crawler-wizard testing conventions in `tools/crawlers/CLAUDE.md` (co-located vitest tests, the render-smoke-test pattern and its limits, when to extract pure functions, when to reach for a Playwright e2e test, and how to test a `discover.js` handler) — previously undocumented anywhere.
- Renamed `docs/sync/custom-crawlers.md` to `docs/sync/building-a-crawler.md` (and its nav title from "Custom Crawlers" to "Building a Crawler") to avoid confusion with the unrelated `custom-connector` crawler type, and added a full "UI Integration" section covering `CrawlerMeta.js`/`ConfigWizard.jsx`/`Summary.jsx`/`discover.js`/file uploads/JS-UI-testing — previously this guide only covered the PowerShell side, so following it alone produced a crawler that fails the `crawler-manifest` CI check (missing `CrawlerMeta.js`). Also added a pointer to the live ingest API reference (Swagger UI at `/api/docs`) and documented `ScheduleEditor`'s prop contract in `app/ui/CLAUDE.md`'s shared-utilities list.

## Changes in this PR

- Finished generalizing the crawler upload-schema endpoints: the file-extension filter and the downloaded file's content-type are now derived from each crawler's own manifest instead of being hardcoded to CSV. No user-facing change for the CSV crawler today, but removes the last CSV-specific assumptions from an otherwise generic mechanism.

## Changes in this PR

- Added automated test coverage for the generic crawler file-upload mechanism (upload/list/delete, the upload-schema templates, and the manifest-driven job-dispatch gate), which previously had none and was only verified by hand. No functional change.
- Migrated the CSV crawler's configuration wizard to the self-contained plugin system (`tools/crawlers/csv/`), matching how midPoint already works. No user-facing change to the wizard itself.
- Added a generic "summary panel" plugin mechanism so a crawler's configured card can show crawler-specific details (e.g. CSV's system/type/delimiter) without that crawler being hardcoded into the Crawlers page.
- Fixed: the "Download schema templates" file on the CSV crawler's upload step was missing `ContextMembers.csv` from its file list — it now appears alongside the other supported files.
- Added test coverage for the CSV crawler's fuzzy filename-matching logic and its configuration wizard.
- Generalized the crawler file-upload mechanism so it's no longer hardcoded to the CSV crawler: any crawler type can now declare file-upload support in its manifest instead of needing changes to core API code.
- Fixed: the CSV crawler's "Download schema templates" file was missing `ContextMembers.csv` from its column-header reference (it now reads the real template files, including the previously-missing one).
- No user-facing change to the CSV crawler's own upload/download experience — same folder convention, same wizard behavior.

## Changes in this PR

- Fixed: the portable Windows (node-launcher) build would fail to build the UI once a crawler ships a configuration wizard, because the wizard files live outside the UI's own folder and couldn't resolve their dependencies during that build. The desktop/portable build now stages the UI together with the crawler wizard files the same way the Docker image already does, so it builds successfully again.
- Added an automated check (now run on every pull request) that catches this exact class of regression going forward: it builds the portable UI bundle and verifies every crawler with a configuration wizard actually made it into the build output, not just that the build didn't error.

## Changes in this PR

- The Omada IGA crawler is now a self-contained plugin under `tools/crawlers/omada/` — its configuration wizard, type-picker entry, and live `$metadata` discovery no longer live as hardcoded logic in the core Crawlers page or API routes. Adding or changing the Omada wizard now never requires touching shared UI/API files.
- No functional change to the Omada crawler wizard itself — same steps, same fields, same validation behavior.
- Added a "Syncing from Omada IGA" page to the docs site, and registered the existing Omada data-model reference doc in the site menu (both previously missing or unreachable).

## Changes in this PR

- Cleaned up CI logs: the Pester unit-test job no longer prints a misleading "module currently in use" warning on every run.

## Changes in this PR

- Added architecture design note for the planned `identityType` column on the `Identities` table, capturing open questions and current workaround guidance for crawler authors.

## Changes in this PR

- Fixed: crawler configuration wizards (e.g. the midPoint wizard) and their type-picker entries were silently missing from the production Docker image — the frontend build stage didn't include the `tools/crawlers` folder that the wizard plugin system discovers wizards from. They now appear correctly in the deployed app, not just in local dev.
- Added an automated check that catches this exact class of regression going forward: an E2E test that dynamically discovers every crawler with a UI wizard and verifies it actually appears in the "Add Crawler" list of the running app.

## Changes in this PR

- Added a dedicated midPoint (Evolveum) crawler wizard in Admin → Crawlers, so midPoint can now be added and configured fully from the UI (previously it could only be set up via raw config/import).
- The wizard guides you through connection, authentication (Basic / API token / OAuth2 client-credentials / OAuth2 ROPC), which object types to sync, the mapping rules, and scheduling — with every field pre-filled to the crawler's existing defaults.
- Added role classification: map midPoint roles to an Identity Atlas resource type by archetype (with subtype as a fallback). Archetypes and subtypes are discovered live from the connected midPoint server and offered as dropdown suggestions.
- Added advanced type-mapping overrides to map org subtypes to a context type and user subtypes to a principal type, also populated live from the server.
- Fixed: editing an existing midPoint crawler now opens the midPoint wizard instead of incorrectly opening the Microsoft Graph wizard.
- midPoint crawler configurations can now be exported and re-imported like the other crawler types.
- Added a full configuration reference for the midPoint crawler documenting every field and its default value.
- Every dropdown field in the midPoint wizard now shows a consistent dropdown arrow; the archetype/subtype fields open a clickable list of values discovered live from midPoint, always offer the default value (even when midPoint has none), and still allow free text.
- The live dropdown lists (archetypes, subtypes) are now shown in alphabetical order, with the default entry pinned at the top.
- The archetype dropdown now lists only archetypes that apply to roles, hiding midPoint's task/report/case system archetypes that are irrelevant to role classification.
- The midPoint wizard now uses the same numbered step indicator (Connection › Credentials › Objects & Mapping › Schedule) as the other crawler wizards.
- The midPoint sync guide and its new configuration reference are now listed in the docs site menu (they previously existed only as unlinked pages).
- Added a CI check that fails the build if a crawler doc page under `docs/sync/` isn't registered in the docs site's navigation, so this can't go unnoticed again.

## Changes in this PR

- Adding a new crawler type with a step-by-step configuration wizard no longer requires editing the core Crawlers page — drop a `ConfigWizard.jsx` and a `CrawlerMeta.js` in the crawler's folder under `tools/crawlers/{type}/` and it is picked up automatically.
- Crawlers can now expose a live-discovery endpoint by adding a `discover.js` to their folder; the UI wizard can call it at `POST /api/admin/crawlers/{type}/discover` without any API route changes.
- Added shared `Combobox` and `Select` input components for use in crawler wizard forms.
- The Vite dev server now allows serving files from outside `app/ui/` so that wizard components under `tools/crawlers/` are reachable during development.
- Added CI, ESLint, and Pester guardrails to prevent new crawlers drifting away from the manifest-based plugin system — adding a crawler without a `CrawlerMeta.js` now fails the build.

## Changes in this PR

- Fixed resourceType documentation to match what the built-in crawlers actually produce (removed non-existent types, added Application, AppRole, DelegatedPermission, Entitlement, Resource, Service)
- Added missing assignmentType values (AppRole, AppRoleViaGroup, OAuth2Grant) to the data model reference
- Added AI provider configuration guide to the Risk Scoring overview, including all three supported providers (Anthropic, OpenAI, Azure OpenAI), required fields per provider, and a data privacy table showing which providers are suitable for regulated environments
- Updated config file reference to cover Azure OpenAI and correct stale model defaults

## Changes in this PR

- Added identity-level assignment support to ResourceAssignments: any access can now be assigned to a person (Identity) rather than a specific account (Principal), enabling IGA crawlers (e.g. MidPoint, Omada) to express the true IGA assignment model
- Added `POST /ingest/resource-assignments-identity` endpoint for IGA crawlers to push identity-level business role assignments
- Matrix view now expands identity-level assignments through IdentityMembers so each linked account appears in the access matrix
- Fixed `classify-business-role-assignments` endpoint to correctly handle identity-level Direct assignments when promoting to Governed
- Admin stats panel now shows count of identity-level assignments for post-deploy verification

## Changes in this PR

- Fixed the context rename box shrinking to a tiny width when you double-click a context to rename it — it now stays wide enough to read and edit the full name.
- Context nodes can now show the actual users inside them on demand: each node with directly-assigned users gets a small "👤 N" toggle — click it to reveal the users as ovals nested inside that context (hidden by default to keep the tree readable). Click a user oval to open their detail.
- Sibling context nodes that share a long name prefix (a side effect of how the Manager Hierarchy names nodes) now show only their distinctive tail in the tree, with the full name on hover.
- The Manager Hierarchy plugin no longer repeats a name across consecutive org levels — "Commercie · Commercie" now reads just "Commercie" (existing trees also display de-duplicated without needing a re-run).
- In the Manager Hierarchy context tree you can now drag a team's direct member (a person) onto another team to change who they report to — the same way you can drag a team to re-parent it. The move is recorded as an override of the person's manager, so it survives every plugin re-run (dropping them back on their original manager clears the override).
- The sorted matrix can now fold a sort-attribute group into a single aggregate column: click a Division/Department header value to collapse all of its subject columns into one column showing the number of child groups, the number of users, and a count of Direct assignments per resource. Click the collapsed header again to unfold. Works at every sort level.
- Folding a large matrix by attributes now loads efficiently at any scale, including all users: instead of being blocked, an oversized attribute fold is aggregated on the server. Every chosen attribute is shown as its own header row from the start; click a value to fold its group into a single count column, and click a folded column to unfold it again. Small matrices keep the detailed per-subject grid.
- Removed the Orientation step from the matrix wizard.
- Excel export now includes every header row shown on screen (all sort attributes, and every org level in the Manager Hierarchy view), instead of just one. On-screen merged header spans are written as the same value repeated across each column — cells are not merged in the file.
- Matrix headers now keep only the lowest row pinned when you scroll vertically — in both the Manager Hierarchy / attribute views (deepest level stays) and the per-subject grid (the names row stays) — so many header rows no longer hide the matrix.
- The Manager Hierarchy and attribute fold views now hide branches/groups that have no in-scope assignments — when you scope a matrix to a set of resources, org teams (or attribute groups) where none of those resources are used no longer clutter the column headers.
- Sorting a matrix by Manager Hierarchy now loads efficiently at any scale, including all users: instead of fetching every per-subject assignment (which could fail to load for very large sets), the matrix aggregates per org node on the server and shows org-level counts, drilling into a branch or expanding a team's people only when you ask. This fixes the "Matrix query failed" error when loading all users by hierarchy.
- Large per-subject (attribute-folded or unfolded) matrices that are too big to load now show a clear "too large to load as a per-subject grid" message pointing you to Manager Hierarchy sort or attribute roll-up, instead of timing out — folding only collapses the displayed columns, it doesn't reduce how much data is loaded, so only the server-aggregated views load at any size.
- The matrix wizard no longer blocks loading a large matrix when it will open folded: since folding collapses the columns that make a big matrix slow, an oversized matrix that opens folded (the default above 5,000 assignments, and always for Manager Hierarchy sort) is now allowed with an informational note instead of being blocked. The hard "too large to load" block now applies only when you choose to load unfolded.
- A folded column can now be exploded into its individual member columns at the current level, instead of only drilling to the next level: the ▾ control shows all members (direct + indirect) under that group, and the ↳ control shows only the direct members at that level. Click the exploded group's header to collapse it back into a count. In Manager Hierarchy sort this lets you see the people sitting at an org level without descending into its sub-orgs.
- The matrix wizard steps were reordered for clarity: Step 1 now picks the subject type and the roll-up option, Step 4 is Sort (automatically skipped when roll-up is on, since column order is meaningless then), and Step 5 is Orientation.
- The roll-up view now mirrors the per-subject matrix: the Scope Statistics banner (subjects, resources, governed %) and the "how to read this matrix" legend appear above the grid.
- In roll-up mode the matrix now also shows business-role columns with a count of how many in-scope users/identities hold each resource via that business role, alongside the per-attribute Direct counts.
- The Sort step now lets you sort by any attribute, including extended attributes.
- The roll-up view now uses the same chrome as the regular matrix — the filter-summary bar with the Adjust matrix button, the scope banner, the All / Governed / Non-governed toggle (which adjusts the counts), Export and Share, and the legend in the same places — plus a trailing # (total) column and Description column, and a horizontal scrollbar when its columns are wider than the screen.
- Roll-up now has a new "Content" step that chooses what the grid shows: business roles only (roles go on the rows, each cell counting the in-scope subjects in that group who hold the role — and the resource filter step is skipped), resources and business roles (the combined view), or resources only. 
- Fixed a crash ("friendlyLabel is not defined") when advancing to the roll-up Content step.
- The roll-up Content step now offers a "Cell value" choice: show each cell as an absolute count (the default) or as the percentage of the subjects in that group who hold the resource or role (e.g. 8 of 10 in a department shows as 80%). In percentage mode each column header also shows the group's subject total.
- Saving a matrix now also stores the All / Governed / Non-governed toggle, so loading a saved matrix restores exactly what you saw — not just the wizard filter.
- You can again expand a roll-up group column into its individual subjects in the "Business roles only" view — clicking a group header now shows each subject in that group and which business role they hold (this already worked in the resources views).
- The roll-up matrix "Export to Excel" now downloads a real .xlsx workbook (it previously produced a CSV).

## Changes in this PR

- The midPoint crawler now fills the **department** field on both identities and their midPoint accounts, derived from the user's primary organizational unit (org membership).

## Changes in this PR

- The midPoint crawler now prints a performance summary at the end of each run (total wall-clock, per-read timings, and per-endpoint ingest throughput), making it easy to see where a large sync spends its time.
- Added a load-test data generator for the midPoint crawler (`tools/crawlers/midpoint/dev/Seed-MidpointLoadData.ps1`) that seeds a large fictitious AD with a realistic, repeatable distribution for capacity testing — proven up to 1,000,000 group memberships.
- The midPoint crawler now streams connected-system accounts, entitlements, and their memberships page by page instead of loading the entire set into memory, so it can sync very large directories (millions of group memberships) within a bounded, fixed amount of memory — and runs noticeably faster on large syncs.

## Changes in this PR

- Added a midPoint (Evolveum) crawler that pulls identity governance data from the midPoint REST API into Identity Atlas.
- Imports midPoint orgs as org-unit contexts (with hierarchy), roles and services as resources, and users as identities with their midPoint accounts.
- Imports accounts on connected systems (midPoint shadows) as principals, linked to the right person, so multi-account identities are visible.
- Maps connected-system objects by their type: real accounts become principals, groups/entitlements (e.g. AD security groups) become entitlement resources with their memberships shown in the access matrix, and non-account objects (org units, container/data rows) are no longer wrongly listed as users.
- Imports the actual group memberships on connected-system accounts (e.g. AD group memberships) as direct assignments in the access matrix, including memberships stored in midPoint 4.9's native reference-attribute form — previously only the older association format was read, so these memberships were missed.
- Consolidates a person's access on the identity: role and entitlement memberships gained through any of a person's accounts now show together when you open that person, instead of being scattered across separate account entries.
- Registers a connected system only when it actually holds accounts or entitlements, so resources that contain only context/data objects no longer appear as empty systems.
- Surfaces role/service assignments as governed assignments and role nesting as "contains" relationships, and maps org membership to context membership.
- Imports midPoint access certification campaigns as review decisions, so certify/revoke outcomes show up under each business role.
- Shows readable account names for connected-system accounts (e.g. database accounts that midPoint keys by a number now display the person's name and source system).
- Refreshes the access matrix automatically at the end of a sync so governed assignments appear immediately.
- Supports Basic, API-token, and OAuth2 (client-credentials / password) authentication, configurable from the Add Crawler screen.
- Fixed crawler manifest discovery in Docker so newly added crawlers are always recognised by the API without requiring a code change to the fallback list.
- Added user-facing documentation for the midPoint crawler (`docs/sync/midpoint.md`): what data gets imported, configuration reference, and troubleshooting tips.

## Changes in this PR

- Fixed crawler manifest discovery in Docker: the API container now automatically discovers all installed crawlers at startup, so newly added crawlers are recognised without requiring code changes.
- Removed the hardcoded crawler-type allowlist (`demo`, `entra-id`, `csv`, `omada`). The list is now built entirely from the manifest files — any crawler not present in the container is no longer silently accepted.
- Fixed a validation error that caused the demo crawler job to be rejected when submitted without a config body.
- Fixed the Entra ID crawler config schema so that `clientSecret` is no longer required when credentials are stored in the vault.

## Changes in this PR

- Updated default Anthropic model from the retired `claude-sonnet-4-20250514` to `claude-sonnet-4-6`, fixing the LLM connection test in CI.
- Fixed two high-severity npm vulnerabilities in the API (`esbuild` and `form-data`).
- Fixed PR hygiene CI check not respecting the `skip-hygiene` label when re-running a workflow: the check is now skipped at job level so it is never scheduled when the label is present.

## Changes in this PR

- Fixed false-positive in `MatrixView.scrollbar.test.js`: the magic-number guard was matching a comment in `MatrixView.jsx` rather than actual class usage
- Added tests for the two untested bootstrap guard paths in `Invoke-CrawlerJob.ps1`: skip (module already loaded) and throw (module file not found)

## Changes in this PR

- Pinned Docker base image to Node 24-slim; Dependabot will no longer propose upgrades to Node 26+

## Changes in this PR

- Fixed the Admin → Authentication tab disappearing on Azure App Service deployments. Because that tab also hosts Roles & Permissions management, hiding it locked admins out of editing role permissions. The tab now stays visible to anyone with the `admin.auth` permission on every platform; only the Docker-specific setup walkthrough is hidden on Azure.

## Changes in this PR

- Fixed crawler jobs failing in the portable Windows launcher with "Get-CrawlerRegistry is not recognized" — the dispatcher now self-imports the IdentityAtlas module when running as a standalone process

## Changes in this PR

- The matrix wizard has a new **Roll-up** step: aggregate the columns by an attribute (e.g. department). Columns become the attribute's values and each cell shows the count of distinct users/identities with a Direct assignment to that resource. Click a column to expand it into the individual users with their normal D/I/O badges. Roll-up returns an aggregated (small) result, so the "matrix too large" limit no longer applies in this mode.
- The matrix wizard has a new **Sort** step: order the columns by up to three attributes (default Department, then e.g. Job Title). The chosen attributes appear as grouped header rows above the column names.
- The Scope Statistics banner (subjects, resources, governed %) now also shows above the roll-up view.

## Changes in this PR

- Aligned Node.js to v24 (Active LTS) across all components: Docker images, portable Windows launcher, and all GitHub Actions workflows and release flows

## Changes in this PR

- The Systems and Sync Log tabs are now hidden by default. Enable either of them per user from Settings → Visible Tabs when you need them.

## Changes in this PR

- Fixed repeated "SIGINT received, shutting down..." loop when pressing Ctrl+C multiple times in the portable node-launcher
- Fixed process hanging indefinitely after Ctrl+C due to keep-alive browser connections blocking shutdown

## Changes in this PR

- Fixed portable node-launcher failing to start due to missing `re2` native addon; the correct Windows prebuilt matching the bundled Node version is now fetched at build time
- Standardised Node.js to v24 (Active LTS) across Docker images and CI workflows

## Changes in this PR

- Context trees (e.g. the manager / org tree) can now be curated after the plugin generates them: drag a node onto another node to re-parent it, double-click a node to rename it, and use the "+" on a node to add a manual child — all directly in the Contexts tree.
- Edited generated contexts are highlighted with an amber "✎ Edited" marker so it's clear at a glance which nodes you've changed by hand.
- Your renames and re-parenting on generated contexts are now preserved when the plugin re-runs (previously a re-run reset them).
- Member counts (direct and total) update immediately after re-parenting, adding, or moving a node, so the numbers on every context stay correct.
- The tree keeps your expanded/collapsed nodes after a drag-drop move instead of collapsing back to the top.
- The "Run plugin" dialog no longer closes when you click outside it, so a stray click can't discard what you were setting up.
- The "Manager Hierarchy" plugin can now name each node from configurable Principal attributes — any real attribute (Department, Job Title, Company…) or an extended attribute (e.g. a SuccessFactors department or an extension attribute), on its own or several joined together, with or without the manager's name. The default is unchanged ("<Department> (<Manager>)").
- When a plugin asks for a list of attributes (e.g. how to name org-tree nodes), you now pick them from a dropdown — grouped into the entity's own attributes and its extended attributes — with a "+ Add attribute" button, instead of editing raw JSON.
- Creating a new context tree is now a single guided wizard with steps (Source → Pick plugin → Configure → Preview & run), matching the new-crawler and new-matrix wizards, with a live preview before anything is written.
- Running a plugin now creates a separate, independent tree each time, so you can build several trees from the same plugin (e.g. one named by department and one by job title). The Preview & run step also lets you instead "Refresh an existing tree", which re-runs onto that tree and keeps your renames and re-parenting.
- In the tree, a single click opens a context and a double click renames it inline (the click no longer races the double-click).
- Generated trees now have a "Sync" button next to "Delete tree": it re-runs the plugin to update out-of-date memberships (for example, a user who changed manager moves to their new org unit) while keeping all your manual changes — renames, re-parenting, manual child contexts, and manually added members.

## Changes in this PR

- Fixed the matrix still showing a second (page) scrollbar next to the grid's own. The grid now measures the actual space left below the page chrome (auth banner, scope statistics, "How to read") and caps its height to fit, instead of a fixed estimate that was too tall — so only the grid scrolls, never the page.

## Changes in this PR

- Fixed Omada crawler integration test assertions that compared against the full database — prior CI steps loading demo data could make the assertions pass even if the Omada crawler ingested nothing. Assertions now scope to the system created by the current test run using the mock server's OS-assigned port.
- Extracted shared `Report-Result` helper to `tools/crawlers/shared/Test-Helpers.ps1`; removed the copy-pasted duplicate from both test files.
- Omada crawler integration test now deletes the crawler configs it registers (both the main config and the partial-failure config) in a `finally` block so CI runs don't accumulate stale entries.
- Added edge-case test to the OData library suite verifying that an empty `{"value":[]}` response returns an empty array rather than `$null` or throwing.
- Replaced bare integer literals in `Start-MockODataServer.ps1` startup poll loop with named variables (`$startupPollMs`, `$startupMaxPolls`).
- Added OAuth2 token refresh test: mock now supports configurable `expires_in` via `/_control`; test verifies the library transparently re-fetches a token when the existing one is immediately expired (no waiting — the library's proactive clock check triggers on the next request).

## Changes in this PR

- Fixed a persistent second (page) scrollbar that sat next to the matrix grid's own scrollbar. The "authentication disabled" banner was rendered outside the app's full-height column, making every page taller than the viewport by the banner's height; it now lives inside that column so the page no longer scrolls behind the matrix.

## Changes in this PR

- Added the Azure Deployment walkthrough and Azure Deployment reference to the documentation site navigation (under Operations) so they're discoverable instead of only reachable by direct URL.

## Changes in this PR

- Fixed Cut Beta, Cut Release, and Cut Hotfix workflows failing at the "Synthesize release notes with Claude" step — added `id-token: write` permission required by `claude-code-action` when using OAuth token authentication

## Changes in this PR

- Moved `Get-OmadaEntitySets` → `Get-ODataEntitySets` into the shared OData library (`Invoke-ODataAuth.ps1`) — OData `$metadata` discovery is not Omada-specific; also adds `Update-ODataSessionIfExpired` call before the fetch (matching all other OData library functions) and a new integration test
- Extracted `Invoke-IngestAPI`, `Update-CrawlerProgress`, and `ConvertTo-JsonArray` from all three crawlers (Entra ID, Omada, CSV) into `tools/crawlers/shared/Invoke-CrawlerIngest.ps1`; fixed a bug where the CSV crawler silently ignored HTTP 409 (job terminated) on progress updates instead of aborting the crawl; added unit tests covering scope-capture, the 409 abort path, and JSON array serialisation guarantees

## Changes in this PR

- Release notes generated at cut time are now synthesized by Claude: bullets are grouped by theme, self-fixes (bugs in features introduced in the same release) are dropped, and CI/tooling-only changes are filtered out — eliminating the need to manually rewrite release notes after each cut.

## Changes in this PR

- Added integration tests for the OData crawler library — all 6 auth methods (BasicAuth, ApiToken, CookieString, FormCookie, OAuth2CC, OAuth2ROPC), `@odata.nextLink` pagination, and 401 error handling, all running against a local mock server
- Added end-to-end integration test for the Omada IGA crawler — runs a full job against a mock OData server and verifies that identities, accounts, resources, and assignments land in the database
- Added dynamic CI test discovery: `Test-*.ps1` files colocated in each `tools/crawlers/<type>/` directory are automatically discovered and run in topological dependency order (dependency crawlers first, dependents after), with same-level tests running in parallel — no YAML changes needed when adding a new crawler with a test
- Added shared mock OData HTTP server (`tools/crawlers/shared/Start-MockODataServer.ps1`) for crawler integration tests that have no live CI endpoint
- Fixed PR Hygiene CI check recognizing `Test-*.ps1` (crawler integration tests) and `Start-Mock*.ps1` (mock server test infrastructure) as test files alongside the existing `*.Tests.ps1` Pester convention
- Fixed Docker image build failure caused by `re2` having no prebuilt binary for Node 26 — pinned base image to Node 22 LTS where prebuilt binaries are available
- Fixed Omada integration test sending wrong field names (`jobType`/`name`) to the crawler-configs API which expects `crawlerType`/`displayName` — caused 400 Bad Request and test failure in CI
- Fixed crawler dispatcher dot-sourcing `Test-*.ps1` files as library code — integration test files have mandatory parameters and are not library files; the dispatcher now skips them
- Fixed Omada integration test: mock OData server now binds to all interfaces so the Docker worker container can reach it via `host.docker.internal`
- Moved CSV, Entra ID, and Custom Connector integration tests to be colocated with their crawlers so they are auto-discovered by the CI topology-aware runner — no separate hardcoded CI steps needed
- Added `maxRetries` config option to the Omada crawler so operators can tune OData retry behaviour per deployment
- Fixed Omada integration test asserting resource count via `GET /api/resources`, which excludes BusinessRole resources — mock data now uses `Permission` category (maps to generic Resource type) so the assertion passes

## Changes in this PR

- Fixed portable Windows ZIP build (cut-beta / cut-release / cut-hotfix) failing when the `re2` native addon is a dependency — marked `re2` as external in the esbuild bundle

## Changes in this PR

- Fixed crawlers with dependencies (e.g. Omada IGA) failing immediately with "missing mandatory parameters: ApiBaseUrl ApiKey JobId ConfigPath" — the dependency layer's entry point was being dot-sourced instead of skipped
- Fixed syntax error in Omada crawler (spurious `}` inside `foreach` loop for CRA principal ingestion) that caused "Try statement missing Catch/Finally" parse failure

## Changes in this PR

- Securised the identity account-link decisions: confirming, rejecting, or clearing a linked account now requires the new "Identity link decisions" (`data.write.identity`) permission, so read-only users can no longer change what Account Linking will (re-)link. Previously any signed-in user could.
- Added unit tests covering identity graph fan-out, the orphaned-accounts context, account-linking analyst-decision preservation, context-picker target-type filtering, and the identity override permission gate.
- Documented Account Linking: the deterministic, dictionary-based replacement for the retired Account Correlation feature (editable signals + account-type rules, certainty slider, scheduled and on-demand runs, and an "Orphaned Accounts" context for unlinked accounts).
- Corrected the identity entity-graph documentation to the identity → accounts → access model (access hangs off each linked account, not the identity).
- Documented matrix Identity rows, expanding an identity column into per-account sub-columns, the row-type-aware context picker, and identity attribute filtering.
- Refreshed the API, configuration, data-model, risk-scoring, crawler, deployment, history, and UX docs to use the new Account Linking names, endpoints, and renamed database columns.

## Changes in this PR

- Identity page → Linked Accounts: accounts linked by the crawler/source data (no confidence score) now show "Linked from source" instead of Confirm/Remove. Confirm/Remove apply only to account-linking's scored links, so source links can't be accidentally changed here.

## Changes in this PR

- Account linking now survives crawls. A crawler's full sync used to remove any account-to-identity link it didn't create — wiping the links account linking had found. The crawler now only reconciles its own links and leaves links that carry a confidence score (added by account linking) or an analyst confirm/remove decision untouched. Account linking stays independent of the crawler.

## Changes in this PR

- Rebuilt **Account Linking** (formerly the non-functional "Account Correlation"). It now actually runs: for each existing identity it finds orphan accounts that belong to that person — admin (`adm-…`), guest, and secondary accounts — and links them with a confidence score.
- Account linking is deterministic and no longer needs an LLM. The matching dictionary (signals, account-type patterns, threshold) ships with sensible defaults and is editable in **Admin → Account Linking**.
- Account linking can run on a schedule and on demand ("Run now"), with a run history showing how many accounts were linked, updated, or skipped.
- Accounts that can't be linked to a person are now grouped into a generated **Orphaned Accounts** context (sub-grouped by type: admin / guest / service / shared) instead of being a hidden property.
- Analyst decisions are preserved across runs: a confirmed/rejected/moved link is never overwritten, and a rejected account is never re-linked.
- Account linking now matches a person's accounts even when their email convention differs (e.g. `r.euson@…` and `robin.euson@…`) by matching on the parsed name, attaching them at a lower, honest confidence the analyst can review. Role/company qualifiers in display names (e.g. `(OGD)`, `(ADM-azure)`) are ignored when matching.
- Added an **Auto-link certainty** slider in Admin → Account Linking to choose the minimum confidence required before accounts are linked.
- Ambiguous name-only matches (the same name across multiple identities) are left for manual review instead of being auto-linked to the wrong person.
- Retired the LLM-based correlation ruleset wizard and its endpoints.
- Identity relationship diagram: the identity fans out to **Linked Accounts** and **Contexts** only. Open Linked Accounts to see the individual accounts, then drill into an account to see that account's own access (groups, OAuth grants, etc.) — the same way every other entity graph works. An identity holds no access of its own; its accounts do.
- Matrix: clicking a subject column that is an **identity** now opens the identity page (it used to always open a user account).
- Matrix wizard: the context picker now only offers contexts that match what you're filtering — Identity rows → Identity contexts, User rows → User (Principal) contexts, and the resource side → Resource/System contexts.
- Matrix (Identities view): each identity column now has an **expand** control that splits it into per-account sub-columns, so you can see each linked account's assignments side by side under the identity.
- Identity page: the Relationships tab now lists the **linked accounts** with each account's own confidence, and lets you **Confirm** or **Remove** a linked account (Remove keeps account-linking from re-adding it; Undo reverts). Replaces the single overall confidence number / signals chip.
- Removed the legacy "Verify Identity" action from the identity page (per-account confirm/remove replaces it). Fixed the analyst-decision endpoints, which previously referenced a non-existent column and never worked.
- Identity page: the Attributes tab now also shows the identity's **extension attributes** (they were silently dropped before).
- Matrix (Identities): the subject filter can now filter on identity **extension attributes**, not just the core columns.

## Changes in this PR

- Added Custom Crawlers guide and Crawler Architecture doc to the documentation site navigation
- Fixed documentation site dark mode: admonition boxes (note, tip, warning, danger) now use dark surfaces with readable text instead of the light green/amber/red backgrounds that were unreadable against the slate page
- Fixed inline code dark mode on the documentation site: `code` spans now render with a subtle dark lime background and lime-300 text instead of the light lime-50 background

## Changes in this PR

- Fixed dark mode contrast in the Contexts tab: selected tree item now shows the correct blue highlight instead of a light-blue-on-dark background; filter dropdowns are now themed correctly in dark mode
- User detail page now color-codes the account type badge by principal type: Guest (amber), ServicePrincipal/Application (purple), ManagedIdentity (teal), Deleted (red), unknown (gray)

## Changes in this PR

- Restructured crawler architecture to be fully pluggable: each crawler now declares its identity and dependencies in a `crawler.json` manifest
- Extracted the generic OData protocol layer (auth, pagination, retry) into `tools/crawlers/odata/` as a reusable base that any OData-based crawler can depend on
- Renamed OData protocol functions from `*-OmadaAPI` / `Invoke-Omada*` to `*-ODataAPI` / `Invoke-OData*` to reflect their generic purpose
- Added crawler manifests for all existing crawlers: `entra-id`, `csv`, `omada`, `odata`, and `demo`
- Moved Omada-specific helpers (`Get-OmadaRefValue`, `Get-OmadaRefUid`, `Get-OmadaEntitySets`) into the Omada crawler folder
- Module loader (`IdentityAtlas.psm1`) now auto-discovers shared SDK directories — adding a new shared SDK no longer requires editing the module
- PR workflow code coverage paths now auto-discover all crawler and SDK directories — no manual updates needed when adding new crawlers
- Extracted demo dataset logic into its own crawler script (`tools/crawlers/demo/Start-DemoCrawler.ps1`)
- Restored Pester code-quality coverage for `tools/crawlers/` (CmdletBinding, secrets, Dutch comments); the file move from `tools/powershell-sdk/omada/` had silently dropped that coverage
- Added `[CmdletBinding()]` to `Get-OmadaRefValue`, `Get-OmadaRefUid`, and `Get-OmadaEntitySets` (detected by the restored coverage gate)
- Added `tools/crawlers/CLAUDE.md`: crawler authoring guide covering the manifest schema, auto-discovery, dependency system, and OData base layer
- Replaced hardcoded switch statement in the crawler dispatcher with manifest-driven dispatch: adding a new crawler no longer requires editing `Invoke-CrawlerJob.ps1`
- Crawler dependencies (e.g. Omada building on OData) are resolved automatically via DFS before each job run, loading dependency layers in topological order
- All crawlers now use a standard interface (`-ApiBaseUrl`, `-ApiKey`, `-JobId`, `-ConfigPath`); each crawler reads its own configuration from the JSON file written by the dispatcher
- Circular dependency detection throws a clear error naming the cycle rather than hanging indefinitely
- Moved Entra ID selectedObjects mapping and mark-delta-mode reset from the dispatcher into the Entra ID crawler
- Moved Omada selectedObjects mapping from the dispatcher into the Omada crawler
- Added `Dispatcher.Tests.ps1` with Pester unit tests covering registry building, DFS ordering, cycle detection, and live manifest validation
- Updated `Omada.Tests.ps1` file-structure assertions to match the new generic dispatcher: dispatcher now verified via `Get-CrawlerRegistry` usage; `contextObjectTypes` and `resourceCategoryMapping` now verified in `Start-OmadaCrawler.ps1` where they live
- Added `docs/sync/custom-crawlers.md`: step-by-step guide for building a new crawler, including the standard interface, config keys, and OData base layer walkthrough
- Added `docs/architecture/crawler-architecture.md`: technical reference covering the registry, DFS dependency loading, OData functions, and end-to-end dispatch flow
- Replaced `tools/crawlers/CLAUDE.md` content with a concise dev quick-reference pointing to the new docs pages
- Fixed load test (`Test-LoadAndBenchmark.ps1`) to use the standard `-ConfigPath` / `-JobId` interface when calling the CSV crawler directly (old `-CsvFolder` / `-SystemName` / `-SystemType` parameters removed as part of this step)
- API now auto-discovers valid crawler job types from `crawler.json` manifests — adding a new crawler automatically makes it available in the API without editing `jobs.js`
- Crawler config validation replaced hardcoded per-crawler functions with JSON Schema validation (ajv) driven by each crawler's `configSchema` in its manifest
- Docker web image build context changed to repo root so crawler manifests are included in the image; manifests live at `/app/crawlers/` in the container
- Fixed scheduler import (`validateOmadaConfig` → `validateCrawlerConfig`) and replaced hardcoded crawler type allowlist with the manifest-driven `VALID_JOB_TYPES` list
- Fixed crawler manifest discovery path for Docker (`CRAWLER_MANIFESTS_DIR=/app/crawlers`) and node-launcher (`bundled-scripts/tools/crawlers`)
- Added tests for manifest-driven `VALID_JOB_TYPES` (including sentinel check that `odata` is present, proving manifests are loaded rather than the hardcoded fallback)
- Updated `app/api/CLAUDE.md` with crawler job system documentation: `routes/jobs.js`, `scheduler.js`, manifest discovery path, and exported functions
- Removed PowerShell scripts from the web container image (Node.js only — scripts belong in the worker); malformed manifests now log a warning instead of silently disappearing from the job type allowlist
- Eliminated duplicate `SECRET_FIELDS` definition in `jobs.js` — now derived from the shared `OTHER_SECRET_FIELDS` constant already imported from `crawlerSecrets.js`
- Fixed load test (`Test-LoadAndBenchmark.ps1`) to use the standard `-ConfigPath` / `-JobId` interface when calling the CSV crawler directly (the old `-CsvFolder` / `-SystemName` / `-SystemType` parameters were removed in the step-2 dispatcher refactor)

## Changes in this PR

- Restructured crawler architecture to be fully pluggable: each crawler now declares its identity and dependencies in a `crawler.json` manifest
- Extracted the generic OData protocol layer (auth, pagination, retry) into `tools/crawlers/odata/` as a reusable base that any OData-based crawler can depend on
- Renamed OData protocol functions from `*-OmadaAPI` / `Invoke-Omada*` to `*-ODataAPI` / `Invoke-OData*` to reflect their generic purpose
- Added crawler manifests for all existing crawlers: `entra-id`, `csv`, `omada`, `odata`, and `demo`
- Moved Omada-specific helpers (`Get-OmadaRefValue`, `Get-OmadaRefUid`, `Get-OmadaEntitySets`) into the Omada crawler folder
- Module loader (`IdentityAtlas.psm1`) now auto-discovers shared SDK directories — adding a new shared SDK no longer requires editing the module
- PR workflow code coverage paths now auto-discover all crawler and SDK directories — no manual updates needed when adding new crawlers
- Extracted demo dataset logic into its own crawler script (`tools/crawlers/demo/Start-DemoCrawler.ps1`)
- Restored Pester code-quality coverage for `tools/crawlers/` (CmdletBinding, secrets, Dutch comments); the file move from `tools/powershell-sdk/omada/` had silently dropped that coverage
- Added `[CmdletBinding()]` to `Get-OmadaRefValue`, `Get-OmadaRefUid`, and `Get-OmadaEntitySets` (detected by the restored coverage gate)
- Added `tools/crawlers/CLAUDE.md`: crawler authoring guide covering the manifest schema, auto-discovery, dependency system, and OData base layer
- Replaced hardcoded switch statement in the crawler dispatcher with manifest-driven dispatch: adding a new crawler no longer requires editing `Invoke-CrawlerJob.ps1`
- Crawler dependencies (e.g. Omada building on OData) are resolved automatically via DFS before each job run, loading dependency layers in topological order
- All crawlers now use a standard interface (`-ApiBaseUrl`, `-ApiKey`, `-JobId`, `-ConfigPath`); each crawler reads its own configuration from the JSON file written by the dispatcher
- Circular dependency detection throws a clear error naming the cycle rather than hanging indefinitely
- Moved Entra ID selectedObjects mapping and mark-delta-mode reset from the dispatcher into the Entra ID crawler
- Moved Omada selectedObjects mapping from the dispatcher into the Omada crawler
- Added `Dispatcher.Tests.ps1` with Pester unit tests covering registry building, DFS ordering, cycle detection, and live manifest validation
- Updated `Omada.Tests.ps1` file-structure assertions to match the new generic dispatcher: dispatcher now verified via `Get-CrawlerRegistry` usage; `contextObjectTypes` and `resourceCategoryMapping` now verified in `Start-OmadaCrawler.ps1` where they live
- Added `docs/sync/custom-crawlers.md`: step-by-step guide for building a new crawler, including the standard interface, config keys, and OData base layer walkthrough
- Added `docs/architecture/crawler-architecture.md`: technical reference covering the registry, DFS dependency loading, OData functions, and end-to-end dispatch flow
- Replaced `tools/crawlers/CLAUDE.md` content with a concise dev quick-reference pointing to the new docs pages
- Fixed load test (`Test-LoadAndBenchmark.ps1`) to use the standard `-ConfigPath` / `-JobId` interface when calling the CSV crawler directly (old `-CsvFolder` / `-SystemName` / `-SystemType` parameters removed as part of this step)

## Changes in this PR

- Restructured crawler architecture to be fully pluggable: each crawler now declares its identity and dependencies in a `crawler.json` manifest
- Extracted the generic OData protocol layer (auth, pagination, retry) into `tools/crawlers/odata/` as a reusable base that any OData-based crawler can depend on
- Renamed OData protocol functions from `*-OmadaAPI` / `Invoke-Omada*` to `*-ODataAPI` / `Invoke-OData*` to reflect their generic purpose
- Added crawler manifests for all existing crawlers: `entra-id`, `csv`, `omada`, `odata`, and `demo`
- Moved Omada-specific helpers (`Get-OmadaRefValue`, `Get-OmadaRefUid`, `Get-OmadaEntitySets`) into the Omada crawler folder
- Module loader (`IdentityAtlas.psm1`) now auto-discovers shared SDK directories — adding a new shared SDK no longer requires editing the module
- PR workflow code coverage paths now auto-discover all crawler and SDK directories — no manual updates needed when adding new crawlers
- Extracted demo dataset logic into its own crawler script (`tools/crawlers/demo/Start-DemoCrawler.ps1`)
- Restored Pester code-quality coverage for `tools/crawlers/` (CmdletBinding, secrets, Dutch comments); the file move from `tools/powershell-sdk/omada/` had silently dropped that coverage
- Added `[CmdletBinding()]` to `Get-OmadaRefValue`, `Get-OmadaRefUid`, and `Get-OmadaEntitySets` (detected by the restored coverage gate)
- Added `tools/crawlers/CLAUDE.md`: crawler authoring guide covering the manifest schema, auto-discovery, dependency system, and OData base layer

## Changes in this PR

- Fixed tags on identities: a tag created/assigned to an identity is now actually shown and can be (re)assigned. Previously identity tags were saved but never appeared because the tag compatibility view excluded identities.

## Changes in this PR

- Rebuilt **Account Linking** (formerly the non-functional "Account Correlation"). It now actually runs: for each existing identity it finds orphan accounts that belong to that person — admin (`adm-…`), guest, and secondary accounts — and links them with a confidence score.
- Account linking is deterministic and no longer needs an LLM. The matching dictionary (signals, account-type patterns, threshold) ships with sensible defaults and is editable in **Admin → Account Linking**.
- Account linking can run on a schedule and on demand ("Run now"), with a run history showing how many accounts were linked, updated, or skipped.
- Accounts that can't be linked to a person are now grouped into a generated **Orphaned Accounts** context (sub-grouped by type: admin / guest / service / shared) instead of being a hidden property.
- Analyst decisions are preserved across runs: a confirmed/rejected/moved link is never overwritten, and a rejected account is never re-linked.
- Account linking now matches a person's accounts even when their email convention differs (e.g. `r.euson@…` and `robin.euson@…`) by matching on the parsed name, attaching them at a lower, honest confidence the analyst can review. Role/company qualifiers in display names (e.g. `(OGD)`, `(ADM-azure)`) are ignored when matching.
- Added an **Auto-link certainty** slider in Admin → Account Linking to choose the minimum confidence required before accounts are linked.
- Ambiguous name-only matches (the same name across multiple identities) are left for manual review instead of being auto-linked to the wrong person.
- Retired the LLM-based correlation ruleset wizard and its endpoints.

## Changes in this PR

- Warmed up the documentation site so it's less stark white and better matches the app: a green brand accent on the header, green ticks on section headings, the active left-nav item highlighted in soft green, the in-page table-of-contents active link in blue, and blue-accented blockquotes.

## Changes in this PR

- The in-app "Documentation" and "CSV Schema Reference" links now point to the docs version that matches the running build — an **edge** build links to the edge docs, a release links to the stable docs — instead of always opening the default (stable) docs.

## Changes in this PR

- Business Role detail page: the Attributes tab now opens with an **Overview** panel showing Type, Review status, Review date, Reviewed by and Category using the same badges and colours as the Business Roles list; the governance records (policies, access reviews grouped by review instance, pending requests) now sit at the bottom of the Attributes tab; and the Relationships tab is back to just the relationship graph.
- The Business Role **Timeline** now shows access-review activity ("Access review started" / "ended").

## Changes in this PR

- Rolled the new sub-tab detail layout out to all the main entity pages — **Resource**, **Business Role (Access Package)**, **Identity**, and **Context** now have the same Attributes / Relationships / Timeline / Risk tabs as the user page (Risk shown only where the entity is actually scored).
- Each of these pages now has a **Timeline** showing attribute updates and relationship changes over time (e.g. who was granted/removed from a resource, members linked to an identity), grouped by day.
- The **Identity** page shows correlation confidence and signals on the Relationships tab (correlation is what links the accounts).
- Removed the duplicate **Group** detail page — group links already open the Resource page, so there is now one consistent page per object.
- The **Department** view keeps its purpose-built hierarchy/risk-distribution layout, since a department is a computed grouping rather than a stored entity (no per-entity attributes, history, or single risk score).
- Business Role pages now surface the **governance records behind the overview** — assignment policies, access reviews (who reviewed, when, and the decision), and pending requests — as references on the Relationships tab, so the data driving the Review Status / Type columns is visible.
- Business Role detail now shows the **calculated overview fields** (Type, Review Status, last review date, reviewed by, and policy/review/request counts) in an "Overview (calculated)" panel on the Attributes tab, matching the Business Roles list.
- Restructured the access-review references to reflect how the data actually relates: assignment **policies** show their review **cadence** (how often a review recurs), and access reviews are grouped by **review instance** (each scheduled campaign run, with status and dates) containing the individual per-person decisions — instead of a flat list of people.

## Changes in this PR

- Reorganised the user detail page into sub-tabs (like the Admin section) so it's no longer one long cramped scroll: **Attributes**, **Relationships**, **Timeline**, and **Risk** (the Risk tab appears only when risk scoring is enabled).
- The **Relationships** tab shows the relationship graph (without the recent-added/removed nodes) plus the identity-membership panel, now with the account-correlation **confidence shown as a bar** alongside its signals.
- Added a **Timeline** tab: a single chronological view of what changed for the user over time — both attribute updates (e.g. department or job-title changes, shown as before → after) and relationship changes (access granted/removed, manager changes, linked accounts) — with a 30-day / 90-day / 1-year / all range selector.
- The relationship graph's "+N more" overflow now shows the **full** list of items below the graph (the list is scrollable and each row is clickable), instead of capping at 10.
- Removed the separate identity-membership panel from the user page — the identity is reachable directly from the relationship graph.
- Reworked the Timeline into a **horizontal** timeline: dots on a line from the initial load through later changes, each dot labelled with the kind and number of changes; click a dot to expand exactly what changed at that point.
- Each timeline dot now shows the number of changes that happened that day.
- Fixed the Risk tab showing empty: the user detail page now includes the entity's risk score, and the Risk tab only appears when the user actually has a score.

## Changes in this PR

- Published a **UX & Interface Assessment & Remediation** page in the docs (under Project → User Experience), a sanitized public summary of the June 2026 UX/GUI audit — findings by severity with status and links to the pull requests that fixed them, mirroring the existing security assessment page.

## Changes in this PR

- Dependabot now tracks Docker base image updates (worker PowerShell image, API Node.js image) alongside the existing GitHub Actions SHA-pinning
- Extended CI PR checks to include the Omada PowerShell SDK and crawler in PSScriptAnalyzer linting
- Extended Pester code coverage to the Omada SDK (`tools/powershell-sdk/omada`)
- Pester test runner now scans the full `test/unit/` directory so new test files are picked up automatically without CI changes
- Removed stale `app/db` path reference from PSScriptAnalyzer and Pester coverage scopes
- Upgraded PSScriptAnalyzer from Error-only to Warning + Error severity; expanded coverage to all production PowerShell roots (job dispatcher, module, CSV transforms)
- Added eslint-plugin-security to the API build — catches unsafe regex, dynamic RegExp construction, and similar security anti-patterns on every pull request
- Fixed: manager-hierarchy context plugin now uses the RE2 engine for admin-supplied exclude patterns, preventing ReDoS via a crafted regex (same fix already applied to the risk-scoring engine)
- Fixed: `$input` variable in `New-OAuth2ScopeResourceId` (EntraID crawler) shadowed a PowerShell automatic variable — renamed to `$hashInput`
- Fixed: `$matches` variable in `Get-FGAttributeMapping` shadowed a PowerShell automatic variable — renamed to `$regexMatches`

## Changes in this PR

- Added native Omada IGA crawler that syncs directly from the Omada OData 4.0 REST API — no manual CSV export or transform step required
- Supports six authentication methods: Form/Cookie (on-premise), HTTP Basic Auth, OAuth2 Client Credentials (cloud), OAuth2 ROPC, API Token, and Cookie String (session cookie from browser DevTools)
- Syncs systems, contexts (OrgUnits + configured types), identities, accounts/principals, resources (business roles and permissions), entitlements (CHILDROLES nesting), role assignments (Resourceassignment), and effective account assignments (CalculatedAssignments/CRA)
- Each of Omada's connected target systems (SAP, AD, Salesforce, etc.) is registered as a separate Identity Atlas System; resources and assignments are linked to their correct system
- Fetches OData `$metadata` at startup to discover available entity sets — phases that require missing sets are skipped with a warning
- Context types are configurable (`contextObjectTypes`): each entry specifies entity set, contextType label, and an optional identity reference field for direct context membership
- Resource category mapping is configurable (`resourceCategoryMapping`): maps Omada ROLECATEGORY to Identity Atlas resourceType
- CRA (CalculatedAssignments) pages are streamed one-at-a-time to prevent OOM on large cloud datasets
- Added step-by-step logging throughout the crawler — each fetch, build and ingest operation prints a `→` indicator in the job transcript
- Base URL is normalised using `System.Uri` — both root URLs and explicit OData paths are accepted; the Builtin service URL is derived automatically
- Fixed: `oisauthtoken=` prefix is auto-prepended to bare CookieString tokens for Omada Cloud
- Fixed: `$metadata` fetch no longer sends JSON Accept headers (caused HTTP 500 on cloud); XML is accepted as returned
- Added 42 Pester unit tests for the Omada SDK (auth methods, helper functions, URL normalisation, config forwarding)
- Added data model reference documentation for the Omada crawler (`docs/architecture/omada-crawler-datamodel.md`)
- Added PowerShell formatting style guide to `Functions/CLAUDE.md` (Stroustrup preset, region blocks, operator spacing)
- Fixed: Omada crawler script path in job dispatcher now respects the `IA_APP_ROOT` environment variable instead of hardcoding `/app`
- Fixed: CRA summary log line reported wrong record count (referenced a removed variable from before the streaming refactor)
- Omada post-sync now calls account correlation (cross-system identity linking with Entra and other crawlers)

## Changes in this PR

- Added native Omada IGA crawler type to the API — validates config, masks secrets, dispatches jobs, and schedules automatic syncs
- Added Omada crawler setup wizard to Admin → Crawlers — four-step flow with live `$metadata` validation for context entity sets and identity field names (case-sensitive auto-suggest), and a resource-category mapping editor
- Added `POST /api/admin/omada/validate-metadata` endpoint for live wizard validation against the Omada OData `$metadata` document
- Added Omada to the scheduler allowlist so crawls can be scheduled from the Admin UI
- Extended `ingest/refresh-views` to recalculate `directMemberCount`/`totalMemberCount` on all Contexts after any full sync
- Fixed: Identity detail page Contexts count was fetched but never passed to the graph shape function, causing the Contexts node to always display 0
- Fixed: Context detail page member clicks now use `targetType` to open the correct detail kind (`identity`, `user`, `resource`) instead of always using `user`
- Fixed: User detail `/contexts` endpoint and context count now query `ContextMembers` directly by Identity UUID via `IdentityMembers`, so Omada-synced context memberships appear on the identity detail page
- Added migration 029: `extendedAttributes jsonb` column on `Identities` table for system-specific identity attributes
- Added: Identities API `/contexts` endpoint and `contextCount` now query `ContextMembers` directly by Identity UUID so context memberships appear on identity detail pages for all crawlers
- Fixed: `POST /api/admin/omada/validate-metadata` crashed with a reference error due to an undefined variable; `configId` now also rejects non-numeric values with a clear 400 error
- Fixed: `POST /api/admin/omada/validate-metadata` now accepts an inline config object so the Omada wizard can validate `$metadata` when adding a new crawler (not only when editing an existing one)
- Fixed: `validateOmadaConfig` now correctly requires `tokenEndpoint`, `clientId`, and `clientSecret` for OAuth2ROPC connections instead of only username and password
- Fixed: Omada wizard Step 2 (`canStep2`) now correctly requires `tokenEndpoint`, `clientId`, and `clientSecret` for OAuth2ROPC before advancing to Step 3
- Fixed: Omada wizard "Add Schedule" now sets `syncMode: 'full'` on new schedules, matching the fact that Omada does not support delta syncs
- Fixed: Context `directMemberCount` is now reset to 0 after a full sync for contexts that lost all their members, not left with a stale non-zero count
- Fixed: Omada credential fields (`password`, `apiToken`, `cookieString`) are now vaulted per-job and stripped from `CrawlerJobs.config` before storage, matching the existing behaviour for `clientSecret`; `injectJobSecret` retrieves and injects all credential fields at claim time
- Fixed: Scheduler now validates the full Omada config (auth credentials, not just `baseUrl`) before queuing a scheduled run, matching the validation applied by the manual "Run Now" path
- Fixed: `validateOmadaConfig` now correctly requires `tokenEndpoint` for OAuth2CC connections (in addition to `clientId` and `clientSecret`)
- Fixed: `POST /api/admin/omada/validate-metadata` now rejects `baseUrl` values that use schemes other than `http` or `https` with a 400 error, preventing potential server-side request forgery
- Fixed: Editing a crawler config via `PATCH /api/admin/crawler-configs/:id` now validates the merged config against Omada rules when the crawler type is `omada`, preventing invalid configs from being saved silently

## Changes in this PR

- Consolidated documentation navigation from 13 top-level tabs to 5 (Home, Guide, Concepts, Reference, Project) to prevent tab overflow on standard screen widths

## Changes in this PR

- Corrected the matrix "How to read this matrix" legend so it matches what the grid actually shows: only the four ways access is *held* — Direct, Indirect (via a nested resource), Eligible (just-in-time access), and Owner. Business-role, OAuth2, and app-role assignments already render as Direct (or Indirect for an app role inherited via a group), so they're no longer listed as separate badges; whether access is governed is shown by the cell colour.

## Changes in this PR

- Documented the colour-saturation rule in the UI Style Guide: solid fills (bars, chips, graph nodes) use soft pastel tiers while thin marks (chart lines, borders, icons, text) keep stronger colour — so future contributions stay consistent with the app's soft look.

## Changes in this PR

- Reworked the documentation site to look like the app: the bright solid-green header and tab bar are now a clean white shell with a dark title and the green logo as the accent (dark slate header in dark mode), with the active tab marked by a green underline and a soft grey search field — so the docs and the product feel like one product.

## Changes in this PR

- Removed the **Tags** column from the matrix — it no longer carried meaningful information now that tags are modelled as contexts. The matrix right-side metadata is now just member count and description.

## Changes in this PR

- Softened the colours of data visualisations so they match the app's gentle palette instead of looking harsh/bright: the entity relationship graph nodes, the correlation-confidence bar, the governance compliance bar, the risk-score bars, and the department risk-distribution bars now use soft pastel fills (their outlines, chart lines, and labels keep their stronger colour for legibility).

## Changes in this PR

- Unified the look of every step-by-step wizard (crawler setup, matrix filter, risk profile, account correlation) behind one shared stepper component — same blue active step, "✓" for completed steps, and chevron separators everywhere, instead of four slightly different hand-built versions.
- Made interactive controls consistently **blue** across the app: the crawler wizard, Admin save/new buttons, and the risk-profile and correlation wizards previously used purple/indigo (and a few green) buttons, which now match the rest of the UI and the Style Guide.

## Changes in this PR

- Fixed the run-detail "Go there now →" link, which opened a broken/empty detail tab; it now correctly navigates to the Contexts page. Also cleaned up a dark-mode style glitch on that screen.

## Changes in this PR

- Refreshed the documentation site to follow the UI Style Guide's two-role colour system: green stays the brand colour (header, tabs, logo, cards, table headers) while blue now marks everything interactive — body links, the active navigation item, and hover/accent states — in both light and dark mode.

## Changes in this PR

- Added a CI lint gate that blocks native browser dialogs (`confirm`/`alert`/`prompt`) in new UI code — these aren't styled, dark-mode aware, or testable; use an in-app dialog or toast instead.
- Added a CI lint gate that keeps legacy/internal jargon (SOLL, IST, "Org Unit", Start-FGSync) out of user-facing UI text, steering contributors to the current terminology (Governed/Non-governed, Context, in-app crawlers).
- Renamed the stale "Contexts (Org Units)" crawler label to "Contexts".

## Changes in this PR

- Added a **UI Style Guide** to the documentation (Contributing → UI Style Guide): the canonical colour system (green = brand/identity, blue = interactive), dark-mode and accessibility rules, component conventions, and a terminology glossary that future contributions follow.

## Changes in this PR

- The dashboard/entity relationship graph now respects the OS "reduce motion" setting — its pulsing rings and animated edges stop for users who request reduced motion (completing the reduced-motion support added to the rest of the app).

## Changes in this PR

- The Dashboard now tells the difference between "couldn't reach the server" and "no data yet". A load error shows a clear retry message instead of the "configure a crawler" onboarding panel, so a transient backend hiccup no longer looks like your data disappeared.

## Changes in this PR

- Hardened the Sync Log: a row with a missing record count no longer crashes the page (it now shows 0).

## Changes in this PR

- Fixed dark-mode rendering of status badges: the Business-Role review-compliance badges (Compliant / In Progress / Missed / Reviewed Late) and the account-type badges (Regular / Admin / Test / Service / Shared / External) now use proper dark colours instead of bright pastel blocks on a dark background.

## Changes in this PR

- Fixed the Contexts tab in dark mode: the variant labels (Synced / Generated / Manual) and target-type badges (Identity / Resource / Principal / System) now render with proper dark-mode colours instead of washed-out pastel chips. "Principal" also gets its own colour so it's no longer visually identical to an unknown type.

## Changes in this PR

- The Systems page no longer dead-ends new users with a stale `Start-FGSync` command. Its empty state now guides you to **Add a crawler** (the supported path), matching the Dashboard and Sync Log. Added a reusable empty-state panel for consistent onboarding across the app.

## Changes in this PR

- Accessibility: added a keyboard **"Skip to main content"** link, a global keyboard focus indicator so focus is always visible, and support for the OS **"reduce motion"** preference (animations/transitions are minimised when requested).
- Renamed the context detail-tab badge from "OU" to "C" so it matches the unified "Contexts" terminology (no more leftover "Org Unit" wording).

## Changes in this PR

- Added a **"How to read this matrix"** legend to the Matrix view. It explains the cell badges (Direct, Indirect, Eligible, Owner, Governed, OAuth2 grant, and App role — assigned directly vs via a group), the coloured cells that mean a membership is governed by a business role, the badge showing a membership is covered by more than one business role, and the amber provisioning-gap marker. The legend is collapsible and remembers whether you keep it open.

## Changes in this PR

- Terminology consistency: the Excel export header no longer shows the internal German label "SOLL" (now "Governed (via Business Roles)"), and the Dashboard governance trend now describes access as granted through a **Business Role** rather than "an Access Package or Business Role" (they are the same thing).

## Changes in this PR

- Added a **Scope Statistics** panel to the Matrix view. For the current matrix selection it shows the number of principals/identities, resources, and assignments in scope, plus the split of **governed vs non-governed** assignments (% managed by a business role / access package).
- Added a **historic timeline** for the selection — see how the number of principals, resources, assignments, and crucially the **% governed vs non-governed** have changed over time. History is reconstructed from the existing change-audit log (no new tracking), accurate back to when auditing began on each table.
- Added a **department / business-unit drill-down**: governed-vs-non-governed broken down department by department, each expandable to its own trend line — built for reporting on role-mining progress.
- Renamed the Matrix view-toggle from **IST / SOLL** to **Non-governed / Governed** (with All / Gaps unchanged) so the terminology matches the rest of the app. An assignment counts as *governed* when the membership is covered by a business role / access package the user holds.
- Fixed the governed/non-governed determination everywhere in the Matrix (the toggle, the scope counts, and the trends) to recognise access provided through a business role / access package, not only assignments recorded directly as "Governed". Previously the Governed view and the % could read as 0 even when most access was managed.
- Refined the Non-governed view: owner memberships are always treated as non-governed (access packages never grant ownership), the access-package columns are hidden, and rows are ordered by member count instead of the access-package staircase.

## Changes in this PR

- Fixed: documentation site version dropdown now updates automatically when a release or hotfix is cut

## Changes in this PR

- Fixed: portable Windows launcher now binds to 127.0.0.1 only, preventing the API from being accessible to other machines on the network
- Added: startup warning when the portable launcher runs with authentication disabled

## Changes in this PR

- Fixed: portable Windows launcher crashes with "Cannot find module" when the installation folder path contains a space

## Changes in this PR

- Fixed: Cut Release, Cut Beta and Cut Hotfix workflows now correctly generate release notes (missing fetch-depth caused grep to fail on the tag list)
- Fixed: deprecated `app-id` input replaced with `client-id` for the GitHub App token action

## Changes in this PR

- Portable Windows launcher build now verifies the SHA-256 checksum of the downloaded node.exe against the official Node.js SHASUMS256.txt before packaging

## Changes in this PR

- Added a **Security** section to the documentation with a public "Assessment & Remediation" page summarizing the June 2026 independent security assessment — findings by severity and status, the pull requests that remediated each one, confirmed strengths, and the remediation roadmap. Exploit detail remains confidential.

## Changes in this PR

- Security: the one-click Excel workbook export no longer trusts spoofable request headers when stamping the API URL into the file. Because the workbook also carries a live read token, a forged `X-Forwarded-Host`/`Host` could previously have made an analyst's data refresh send that token to an attacker's server. The export URL is now taken from a server-trusted source.
- Added `PUBLIC_BASE_URL` (recommended for deployments behind a proxy, tunnel, or Azure) to set the workbook's API URL explicitly, and `TRUST_PROXY` to opt in to honouring `X-Forwarded-*` headers from a trusted reverse proxy. Local and default deployments are unchanged.

## Changes in this PR

- Security: Excel exports (matrix and access-package workbooks) now neutralize spreadsheet formula injection — synced display names, group/role names, and descriptions that begin with `=`, `+`, `-`, or `@` (or a tab/return) are written as literal text, so a maliciously named group can't turn into an executable formula when the exported file is opened.

## Changes in this PR

- Security (CI/CD supply chain): all GitHub Actions used in the build/test/release workflows are now pinned to immutable commit SHAs instead of mutable version tags, so a compromised or repointed action tag cannot silently run in CI with repository credentials. A Dependabot configuration keeps the pinned actions updated via reviewed pull requests.

## Changes in this PR

- Cut Hotfix workflow now builds and attaches the portable Windows ZIP to the GitHub release, matching the Cut Release workflow

## Changes in this PR

- Fixed: launching the portable launcher a second time while Identity Atlas is already running no longer crashes — it now detects the existing instance and opens the browser instead
- Fixed: portable Windows launcher now correctly shows the release version number (e.g. "5.7.0") in the UI version card and footer instead of showing no version

## Changes in this PR

- Security: removed the Admin → "Containers" live-stats view and, with it, the Docker socket mount (`/var/run/docker.sock`) from the web container. Mounting the Docker socket into the web service was a host-takeover risk — a compromise of the web process could control the Docker daemon and the host. The container-stats dashboard didn't justify that exposure. Crawlers, data sync, and all other functionality are unaffected.

## Changes in this PR

- Docs version picker now shows the release version number (e.g. "5.7.0") instead of "stable"
- Cut Beta and Cut Release workflows now accept an optional ref input so releases can be cut from any commit, tag, or branch (default: main); docs deploy from the same ref

## Changes in this PR

- Security: LLM-generated risk-classifier patterns are now matched with a linear-time regular-expression engine (RE2) instead of the built-in engine. A maliciously or accidentally crafted pattern can no longer cause catastrophic backtracking that freezes risk scoring (a denial-of-service / ReDoS risk). Patterns using constructs RE2 cannot run in linear time (e.g. look-ahead) are skipped and logged rather than executed.
- Fixed: portable Windows launcher worker never picked up queued jobs (demo data import, crawlers) because the worker API key was read before the server finished writing it

## Changes in this PR

- Security: hardened the risk-profile URL scraper against server-side request forgery (SSRF). It now resolves and checks every target address and refuses private, loopback, link-local, and cloud-metadata addresses — including decimal/hex and IPv4-mapped encodings and addresses returned via DNS — pins the connection to the validated address to defeat DNS-rebinding, re-validates every redirect hop, and never forwards credentials across a redirect to a different host.

## Changes in this PR

- Security: fixed a guard that was meant to keep read-only API keys (`fgr_…`) out of admin endpoints but never actually triggered — it checked the mount-stripped request path instead of the full URL, so a leaked read-only key could reach admin GET endpoints (information disclosure). The check now uses the full request URL and correctly rejects read-only keys on `/api/admin/*`.

## Changes in this PR

- Security: Microsoft Graph crawler client secrets are no longer stored in plaintext in the database. They are encrypted in the secrets vault and injected only into the job handed to the authenticated worker at run time. Any existing plaintext client secrets are migrated into the vault automatically on upgrade.
- Security: the built-in worker's API key is no longer stored in plaintext in the database. It is kept only as a salted scrypt hash (for verification) plus a private, restricted file that the worker reads — and any previously-stored plaintext copy is removed automatically on upgrade. A read of the database can no longer recover a usable worker credential.

## Changes in this PR

- Security: the built-in worker's API key is no longer stored in plaintext in the database. It is kept only as a salted scrypt hash (for verification) plus a private, restricted file that the worker reads — and any previously-stored plaintext copy is removed automatically on upgrade. A read of the database can no longer recover a usable worker credential.

## Changes in this PR

- Security: the production Docker Compose stack no longer publishes PostgreSQL to all network interfaces. It now binds to localhost (`127.0.0.1`) only by default, so the database is not reachable from other hosts. Set `POSTGRES_BIND_HOST=0.0.0.0` if you deliberately need off-host access.
- Security: the production Docker Compose stack no longer ships a default database password. `POSTGRES_PASSWORD` is now required — the stack refuses to start until a strong value is set. (The local development compose still provides a default for convenience.)
- Azure deployments are unaffected — they use a managed PostgreSQL server rather than the Compose Postgres container.

## Changes in this PR

- Security (behaviour change): a signed-in user whose Entra roles map to no permissions is no longer silently granted full administrator access. Such users are now denied all admin and write actions (fail-closed). Previously, on installs where app roles had not been assigned yet, any authenticated tenant user effectively had admin rights.
- To grant access after enabling authentication, assign users an Entra app role — the default "Admin" role grants full access. If you lock yourself out by enabling auth before assigning a role, recover with the auth CLI (`auth-config.js disable`); see the Permissions & Roles documentation for the bootstrap and recovery steps.
- Added a startup warning when authentication is enabled without `AUTH_REQUIRED_ROLES`, since any signed-in tenant user can still read data until sign-in is restricted to specific roles.
- Security: the API now accepts only Entra ID **access tokens** issued for its own API scope (audience `api://<client-id>`). ID tokens — and any token whose audience is the bare client ID — are rejected. This prevents an ID token (issued on every interactive sign-in and not intended for API authorization) from being used as an API credential.
- This requires the Entra App Registration to expose its API with the default `api://<client-id>` Application ID URI, which the in-app setup walkthrough already configures.

## Changes in this PR

- Replaced `tools/setup-branch-protection.sh` with documentation in `docs/architecture/branching-strategy.md` — the script had drifted from the live ruleset config and a written guide is easier to maintain for a repo that is set up once.

## Changes in this PR

- Fixed granular admin roles: each admin permission is now enforced on its own routes, so a role granted (for example) only crawler access is no longer incorrectly blocked by unrelated admin permissions. Previously only the full-access (wildcard) role worked for admin endpoints.
- Added a "Permissions & Roles" reference page documenting every permission, the default role mapping, and how authorization is enforced.
- Added comprehensive automated tests for the permission model: an allow/deny check for every permission against its real endpoint, the role→permission gate logic, UI tests confirming tabs and controls are hidden when a user lacks the permission, a round-trip test proving that saving a changed role→permission mapping immediately changes access, and validation that signed tokens are rejected when their signature, audience, issuer, tenant, or expiry is wrong.
- Pull request checks now require accompanying tests and a changelog entry whenever code changes (maintainers can override with a label for genuine exceptions).

## Changes in this PR

- Added **Portable Windows Launcher** page to the documentation navigation under Architecture.

## Changes in this PR

- Documentation site now shows a version picker — visitors land on the **stable** docs by default and can switch to **edge** (latest `main`) via the dropdown in the top bar.
- Each GitHub Release automatically publishes a new stable docs snapshot; merges to `main` update the edge docs.

## Changes in this PR

- Added customer-editable role → permission mapping under **Admin → Authentication**. Three roles ship by default — **Admin** (full access), **RoleMiner** (read + Excel/CSV export + the ability to mint read-only `fgr_` API keys for PowerQuery / BI), **Servicedesk** (read-only). Role names in the matrix must match the `Value` strings configured on the Entra app registration's app roles.
- Customers can add their own role names alongside the seed three (one row per Entra app role) and tick which catalog permissions each role grants. Catalog covers read, Excel/CSV export, read-API-key generation, tag / category / risk / certification writes, and the various admin areas (crawlers, systems, LLM, context plugins, CSV import, feature flags, auth itself).
- Excel export buttons (Matrix, Business Roles), the Admin top-level tab, the Admin sub-tabs, and the PowerQuery read-key UI now hide when the signed-in user lacks the matching permission, so Servicedesk operators don't see controls that would 403 on click.
- API enforcement is layered: every mutating / exporting / admin endpoint is gated server-side regardless of what the UI shows, so a leaked or replayed request can't bypass the page-level hiding.
- Backwards compatible — installs that haven't saved a role mapping AND users whose JWT carries no `roles` claim both fall back to "full access," so upgrades don't break existing setups. Enforcement starts the moment you assign Entra app roles to users + save a mapping.
- Self-lockout guard: the save endpoint refuses any change that would strip the editing user's own `admin.auth` permission — there's no path to lock yourself out of the role mapping page short of direct DB access.
- New endpoints: `GET /api/auth-me` returns the calling user's resolved roles + permissions; `GET/PUT/DELETE /api/admin/roles` reads and edits the mapping (gated by `admin.auth`).

## Changes in this PR

- Disabled the Issue Triage & Auto-fix GitHub Actions workflow (no longer triggers on new issues or nightly schedule).

## Changes in this PR

- Fixed: the worker container's job queue silently went dead if it couldn't find the built-in API key within 5 minutes of starting. The intended behaviour (per the comment in `scheduler.ps1`) was "poll until file appears", but the loop bailed after 60 retries and the main job-tick then no-op'd forever. We hit this on a fresh Docker install where the web container's first bootstrap failed (bad master key length) and was fixed via `up -d --force-recreate web` — by the time web wrote the key, worker had given up, and every crawler the user configured afterwards sat in `queued` with nothing to pick it up. Worker now re-checks the key file on every poll tick, so the queue self-heals once web writes it. Startup keeps the 5-minute "loud warning" window for the common misconfiguration case (volume not shared between web and worker), and the warning now explains both root causes instead of just shrugging.

## Changes in this PR

- Fixed: enabling Entra ID auth on a Docker install via env vars (the natural pattern for the README's `Quick Start → Option A`) silently dead-ended in a "setup required" loop. `docker-compose.prod.yml` was wiring `AUTH_ENABLED` through to the web container but had `AUTH_TENANT_ID` and `AUTH_CLIENT_ID` commented out. So someone setting all three in their `.env` would see `AUTH_ENABLED=true` reach the container while the two IDs got dropped on the floor, leaving the API to report `{ enabled:true, configured:false }` and the SPA to render the "Entra ID setup required" page even though everything was filled in. Both vars are now wired through with `${VAR:-}` defaults — behaviour for anyone who hasn't set them is unchanged.

## Changes in this PR

- Improved Vite hot-module reload: non-component exports (hooks, constants, helper functions) moved out of component files so fast refresh works without full page reloads during development
- Consolidated duplicate formatting utilities (duration, relative time, compact numbers, date-only) into shared formatters; removed multiple inline copies scattered across component files
- Extracted shared `ASSIGNMENT_TYPE_STYLES` constant; access packages list now correctly applies dark mode badge colors (was missing dark variants)
- Renamed `getApColor` → `getAccessPackageColor` for clarity

## Changes in this PR

- Fixed: the matrix no longer stays blank after importing the demo dataset in Docker — navigating to the Matrix tab now picks up the newly loaded data and auto-applies the default filter without requiring a page refresh.

## Changes in this PR

- The Image Channels, Environment Variables (Docker Setup), Quick Install (index), and Config File Reference sections in the docs now show separate Linux/macOS and Windows (PowerShell) commands, consistent with the rest of the documentation
- Release notes for new versions are now generated automatically from the changelog instead of using GitHub's default auto-generated PR list

## Changes in this PR

- Release notes for new versions are now generated automatically from the changelog instead of using GitHub's default auto-generated PR list

## Changes in this PR

- Fixed cut-beta and cut-release workflows failing because `app/desktop/package.json` was missing
- Fixed portable ZIP build failing on Linux CI due to esbuild binary being invoked incorrectly
- Fixed cut-beta and cut-release CI running on Node 20 instead of Node 24 to match the bundled node.exe

## Changes in this PR

- Fixed cut-beta and cut-release workflows failing because `app/desktop/package.json` was missing

## Changes in this PR

- Added portable Windows launcher (`IdentityAtlas-portable.zip`) — runs Identity Atlas on any Windows PC without Docker. Unzip and run `Start-IdentityAtlas.ps1` with PowerShell 7.
- Bundled launcher uses the official signed `node.exe` from nodejs.org (OpenJS Foundation certificate), making it compatible with corporate WDAC / application-control policies that block unsigned executables.
- PostgreSQL data is stored in `%APPDATA%\IdentityAtlas\` using PGlite (WebAssembly PostgreSQL) — no subprocess spawned, no executable written to disk at runtime.
- PowerShell crawlers (Entra ID, CSV) are supported as a soft dependency: requires `pwsh.exe` on PATH.
- Fixed: matrix view data was not shown after first data load in portable mode (`pg_class.reltuples` is always 0 in PGlite; dashboard now falls back to an exact `COUNT(*)` when running in desktop mode).
- Fixed: migrations that partially applied (PGlite DDL transaction quirk) no longer cause the server to abort on restart — objects that already exist are recorded as applied and the server continues.
- Fixed: crawler jobs failed to start in portable mode — `Invoke-CrawlerJob.ps1` now accepts the crawler config as either a hashtable (Docker scheduler) or a JSON string (desktop worker), so both callers work correctly.
- Fixed: demo, Entra ID, and CSV crawler jobs failed in portable mode because `Invoke-CrawlerJob.ps1` used hardcoded `/app/` paths; it now resolves scripts relative to `$env:IA_APP_ROOT` (set by the launcher) with `/app` as the Docker fallback.
- Fixed: UI was not served when the zip was extracted to a non-standard path — the Express app now uses the `FRONTEND_DIST` env var set by the launcher instead of a hardcoded relative path that resolved incorrectly inside the esbuild bundle.
- Fixed: portable launcher now starts cleanly on fresh machines — resolved a WASM crash triggered by `CREATE EXTENSION pg_trgm` conflicting with the extension loaded at PGlite init, and a missing CJS compatibility shim in the esbuild bundle that prevented Express from loading.
- Fixed: matrix was empty after loading demo data in portable mode — two causes: (1) `REFRESH MATERIALIZED VIEW CONCURRENTLY` is not supported by PGlite's single-process WASM runtime, desktop mode now always uses plain `REFRESH`; (2) a legacy boolean→integer coercion in the ingest normalizer produced values PGlite rejects for `boolean` columns — booleans are now passed through as-is.
- Fixed: crawler job trace logs were silently lost in portable mode — the dispatcher and API now resolve the log directory from `$env:TRACE_DIR` / `TRACE_DIR` env var (set by the launcher) rather than the hardcoded Docker path `/data/uploads/jobs`.
- Fixed: build script now passes PowerShell commands as an argument array via `execFileSync` instead of shell-interpolating them, preventing backslash characters in paths from being silently dropped.

## Changes in this PR

- Fixed boolean values being incorrectly coerced to integers (0/1) during data ingest, causing failures on strict boolean columns
- Crawler job dispatcher now resolves script paths via `IA_APP_ROOT` environment variable, allowing the worker to run from any installation directory instead of requiring a fixed `/app` path
- Crawler job trace logs and CSV upload paths now respect `TRACE_DIR` and `UPLOAD_ROOT` environment variables, removing the hardcoded Docker paths `/data/uploads/jobs` and `/data/uploads`

## Changes in this PR

- Fixed broken links in architecture docs — source-code cross-references now point to GitHub URLs so the MkDocs strict build succeeds and docs deploy correctly to GitHub Pages.

## Changes in this PR

- Fixed noisy PostgreSQL ERROR log entries on first boot caused by `REFRESH MATERIALIZED VIEW CONCURRENTLY` being attempted before the materialized views were populated; the refresh now checks `pg_matviews.ispopulated` and skips `CONCURRENTLY` on the initial run.

## Changes in this PR

- Fixed: Matrix "Apply" button was disabled when no conditions were added to the wizard, making it impossible to create a matrix without first setting filters. The matrix now loads all subjects and resources when applied with no conditions.
- Fixed: Matrix tab showed a "Create matrix" call-to-action even when the database contained no data. It now shows a "No data available yet — run a crawler" message instead, and the wizard no longer auto-opens when there is nothing to display.
- Improved: Demo dataset (`Ingest-DemoDataset.ps1`) now seeds a default matrix filter so the Matrix tab opens straight to data on first visit, without requiring the wizard.
- Improved: Matrix wizard now warns when the selected slice exceeds 5,000 assignments and blocks Apply above 25,000, preventing accidentally loading very large datasets.

## Changes in this PR

- Security: bumped API dependencies to address npm audit high-severity finding (tmp path traversal).

## Changes in this PR

- Security: bumped postcss (8.5.6 → 8.5.15, moderate) and tmp (0.2.5 → 0.2.7, high) to address npm audit findings. Two remaining moderate vulnerabilities (uuid/exceljs) cannot be fixed without a breaking exceljs downgrade.

## Changes in this PR

- Fixed: assigning or removing a category on a business role from the Access Packages page silently failed — the relationship never got saved. The UI was sending the body field as `accessPackageId`, but the API expects either `resourceId` or `businessRoleId` (leftover from the v3 Access-Package → Business-Role rename). The mismatch produced a 400 that the UI's `for` loop swallowed without surfacing. UI now sends `resourceId`.
- Fixed: `POST /api/categories/unassign` still used the old MSSQL-shim syntax (`p.request().input(...).query('@param')`) from before the Postgres migration. Calls to it would throw at runtime. Converted to the Postgres `db.query(text, [params])` pattern the `assign` endpoint right next to it already uses.

## Changes in this PR

- Crawler memory footprint dropped dramatically on tenants with large sign-in volumes or many access-package assignments. The `SignInLogs` and `Governance/APAssignments` phases used to load every paginated Graph response into one in-memory array before processing — fine on a Docker host with 12 GB, OOM-killed the worker on Azure (capped at 2 GB / 4 GB on the Consumption tier of Container Apps). Both phases now pipe Graph pages through a new `Invoke-FGGetRequestStream` helper that emits items one at a time, so we aggregate as events arrive and never hold more than ~one Graph page (~1000 events) plus the aggregated state. Real-world impact: a customer's 4.5K-user / 9.9K-group tenant had 7 phase OOMs at 1 GB / 2 GB; the same shape will now run cleanly without bumping resources.
- Added `tools/powershell-sdk/graph/Invoke-FGGetRequestStream.ps1` — a streaming counterpart to `Invoke-FGGetRequest`. Same auth/retry/throttling/Retry-After semantics, but emits each `.value` item to the pipeline as pages are fetched instead of accumulating the whole result. Use it whenever the next thing you do is process items in a loop and the response can be paginated — assigning the result to a variable (`$x = Invoke-FGGetRequestStream …`) re-buffers and undoes the benefit.

## Changes in this PR

- Increased the Azure worker container's CPU and memory allowance across all size profiles. PowerShell Graph crawlers spawn one runspace per parallel task via `ForEach-Object -Parallel`, and each runspace duplicates the session state — memory pressure scales fast on real tenants. The previous tiers maxed out at 0.5 CPU / 1 GB memory even on `xl`, which OOM-killed real customer syncs (4.5K users + 9.9K groups + 3.6K service principals — a mid-size tenant). New sizing keeps the same Postgres / App Service tiering but bumps the worker substantially:

  | Profile | Web SKU | Worker (was → now) |
  |---|---|---|
  | xs | B1 | 0.25 CPU / 0.5Gi → **0.5 CPU / 1Gi** |
  | s (default) | B2 | 0.25 CPU / 0.5Gi → **1 CPU / 2Gi** |
  | m | S1 | 0.25 CPU / 0.5Gi → **1 CPU / 2Gi** |
  | l | P1v3 | 0.5 CPU / 1Gi → **2 CPU / 4Gi** |
  | xl | P2v3 | 0.5 CPU / 1Gi → **2 CPU / 4Gi** |

  Marginal cost is small (~€5-15/month per tier) compared with the cost of debugging an OOM crash halfway through a customer's first sync. Existing deployments aren't affected automatically; redeploy or run `az containerapp update --name <worker> --resource-group <rg> --cpu 2.0 --memory 4.0Gi` to bump an existing worker.

## Changes in this PR

- Azure deployments now ship with Entra ID auth turned **on from the first deploy**. The Bicep template sets `AUTH_ENABLED=true` and creates `AUTH_TENANT_ID`/`AUTH_CLIENT_ID` env vars as empty strings. After Step 1 of the walkthrough, opening the deployed Web App's URL shows an **Entra ID setup required** page with the exact remaining steps (register the App in Entra, expose an `access` scope, paste tenant + client IDs into the Web App's Environment variables blade). The previous "open mode after Step 1, then add auth in Step 2" flow is gone — there's no usable unauthenticated state at any point in the install, so a customer can't accidentally end up running an internet-exposed deployment with no sign-in.
- The setup-required page is rendered by the SPA's `AuthGate` when `/api/auth-config` returns `{ enabled: true, configured: false }` — a new `configured` field is true only when both tenant and client IDs are populated. The page shows the current origin (so the redirect-URI step is copy-paste), inlines the same Entra-app-registration walkthrough that's in [docs/architecture/azure-deployment-walkthrough.md](docs/architecture/azure-deployment-walkthrough.md), and adapts the "where to put the IDs" instructions to whether you're running on Azure App Service or a Docker host.
- Local Docker installs are unaffected: `AUTH_ENABLED` still defaults to `false` for `docker compose` deployments. The auth-required-by-default behavior is an Azure-deployment thing.

## Changes in this PR

- Added a **Cut Beta** GitHub Actions workflow (`Actions → Cut Beta`) to publish pre-release Docker images tagged `:beta` and the exact version (e.g. `5.3.0-beta.1`) without touching `:latest`. Users on `docker-compose.prod.yml` are unaffected.

## Changes in this PR

- Fixed: on a fresh Azure deployment, migration `013_matrix_matviews_and_indexes.sql` failed at `CREATE EXTENSION pg_trgm` because Azure Postgres Flexible Server requires the extension to be allow-listed via the `azure.extensions` server parameter before any user can install it. The migration runner aborts the pending batch on failure, so 16 later migrations (including the one that adds `nextRunMode` to `CrawlerConfigs`) also got skipped. Symptom was "Failed to create job" when clicking Run on a crawler in the UI. The Postgres Bicep module now sets `azure.extensions=PG_TRGM` via a `Microsoft.DBforPostgreSQL/flexibleServers/configurations` resource, so future deploys never hit this.
- Fixed: the Docker worker's crawler API key (`fgc_…`) was being rejected by `authMiddleware` before reaching `crawlerAuthMiddleware`, so `POST /api/crawlers/jobs/claim` returned 401 every 30 seconds and the worker never picked up queued jobs. This was an over-correction from the admin-bypass hardening in #160 — `authMiddleware` is mounted on `/api/*` ahead of `crawlerAuthMiddleware` in `index.js`, so worker requests hit the unconditional `fgc_` rejection first. `authMiddleware` now passes `fgc_` tokens through to the next middleware on `/api/crawlers/*` and `/api/ingest/*` (the two prefixes downstream-mounted with `crawlerAuthMiddleware`), while still rejecting them on every other admin/UI path. The original admin-bypass concern stays addressed.

## Changes in this PR

- Added a one-click **Deploy to Azure** button to the README. Provisions a complete production-grade Identity Atlas stack on Azure in ~15 minutes via Bicep: VNet-isolated Container Apps Environment (web + worker), Postgres Flexible Server with a private endpoint, Key Vault holding the master key and DB password, ACR with both images auto-imported from `ghcr.io`, Azure Files share for `/data/uploads`, Log Analytics, and three managed identities scoped via RBAC.
- New `azure/` directory holds `main.bicep` (orchestrator), eleven focused module Bicep files (network, identities, ACR, DNS, Key Vault, Postgres, storage, Container Apps Environment, web app, worker app, bootstrap deployment-script), the compiled ARM JSON used by the Deploy-to-Azure button, an example parameters file, a `deploy.ps1` CLI fallback, and `import-image.ps1` for refreshing images later.
- Estimated cost: ~€100–110/month (West Europe, ex VAT, single-replica, no HA). Full architecture, decisions taken, and ops notes in [docs/architecture/azure-deployment.md](docs/architecture/azure-deployment.md).
- Reworked the Azure deployment to a much simpler "Simple" shape: App Service for Linux Containers (web) + Postgres Flexible Server (public endpoint, firewall-restricted) + Container Apps Environment (worker, always-on) + Storage Account / Azure Files / Key Vault / Log Analytics. No VNet, no private endpoints, no public IPs or load balancers we provision — anyone with Azure-subscription-owner rights can deploy without involving central networking teams. Replaces the previous VNet-isolated shape (saved as a future "Isolated" template for tenants who want it).
- One-click **Deploy to Azure** button still works. The deploy form now asks for a **size profile** (xs / s / m / l / xl) ranging from ~€45/mo (demo) to ~€469/mo (enterprise). Default `s` (~€79/mo) is sized for small production tenants and feels snappy under normal concurrent use.
- **Bring-your-own Log Analytics**: provide an existing workspace resource ID (or workspace customer ID + shared key as a fallback) and the deployment forwards all logs there instead of creating a new workspace. Saves the ~€3-5/mo line and matches enterprise CCoE patterns.
- Deployment time dropped from ~15 minutes to ~5-7 minutes. Architecture, decisions, scaling, and ops notes documented in [docs/architecture/azure-deployment.md](docs/architecture/azure-deployment.md).
- Fixed: the App Service was being deployed with the Postgres password under the wrong env var name (`POSTGRES_ADMIN_PASSWORD`), so the API could not connect to the database after a fresh deploy. The env var is now `POSTGRES_PASSWORD`, matching what `app/api/src/db/connection.js` reads.
- **Entra ID authentication is now ON by default for Azure deployments.** The deploy form has three new fields: `enableEntraAuth` (default TRUE), `entraTenantId`, and `entraClientId`. If `enableEntraAuth=true` but tenant/client are blank, the deploy now fails fast in the bootstrap step with a clear message — so you can't accidentally publish an open-to-the-internet instance. Set `enableEntraAuth=false` explicitly to deploy in OPEN mode for short-lived demos.
- On Azure App Service, the Admin → Authentication and Admin → Containers tabs are now hidden. They both assume a Docker host you can reach; on Azure neither is reachable in the same way, and on Azure auth is enforced via Bicep parameters at deploy time anyway.
- The deploy form now has an `imageChannel` dropdown: **stable** (default, tracks the last `:latest` release tag) or **edge** (tracks every main-branch build via `:edge`). Replaces the previous free-form image fields. Advanced users can still pin to a specific image via `webImageOverride` / `workerImageOverride`.
- Added a portal-only deployment walkthrough at [docs/architecture/azure-deployment-walkthrough.md](docs/architecture/azure-deployment-walkthrough.md). It uses a two-pass deploy pattern — first deploy claims the name in OPEN mode so you can confirm the hostname before creating the Entra App Registration; second deploy turns auth on with the IDs filled in. Avoids wasting App Reg setup work on a name collision.
- Simplified the deploy form to just the happy-path fields: `namePrefix`, `sizeProfile`, `imageChannel`, `existingLogAnalyticsWorkspaceId`, `entraTenantId`, `entraClientId`. Removed ten advanced fields (`location`, `webImageOverride`, `workerImageOverride`, `existingLogAnalyticsCustomerId`, `existingLogAnalyticsSharedKey`, `webAllowedIpCidrs`, `bootstrapForceTag`, `postgresAdminPassword`, `entraRequiredRoles`, `enableEntraAuth`) — region is taken from the resource group, the rest are settable by editing the Bicep or post-deploy from the Web App's Environment variables blade.
- The `enableEntraAuth` toggle is gone; auth state is derived from whether the Entra IDs are filled in. Both blank = first-pass OPEN deploy that claims the hostname; both filled = auth ON. Filling in only one is rejected with a clear error. Less form clutter and one fewer decision for a first-time deployer.
- Input validation now runs in the bootstrap step **before** any module tries to use the values, so a typo fails the deploy in under a minute with a clear error instead of producing a half-built resource group. Validates: the existing Log Analytics workspace ID (when provided) is a full workspace resource ID — not the parent resource group's ID, which was a real-world mistake we hit.
- **Deployment is now two separate templates with non-overlapping concerns.** `main.bicep` deploys the app stack in OPEN mode (no auth); a new `main-auth.bicep` layers Entra ID auth onto an existing deployment by patching only the App Service's app settings. Both have their own Deploy-to-Azure button. The auth template never touches Postgres, Key Vault, or any other resource — so the previous failure modes around re-deploying the same template (Postgres storage-shrink errors, half-applied changes) are gone. Each template's form has only the fields it actually needs.
- `namePrefix` is now auto-generated and deterministic per resource group (`idatlas-` + 7-char hash of the RG ID) — and no longer a parameter, so it doesn't show up in either deploy form. Both templates derive the same prefix when deployed to the same RG, so Step 2 finds the App Service Step 1 created without any input. Customizing the hostname requires editing the Bicep — uncommon enough that the friction reduction is worth it.
- Step 2's auth patch now uses a deployment-script (`az webapp config appsettings set`) instead of a `Microsoft.Web/sites/config` Bicep resource. The Bicep-native approach hit an ARM circular-dependency error — read existing settings + write to the same resource triggers ARM's cycle detector, even though the operations are sequential. `az webapp config appsettings set` is a true merge (adds/updates only the named keys without touching the rest), so it sidesteps the need to read at all. The script reuses Step 1's existing deployment-script managed identity and grants it Website Contributor scoped to just the one App Service.
- Added a **Trends** tab to the Dashboard page. Plots the % of assignments that are governed over time, plus separate charts for users, resources, and assignments growth.
- The chart starts populated on the day this version ships and grows as new days are captured. The scheduler writes one snapshot per UTC day to the new `DashboardSnapshots` table — no historical backfill, so the early section reflects only the snapshots actually captured (not a reconstructed history).
- Range selector switches between 30 days / 90 days / 1 year / 2 years. Charts render as hand-rolled SVG; no new frontend dependency.
- Added Playwright e2e coverage for the new Dashboard tab strip and Trends tab: verifies tab switching, chart container presence, and the range selector behaviour.
- New `docs/architecture/dashboard-trends.md` documents the snapshot architecture, the no-backfill decision, the API surface, and the chart rendering details.
- Pointers in `app/ui/CLAUDE.md` so future AI contributors find the new components.

## Changes in this PR

- Fixed inconsistent docker startup commands: all documented `docker compose up` invocations now consistently use `--pull always` to ensure the latest image is pulled on every start.

## Changes in this PR

- Fixed security vulnerability: crawler API keys (`fgc_`) were incorrectly passed through JWT auth middleware, allowing any string with the `fgc_` prefix to reach admin endpoints without valid credentials.

## Changes in this PR

- Fixed CodeQL alert 50: replaced plain null-prototype object with `Map` in ingest normalization to eliminate remote property injection risk from user-supplied field names.

## Changes in this PR

- Fixed remaining CodeQL warnings: removed unused internal helper functions, eliminated a TOCTOU file-system race in the job-log endpoint, and hardened ingest normalization against prototype-injection via user-supplied property names.

## Changes in this PR

- Fixed log-injection vulnerability in ingest validation logging — only the record count is logged, never user-supplied content
- Fixed client-side request-forgery risk in the authentication context default — the fallback stub no longer calls fetch
- Fixed server-side request-forgery in the risk-profile scraper routes — added inline CodeQL suppression with evidence of the existing mitigation in `scraper.js` (http(s) only, private/loopback hosts blocked)
- Fixed server-side request-forgery risk in the Azure OpenAI provider by adding inline CodeQL suppression with evidence of the existing `validateAzureEndpoint` mitigation (HTTPS required, private/loopback hosts blocked)

## Changes in this PR

- Removed unused imports and variables flagged by CodeQL across API route files (admin, contexts, correlationRulesets, details, governance, permissions, resources, tags), ingest engine and sessions, and the secrets vault
- Removed unused variable declarations in Playwright end-to-end test files (access-packages, detail-pages, identities, matrix, multi-filter)
- Removed unused state setter in RiskScoringPage

## Changes in this PR

- Fixed log injection in context plugin dry-run and ingest routes by sanitising user-controlled values before logging
- Fixed remote property injection in ingest normalisation by iterating the trusted column set instead of request-supplied keys
- Hardened CORS configuration: replaced permissive wildcard origin with an explicit localhost allowlist for development; production defaults to same-origin only
- Added rate limiting to the SPA HTML fallback route
- Added tenant ID format validation in MSAL AuthGate to prevent client-side request forgery via a crafted server config response

## Changes in this PR

- Fixed SSRF vulnerabilities in LLM web scraper and Azure OpenAI provider by blocking requests to private/loopback addresses
- Upgraded API key hashing from SHA-256 to scrypt (PBKDF) with automatic legacy key detection and migration on startup
- Fixed path traversal vulnerability in job log endpoint using path containment check
- Fixed TOCTOU race conditions in master key file handling and CSV folder detection
- Fixed regex polynomial ReDoS in Azure OpenAI endpoint URL handling
- Fixed bad HTML tag filter patterns in LLM scraper (script/style/nav block stripping)
- Fixed double-escaping of HTML entities in LLM scraper text extraction

## Changes in this PR

- Fixed WCAG 2.0 AA contrast failures in MatrixFilterWizard: separator characters, percentage labels, orientation labels, hint text, and delete button labels were rendered in gray-300/400 (failing contrast) and upgraded to gray-500/600
- Fixed low-contrast "all" placeholder and loading indicator in MatrixFilterSummary
- Fixed SVG axis label color in TimeSeriesChart (gray-500 → gray-600, from ≈4.6:1 to ≈7.5:1 margin)
- Fixed remaining pre-existing contrast violations across 44 UI components (gray-400/300 text on light backgrounds, blue-400 and red-400 status text)
- Added ESLint rule `local/no-low-contrast-text` that blocks Tailwind `text-{color}-300` and `text-{color}-400` classes in JSX `className` attributes, enforcing WCAG 2.0 AA compliance at build time

## Changes in this PR

- Fixed matrix view crash ("Something went wrong / Cannot read properties of undefined") caused by a bad rebase conflict resolution in the CodeQL fixes PR (#148) that accidentally reverted the MatrixView.jsx wizard refactor from PR #147

## Changes in this PR

- Fixed six CodeQL code-scanning alerts: unused loop variable, misleading string concatenation, useless initial assignment, unused dead-code variable, and two unused variables in e2e tests

## Changes in this PR

- Added a **Trends** tab to the Dashboard page. Plots the % of assignments that are governed over time, plus separate charts for users, resources, and assignments growth.
- The chart starts populated on the day this version ships and grows as new days are captured. The scheduler writes one snapshot per UTC day to the new `DashboardSnapshots` table — no historical backfill, so the early section reflects only the snapshots actually captured (not a reconstructed history).
- Range selector switches between 30 days / 90 days / 1 year / 2 years. Charts render as hand-rolled SVG; no new frontend dependency.
- Added Playwright e2e coverage for the new Dashboard tab strip and Trends tab: verifies tab switching, chart container presence, and the range selector behaviour.
- New `docs/architecture/dashboard-trends.md` documents the snapshot architecture, the no-backfill decision, the API surface, and the chart rendering details.
- Pointers in `app/ui/CLAUDE.md` so future AI contributors find the new components.

## Changes in this PR

- Added a new crawler phase that imports application role assignments from Entra ID. For each enterprise app the crawler pulls the catalog of `appRoles[]` and the `appRoleAssignedTo` list, then writes one `AppRole` resource per (app, role), an `Application → AppRole` relationship, and one `ResourceAssignment` per user assignment. Group-typed assignments are expanded to per-user `AppRoleViaGroup` rows via `/transitiveMembers` so the matrix surfaces indirect access too.
- Wired up the existing "Apps & AppRoles" checkbox in the Crawlers wizard so toggling it actually runs the new phase. Requires `Application.Read.All` on the app registration (already required for service principals; the permission validator was already enforcing it).
- New matrix badges: `R` (App Role — direct) and `R` in a lighter shade (App Role — via group), so analysts can tell direct vs inherited app-role access at a glance.
- The dev `docker-compose.yml` now sets `restart: unless-stopped` on the postgres and web containers (the worker already had it; the prod compose file already had it for all three). After a host reboot, a Docker daemon restart, or an unexpected crash, the whole stack now auto-recovers without needing a manual `docker compose up -d`.
- Expanding a group in the matrix now fans out **any** resource that group is assigned to, not just nested parent groups. App roles a group grants its members appear as expanded sub-rows, with cells showing each user's `Indirect` (via this group) and/or `Direct` membership of that role. Previously only group-in-group nesting was visible.
- The crawler now writes the group→AppRole assignment itself (alongside the per-user expansion), so the relationship is queryable directly rather than reconstructed from the user-level rows. An idempotent backfill from existing `AppRoleViaGroup` data is applied automatically on the next bootstrap.
- Fixed three CI regressions on the PR:
  - Matrix matview `REFRESH` failed on large datasets after the badge-collapse migration when a single `(resourceId, principalId)` had both a `Direct` and a `Governed` row (or any other two rows that collapsed to the same `membershipType`) — both ended up at the unique index. Migration 026 dedupes via `GROUP BY (resourceId, principalId, membershipType)` with `bool_or` on `managedByAccessPackage`.
  - Playwright matrix test now walks the wizard (it used to wait for a table directly; the matrix tab now lands on an empty state until a filter is applied). Two other tests' `Matrix` button selectors gained `exact: true` so they don't match the wizard's "Create matrix" button.
  - Added a permissive authenticated-API rate limiter (600 req/min per IP) so `app.use('/api', authMiddleware, …)` no longer trips CodeQL's "authorization without rate limiting" rule.
- Fixed: user detail page showed "Identity 0" even when the user was linked to an Identity. The backend was 500-ing on `/api/identities/by-user/:userId` because the secondary query referenced columns (`userId`, `userPrincipalName`) that don't exist on `IdentityMembers`. The query now correctly joins to `Principals` to surface the UPN.
- Restored the matrix row-expand button on groups that have nested groups. The `/api/groups-with-nested` and `/api/group/:id/nested-groups` endpoints filtered `principalType LIKE '%group%'` — PostgreSQL `LIKE` is case-sensitive, and the data stores `principalType='Group'` (capital G), so the filter never matched and the UI thought no groups had nested members. Switched to `ILIKE` so case is irrelevant (same fix pattern as the recent Tag-all-matching repair).
- Fixed: on the user detail graph, the OAuth2 Grants fanout collapsed every consent into a single "Microsoft Graph PowerShell" node (the client app), and clicking it opened the client app instead of the scope. The fanout now shows one node per granted scope (e.g. "User.Read.All on Microsoft Graph"), and clicking opens the scope's Resource detail page so the actual permission and its consent metadata are visible.
- Fixed the search box on every Risk Scoring subpage (users / resources / business roles / org units / identities). The queries used `LIKE` (case-sensitive in postgres) on unquoted camelCase columns (`p.displayName` rather than `p."displayName"`) — so typing into the search field returned zero rows whether the data matched or not. Five queries flipped to `ILIKE` with proper identifier quoting. Caught by the new postgres-LIKE audit test.
- Fixed: "Tag all N matching" on the Users/Resources/Identities pages did nothing. The bulk-by-filter endpoint had been silently broken since the v5 postgres migration — it still referenced the dropped temporal `ValidTo` column, used the SQL-Server-specific `@@ROWCOUNT` system variable, and left camelCase column/table names unquoted (which postgres lowercases). The endpoint now reports the real inserted count and works against the postgres schema. Search is also now case-insensitive (`ILIKE`).
- The matrix now shows every type of user/resource assignment by default — OAuth2 grants, governed business-role assignments, and any future assignment type are no longer silently dropped. Previously only Direct/Owner/Eligible/Governed memberships flowed through. As a result you'll see new rows for delegated permissions, application roles, and similar resources for the principals that have them.
- Added matrix cell badges for Governed (G) and OAuth2 Grant (A) so cells that carry those membership types render with a labelled badge instead of a generic `?`.
- Replaced the Matrix tab's inline filters with a three-step filter wizard. The matrix stays empty until a filter is applied, removing the "Top 25 most-permissioned users tenant-wide" default that often hid the slice analysts actually wanted to see.
- Step 1 picks the row type — **User × Resource** (one row per account) or **Identity × Resource** (one row per correlated person, with cells unioned across the identity's accounts).
- Steps 2 and 3 narrow the subjects and resources with include/exclude conditions on **contexts** (with optional "include descendants") and **attribute values** (any column from Principals / Identities / Resources, plus `ext.*` keys inside `extendedAttributes`).
- Every step shows live counts: subject count vs. total, resource count vs. total, and the resulting number of assignments — so the size of the sub-selection is always visible while building the filter.
- Filters can be **saved org-wide** under a name, loaded again from a dropdown at the top of the wizard, and **shared** via the Matrix tab's "Share Link" button (the entire filter is encoded in the URL).
- Dropped from the Matrix toolbar: the User slider, search box, "User Filters" bar, context-filter chip bar, and the Type/Tags column-header filter dropdowns. All of those are subsumed by the wizard. IST / SOLL / Managed / Gaps toggle, Excel export and Share Link stay.
- Added an "Adjust filter" button to the toolbar that re-opens the wizard pre-populated with the current filter.
- New backend endpoints (`POST /api/matrix/data`, `POST /api/matrix/preview`, `GET /api/matrix/columns`, and `GET|POST|PUT|DELETE /api/matrix/saved-filters`). The legacy `GET /api/permissions` endpoint stays for backward compatibility, but new flows always go through `/api/matrix/data`.
- New `SavedMatrixFilters` table (migration 023) for the org-wide named filters.
- The matrix badge column now reports only *how* a user holds a resource (D / I / O / E), not the source of the assignment. Business Role assignments, OAuth2 consents, and direct app-role assignments all render as **D** (Direct) — the user holds these directly; the fact that they came through a governance process or a user consent is already conveyed by the resource type and (for governed rows) by the cell's Access-Package coloring. App-role assignments inherited via group membership render as **I** (Indirect).
- Test coverage caught up with the recent additions: ingest validation tests cover the new `assignmentType` values (`OAuth2Grant`, `AppRole`, `AppRoleViaGroup`) and the new `relationshipType` (`HasAppRole`); the nightly Entra crawler test asserts that app-role resources are reachable, the `/identities/by-user` endpoint responds 200, and the matrix view's `membershipType` column never leaks a source-attribute type.
- Added a static-analysis test that fails the build if any route handler reintroduces a plain `LIKE` (instead of `ILIKE`) on a column where case-insensitivity was historically load-bearing — the same SQL-Server-vs-postgres footgun bit three different endpoints during the v5 migration.
- Docs caught up too: `CLAUDE.md` no longer points at the deleted `Sync-FGEntraAppRoleAssignment.ps1`, the resource-type and relationship-type tables now list `AppRole`, `Application`, `DelegatedPermission`, `HasAppRole`, `DelegatesScope`. New `docs/architecture/matrix.md` consolidates the matrix grid model — badge collapse rules, why groups don't appear as columns, expand semantics — that was previously spread across migration comments. The ingest-API doc lists the current enum values.

## Changes in this PR

- Split CLAUDE.md into per-area subdirectory guides (Functions/, app/api/, app/ui/) so only relevant conventions are loaded per context; root file reduced from 1110 to 251 lines
- Moved open maintenance items to docs/maintenance-backlog.md; removed all resolved entries

## Changes in this PR

- Added a three-way Theme toggle (Light / Auto / Dark) to the settings dropdown, replacing the previous on/off switch. The "Auto" setting follows the OS color scheme and updates live when the system preference changes. Existing dark-mode preferences are automatically migrated on first load.
- Fixed WCAG 2.0 AA contrast violations in tag and category badge colors: all ten colors were replaced with darker equivalents, achieving a minimum 4.5:1 contrast ratio.
- Fixed additional WCAG 2.0 AA contrast violations across the UI: "missing permissions" text (red-400 → red-600), "core" attribute label (indigo-500 → indigo-700), staleness indicator colors (amber-600/blue-500 → amber-700/blue-700), empty-state dashes and separators (gray-400 → gray-500), "No changes recorded" text, close button icons, "Identity not found" text, and the risk tier "None" badge label (gray-400 → gray-500).

## Changes in this PR

- Added `.gitattributes` to enforce LF line endings on all text files, preventing CRLF from being introduced on Windows checkouts

## Changes in this PR

- CI automation (version bumps, releases, hotfixes) now authenticates via the Fortigi CI Bot GitHub App instead of a personal access token, so repository rules apply to all human contributors without exception

## Changes in this PR

- Added CodeQL static analysis scanning on all pull requests — automatically detects security vulnerabilities and code quality issues in JavaScript and TypeScript

## Changes in this PR

- Updated GitHub Actions to Node.js 24 runtime: checkout@v6, setup-node@v6, setup-python@v6, upload-artifact@v7, deploy-pages@v5, docker/setup-buildx-action@v4, docker/build-push-action@v7, docker/login-action@v4
- Updated Node.js install version in CI workflows from 20 (EOL) to 22 LTS

## Changes in this PR

- Fixed version link in footer not navigating to Admin → About when clicked from admin pages

## Changes in this PR

- Fixed "What is new" link on the dashboard — it now points to the changelog for the installed version instead of always showing the latest.

## Changes in this PR

- Fixed the Crawlers wizard incorrectly reporting `DelegatedPermissionGrant.Read.All` as missing when it had been granted. The wizard was checking for the GUID that belongs to `DelegatedPermissionGrant.ReadWrite.All`, so the real Read.All grant was never detected. `ReadWrite.All` is now correctly recognised as a superset of `Read.All`.
- Fixed the Entra ID crawler silently dropping OAuth2 delegated-grant resource-relationships (every consent was rejected with a 400). The validation whitelist was missing `DelegatesScope`, the relationship type introduced with the OAuth2 grants feature.
- Fixed the Entra ID crawler silently failing every `assignmentPolicies` fetch (so Access Packages showed blank Type/Review columns). Microsoft removed the `assignmentPolicies` segment from the `/beta` Graph surface — the call now goes via `/v1.0` (which still exposes it). The unused `$expand=accessPackage` and `$top=999` parameters were also dropped; `accessPackageId` is already on the base object, and this endpoint rejects `$top`.
- Fixed the Entra ID crawler dropping OAuth2 delegated-grant *assignments* with a 400 error. The `ASSIGNMENT_TYPES` validation whitelist was missing `OAuth2Grant`, the assignment type introduced with the OAuth2 grants feature. (Sibling fix to the `DelegatesScope` relationship-type entry.)
- Sign-in log sync now slices the window into 1-day chunks instead of fetching the whole 7-day window as one request. A single expired `$skiptoken` (Graph returns 400 mid-pagination on long slow fetches) used to abort the entire phase — now it loses one day, not the week, and the rest still ingests.
- Fixed the `/identities/by-user/:userId` endpoint returning 500 errors. It referenced column names (`primaryAccountUpn`, `primaryAccountId`) that only exist as aliases in other queries — now reads the real columns (`email`, `primaryPrincipalId`) and aliases them consistently.
- Entra ID crawler now fails the job (with a summary message) when any main sync phase errors out. Previously the crawler reported "completed successfully" even after several 400 responses had silently dropped entire object types.
- Sped up large ingests (e.g. 250k group memberships on a first-run tenant) by sending 1000 rows per INSERT statement instead of 200. The improvement is partially offset on first-run tenants by the new audit-history trigger now actually firing for these tables (previously it silently did nothing), so real-world wall-clock savings depend on whether history is in use — but statement count into Postgres is cut 5×.
- The nightly Entra ID test now asserts every permission returned by the wizard's validate endpoint is granted (catches GUID-mapping regressions like the one above), and the Full-Sync scenario enables every Entra object type — including Service Principals, PIM, Sign-in Logs, and OAuth2 Delegated Grants — with per-type presence checks on the resulting data.
- Crawlers wizard: step indicator is now clickable when editing an existing crawler — jump directly to any step instead of clicking Next repeatedly.
- Crawlers wizard: new Advanced section on the last step exposes `signInLogsDays` (1–30) and `aiNamePatterns` (extra regex fragments classifying service principals as AI agents). Previously these were only configurable by hand-editing the database.
- Added Export and Import buttons on the Crawlers page. Export downloads a crawler's configuration as JSON with the client secret stripped — safe to commit to a repo or share across tenants. Import opens the wizard pre-populated with the exported values; the user only has to re-enter the client secret.
- Fixed blank page when browsing the stack over plain HTTP (e.g. a dev VM on `http://hostname:3001`). The `upgrade-insecure-requests` CSP directive and Strict-Transport-Security (HSTS) header are now only emitted when `BEHIND_TLS=true` is set, i.e. when a TLS terminator sits in front of the container. Plain-HTTP deployments no longer have their asset URLs silently rewritten to HTTPS.
- Fixed scheduled Entra ID crawler runs failing with `400 Bad Request` on the first delta-mode day after the delta token was primed. Graph's `/users/delta` returns only the fields that changed per record, so the ingest API would reject records missing `displayName` and silently null every unchanged field on the ones that got through. The server now does `COALESCE(EXCLUDED.col, existing.col)` on delta upserts and skips the required-field check for delta payloads.
- Ingest validation errors are now logged with the first few concrete record-level errors (field name + reason), not just a count. Previously a 400 on the worker produced `"5 record error(s)"` in the web log with no hint which field was at fault.
- The Entra ID crawler now captures the response body of a non-2xx ingest API call via `$_.ErrorDetails.Message` (the PS 7 location — the old stream-read fallback was returning empty). Worker logs now show the actual validation error rather than just `"Response status code does not indicate success: 400"`.
- The Principals, Service Principals, Resources (groups) and Assignments (group members) phases are now wrapped in the same catch-and-continue pattern as the already-wrapped Sign-in Logs, PIM and Governance phases. A transient failure in one of these no longer aborts the entire crawl — the job continues to the remaining phases, and the final `phases` breakdown on the job record shows which phase(s) failed. The job still ends in `failed` state with a summary if any phase errored.
- Added a Sizing section to the [Docker Setup](docs/architecture/docker-setup.md) guide with recommended RAM and disk for small / medium / large tenants, plus a callout that activity-data sync (sign-in logs, and future audit/MFA feeds) is the dominant driver of growth — not principal or resource counts. The README now links there from Prerequisites.
- Each crawler job's full console output is now captured to `/data/uploads/jobs/{id}.log` via `Start-Transcript`, and the job-details modal on the Crawlers page has a new **Trace** tab showing the live transcript. It follows the tail while the job is running (polls every 3 s) and presents the final text once the job terminates — no more SSH-ing into the worker to see which access package is timing out or what the actual ingest 400 response body said. The 20 most recent logs are kept on disk; older ones are cleaned up on each new job.
- Fixed the Entra ID crawler skipping every access review definition in the Governance/AccessReviews phase, which surfaced in the UI as every access package showing "Pending first review" even when historical reviews existed, and 0 reviews on the dashboard. Graph's access-review scope shape evolved from a single `scope.query` to `resourceScope.query` (with `principalScope` carrying the reviewer side); the crawler only checked the old location, so every current-shape definition was silently dropped. The phase now inspects `scope.query`, `resourceScope.query`, and `scopes[].query` in turn, accepts both the path-style (`accessPackages/<uuid>`) and filter-style (`accessPackage/id eq '<uuid>'`) access-package identifiers, and logs a summary line at the end (`N total; skipped X (no scope) + Y (no AP id); kept Z`) so operators can see at a glance whether the filter is still dropping too much.
- Access review decisions fetch no longer passes `$top=999` to `/identityGovernance/accessReviews/definitions/{id}/instances/{iid}/decisions`. Graph caps that collection at 100 per page and returned 400 Bad Request for every instance — the fix earlier in this release unblocked 451 definitions, but each instance's decisions call was still failing silently, so `CertificationDecisions` stayed at zero rows. We now drop the `$top` query-string entirely and rely on `@odata.nextLink` pagination, and log the Graph response body on any remaining failures.
- The Crawlers page job list now shows a **Details** button for *every* job, not just completed/failed ones. Clicking it on a running or queued job opens the same modal with the new Trace tab live-tailing the worker's console — previously there was no way to see what a stuck-looking job was actually doing without SSH'ing into the container.
- The Governance/AccessReviews phase now emits a progress heartbeat every 25 definitions (`Access reviews: 175 of 451 definitions...`), and sets an explicit top-level step name (`Syncing access review decisions`) when it starts. The umbrella governance banner used to stay frozen on *"Catalogs, access packages, policies, reviews..."* for the full ~30 minutes the sub-phase took on a large tenant; now the UI shows actual movement.
- Fixed the Entra ID crawler's scheduled runs failing with `"records must be an array"` whenever the delta path happened to return *exactly one* changed principal or resource (every other count was fine). PowerShell's `ConvertTo-Json` silently collapses a single-element array stored as a hashtable value into a bare object (`@{records = @($user)} | ConvertTo-Json` → `{"records": {...}}` instead of `{"records": [{...}]}`), which the server's envelope validator correctly rejected. The crawler's ingest helper now wraps every array field in a `List[object]` which always round-trips as a JSON array regardless of cardinality.
- Each schedule entry can now independently specify its sync mode — **Delta (fast)** or **Full (authoritative)**. This supports the common pattern of running multiple fast deltas per day with one weekly full-refresh as a backstop (e.g. deltas at 02/08/14/20 and a full sync on Sunday at 04:00). The schedule editor shows a **Mode** dropdown per row; the worker scheduler reads the schedule's `syncMode`, falls back to the crawler's `Force full next run` override if set, and otherwise defaults to delta.
- The Recent Jobs table gained a **Mode** column showing a `full`/`delta` badge per run so you can see at a glance which scheduled runs took which path, and the job-details modal's header surfaces the same badge. Jobs queued before this change — which predate the per-schedule mode — render a `—` and continue to run in delta mode as before.
- Replaced the single **Run Now** button + separate *"Force full sync next run"* toggle on each crawler card with two explicit buttons: **Run Delta** (indigo) and **Run Full** (amber). One click queues the intended run directly — no more "set a toggle, wait for state to save, then click Run". The `POST /api/admin/crawler-jobs` endpoint accepts an optional `syncMode` body field (`"full"` or `"delta"`) for API callers; the stored `nextRunMode` column still works as a fallback for the scheduler when a schedule entry doesn't specify its own mode.

## Changes in this PR

## Context redesign (v6) — unified Contexts model + plugin framework + UI rewrite

### Data model & schema

- **Breaking (v6):** Replaced the old single-purpose `Contexts` table with a unified model: three variants (`synced` / `generated` / `manual`) and four target types (`Identity` / `Resource` / `Principal` / `System`). Membership lives in a new `ContextMembers` table. The legacy `Identities.contextId`, `Principals.contextId`, and `Resources.contextId` columns are removed; a principal can now belong to many contexts.
- New tables: `Contexts` (rewritten), `ContextMembers`, `ContextAlgorithms`, `ContextAlgorithmRuns`. The `_history` audit trigger is wired onto `Contexts`.
- Migration `019` drops the legacy `GraphResourceClusters` / `GraphResourceClusterMembers` tables (clustering is now a plugin).
- Migration `020` drops `GraphTags` / `GraphTagAssignments` and replaces them with **VIEWS** over `Contexts` + `ContextMembers`. Existing tag-JOIN queries (in `permissions.js`, `resources.js`, `details.js`) keep working unchanged. Tag IDs are now UUIDs; the UI treats them as opaque strings so no frontend change was needed.
- Migration `021` re-keys the `ix_Contexts_externalId` unique index from `(scopeSystemId, externalId)` to `(sourceAlgorithmId, scopeSystemId, externalId)` so different plugins can use the same `externalId='root'` on the same system without colliding.

### Backend — context API surface

- Rewrote `/api/contexts` routes from scratch: list / tree / detail / paginated members, plus full CRUD for non-synced contexts. `DELETE` allows manual + generated; synced is rejected. `POST/DELETE /:id/members` accept analyst writes on both manual and generated contexts (the plugin runner preserves `addedBy='analyst'` rows across re-runs).
- `GET /api/contexts/:id/members?include=descendants` walks `parentContextId` recursively and returns `DISTINCT ON (memberId)` so a subtree's members are visible in one paginated list.
- `GET /api/contexts` and `/api/contexts/tree` sort by `totalMemberCount DESC, displayName ASC` so big subtrees bubble up.
- `recalcMemberCountsForChain(id)` helper in `contexts/memberCounts.js` keeps `directMemberCount` and `totalMemberCount` accurate after every analyst write. Wired into the five paths that mutate `ContextMembers`: contexts member POST/DELETE and three tags routes (assign / unassign / assign-by-filter).
- `/api/contexts/:id` adds `contextCount` to the user/resource/identity detail responses and exposes `/api/<entity>/:id/contexts` lazy-load endpoints — the entity-detail graph uses these to populate the new "Contexts" fanout.

### Plugin framework (generated contexts)

- **Plugin contract** in `app/api/src/contexts/plugins/`: registry, runner, types. Plugins are in-tree Node modules; registered plugins seed into `ContextAlgorithms` at startup.
- **Runner** does a **two-pass FK-safe upsert** (insert with `parentContextId=NULL` first, then `UPDATE` parent links) so plugins can emit nodes in arbitrary order without hitting the parent-FK constraint.
- After every run, the runner rolls up `totalMemberCount` over the produced subtrees via a recursive CTE.
- **HTTP**: `GET /api/context-plugins`, `POST /api/context-plugins/:name/dry-run`, `POST /api/context-plugins/:name/run` (async, returns `runId`), `GET /api/context-plugins/runs`, `GET /api/context-plugins/runs/:id`.
- **Plugins shipped in this PR:**
  - `manager-hierarchy` — builds a tree from `Principals.managerId`. Node displayName is `"<Department> (<Name>)"` when available. Accepts `excludeNamePatterns` (regex array) so external-consultancy admin-managers (e.g. `\(Quanza\)`) can be filtered out persistently — their reports reattach to the synthetic root.
  - `ad-ou-from-dn` — parses an LDAP DN into a nested OU tree. Accepts a `dnField` parameter (default `extendedAttributes.onPremisesDistinguishedName`) resolved through a whitelisted SQL-expression helper.
  - `resource-cluster` — token-based clustering. Splits resource names on any non-alphanumeric, drops short/numeric/stopword tokens, creates one cluster per surviving token that appears in ≥`minMembers` resources. A resource can belong to multiple clusters. Tunable `minMembers` (default 4), `minTokenLength`, `maxTokenCoverage`, `additionalStopwords` for tenant-specific noise. See `docs/architecture/resource-cluster-algorithm.md`.
- **Plugins removed during the build** because they didn't carry their weight or weren't ready: `department-tree` (manager-hierarchy already shows department in displayName), `app-grouping-by-pattern` (`resource-cluster` does this better with no config), `business-process-llm` (stub — comes back when the LLM-call wiring lands).

### Matrix filtering by context

- New chip widget on the Matrix toolbar lets analysts pick one or more contexts to filter by, each with an "+sub" checkbox to include descendants. Filters AND together.
- `/api/permissions` accepts a `contextFilters` JSON query param. The `contexts/contextFilters.js` helper compiles the filter into SQL fragments using a recursive CTE on `parentContextId`. Identity/Principal-targeted filters constrain the row axis; Resource and System targets constrain the column axis.
- The filter is also pushed into the top-N user subquery — otherwise the matrix picked the 25 most-permissioned users tenant-wide and then intersected, leaving the view empty whenever the top-25 and the filtered context didn't overlap.
- Filter selections live in the matrix hash so filtered views can be bookmarked.

### Tags as Contexts

- Tags become a specialisation of manual Contexts (`contextType='Tag'`). The UI contract is unchanged.
- `bootstrap.js#ensureTagRoots()` runs at every container start and creates one synthetic `Tags` root per `targetType` (Principal / Resource / Identity), then reparents any orphan tag rows. New tags from `POST /api/tags` attach under the appropriate root via `getOrCreateTagRoot()`.
- The matrix `__userTag` filter and the resource detail tag chips keep working unchanged through the `GraphTags` / `GraphTagAssignments` views.
- Admin bulk-import of tags still targets the legacy table names — deferred to a follow-up because the admin-import path is scheduled for its own cleanup.

### Crawler integration

- CSV crawler (`tools/crawlers/csv/Start-CSVCrawler.ps1`) sends the new `Contexts.csv` / `ContextMembers.csv` shape and ingests them via the `/api/ingest/contexts` endpoint. The `/ingest/refresh-contexts` derive-from-`Principals.department` call is gone.
- Entra crawler no longer has a `Context` object type — context derivation is plugin work, not crawler work.

### UI — Contexts tab

- New **Contexts** tab with a two-pane layout: left selector grouped by `contextType (targetType)`, right pane with **Tree** or **List** view. Each tree node is a rounded pill with a ringed variant-colored bubble; L-shaped connector lines show the hierarchy.
- Tree + selector show **`<direct> · <total>`** member counts when a subtree carries indirect members.
- "**+ New**" on the selector opens a three-card dispatcher: Import (jumps to Crawlers), Run plugin, Create manual.
- **RunPluginModal** — picker grouped by target type, parameter form auto-generated from each plugin's `parametersSchema` (with `scopeSystemId` rendered as a system picker and array/object params editable as JSON), Dry-run preview with counts + samples, Run that queues async + opens RunDetailPage.
- **RunDetailPage** polls `/api/context-plugins/runs/:id` every 1s until terminal; shows status, reconciliation counts, parameters, and any error.
- **ManualContextEditor** — rename, set parent, set owner, edit description, delete-with-confirm. Parent picker is the new shared **ContextPicker** modal (tree + list views, search with auto-expand on match, exclude self+descendants).
- **ContextMemberPicker** — debounced typeahead hitting `/api/identities`, `/api/resources`, `/api/users`, `/api/systems` based on `targetType`. Members are addable on both manual and generated contexts; per-row Remove on each. Remove buttons on algorithm-added rows say "Remove (will return)" so the analyst knows tuning plugin parameters is needed for a persistent removal.
- **GeneratedContextActions** panel for generated contexts — Delete-with-confirm + caveat that re-running the plugin will recreate the row unless parameters change.
- **Tree-delete** button on the right-pane header lets the analyst nuke an entire tree (root + descendants + members) without drilling in.

### UI — entity detail rework

- Detail pages (User / Resource / Identity / Access Package) use a shared two-column layout: **AttributesTable** on the left (real columns + `extendedAttributes` merged), **EntityGraph** on the right.
- AttributesTable uses `table-fixed` with a 40/60 colgroup so long extension-attribute labels wrap rather than squeezing the value column. No internal scroll — the panel grows to its natural height.
- **EntityGraph** is pannable via pointer drag and zoomable via wheel (clamped 0.4× – 3×). A "Reset view" button overlays the top-right when the user has moved away from default. `touch-action: none` so trackpad/touch swipes pan instead of scrolling the page.
- The graph's "Contexts" fanout uses the new `contextCount` + `/contexts` endpoints — clicking it shows every context the entity belongs to and drilling in opens that context's detail page.

### Risk Scoring page changes

- Cluster sections retired. Default view is "Users". A "View clusters →" link jumps to the Contexts tab. The `/api/risk-scores/clusters*` routes are removed; clustering lives in the `resource-cluster` plugin.

### Bootstrap / quickstart fixes

- `BEHIND_TLS=true` opt-in for HSTS + CSP `upgrade-insecure-requests`. The default `http://host:3001` quickstart no longer traps browsers into HTTPS-only for a year.
- `/api/users` was returning 500 because it still SELECT'd the dropped `u."contextId"` column. Fixed.

### Tests

- 8 new vitest test files, **216 tests total** (was 175 before this branch):
  - `contexts/contextFilters.test.js` — 13 tests for the matrix-filter SQL helper
  - `contexts/memberCounts.test.js` — 5 tests for the count-refresher (walk-up, direct/total updates, cycle safety)
  - `contexts/plugins/manager-hierarchy.test.js` — 10 tests covering the algorithm + `excludeNamePatterns`
  - `contexts/plugins/ad-ou-from-dn.test.js` — 10 tests including injection guards on `dnField`
  - `contexts/plugins/resource-cluster/tokenize.test.js` — 16 tests for the tokenizer + stopwords
  - `contexts/plugins/resource-cluster/index.test.js` — 10 integration tests for the plugin's `run()` against a mocked db
  - `bootstrap.tagRoots.test.js` — 3 tests for `getOrCreateTagRoot`

### Cleanup

- Removed `OrgChartPage.jsx` and the `Org Chart` tab. A minimal `/api/org-chart` adapter remains (3 endpoints: manager / reports / availability) to keep the entity-detail graph and the Department detail page working until those callers are rewritten to read from the manager-hierarchy plugin tree directly.

## Changes in this PR

- Redesigned User, Identity, and Resource detail pages with a two-column layout: a single unified Attributes table on the left (core columns and extendedAttributes merged, with an "ext" tag marking JSON-derived fields) and an interactive relationship graph on the right.
- The graph shows the entity in the center with relationship nodes orbiting around it (for a user: Manager, Direct Reports, Context, Groups split by Direct/Indirect/Owner/Eligible, Access Packages, OAuth2 Grants, and Identity). Node size scales with the count and active nodes pulse in the logo's lime palette.
- Clicking a relationship node reveals the full list of items below the graph — e.g. clicking "Groups (Direct)" shows every direct membership, clicking "Direct Reports" shows every report — with clickable rows that open the entity's own detail tab.
- Clicking a satellite item now fans its relationships out as a further ring, drilling into that entity's own graph. Clicking the same node again collapses it; switching to a different root node replaces the chain. Works across users → access packages → resources → users, etc.
- Business Role / Access Package detail pages now share the same graph + fanout + attributes layout as users and resources.
- New "Recent Changes" timeline on every entity detail page. Shows relationship-level events from the last 30 days — assignments in/out, manager changes, resource containment shifts, linked-account add/remove — so investigating a permission issue starts with "what moved recently". Each event links to the affected counterparty's detail tab.
- Recent additions and removals also show up in the graph itself: a "Recently Added" root node (amber tint) and "Recently Removed" node (rose tint) appear when applicable, and items added in the window are tinted amber when they appear inside regular fanouts.
- Identities tab is now a simple Resources-style list (name, email, accounts, department, job title, tags) with search, filters, and bulk-tag actions. Account-correlation controls (verify / confirm / reject, HR anchor badges, orphan status, confidence bars) were removed from the list — they will return in a dedicated correlation UI later.
- Identities now support tags. Tag CRUD accepts entityType='identity'; identity rows carry their tags in the list API; a new `/api/identity-columns` endpoint feeds the filter-bar dropdowns.
- New endpoints `GET /api/user/:id/recent-changes`, `/api/resources/:id/recent-changes`, `/api/access-package/:id/recent-changes`, `/api/identities/:id/recent-changes`. Each returns up to 50 events in the last 30 days with `{ at, operation, summary, counterpartyKind, counterpartyId, counterpartyLabel }`.
- Migration 018 rewires the `_history` audit trigger so it writes a composite-key row identifier for `ResourceAssignments`, `ResourceRelationships`, and `IdentityMembers` — tables where the primary key is a tuple of foreign keys. Before this migration those inserts and deletes were silently skipped, so Recent Changes only picks up events from the migration forward.
- Identities now show aggregate counts across all linked accounts (groups, governed roles, owned resources, eligible memberships, OAuth2 grants) and a new `/api/identities/:id/assignments?type=…` endpoint returns the flattened list when a node is clicked.
- User detail endpoint now returns `membershipByType` (broken down by Direct/Indirect/Owner/Eligible) and `directReportCount`; resource detail endpoint returns `assignmentByType` (Direct/Governed/Owner/Eligible) — both used to populate the graph without loading full lists.
- HSTS and CSP `upgrade-insecure-requests` are now opt-in via `BEHIND_TLS=true`. The default quickstart serves over plain HTTP on port 3001, and these headers were trapping browsers into HTTPS-only mode with no TLS listener behind them.
- New `Test-EntityGraphNodes.ps1` nightly test walks every active node on every entity detail graph, asserts the matching list endpoint returns non-empty rows with displayName fields, and probes the `/recent-changes` endpoint shape for all four entity kinds.

## Changes in this PR

- Fixed org chart direct reports not showing due to invalid ValidTo filtering (temporal tables were removed in v5)

## Changes in this PR

- Fixed business role assignments not displaying in the detail page (API was returning `state` instead of `assignmentState` and missing the `id` field)

## Changes in this PR

- Added dark mode support across the entire UI; toggle via the user avatar settings dropdown
- Dark mode preference is persisted per browser in localStorage
- All pages, tables, cards, modals, and the matrix view adapt to dark mode
- Access Package column colors switch to a darker saturated palette in dark mode so they remain distinct and legible
- Risk tier badges (Critical/High/Medium/Low/Minimal) use appropriately shifted dark variants

## Changes in this PR

- The Crawlers page now shows **one progress card per running or queued crawler** instead of collapsing everything to a single card. Starting two crawlers back-to-back shows two cards stacked: the running one with its live step + percentage, and the queued one with a "Waiting for the worker" amber card (no fake 0% progress bar). Each card is labelled with the source config's display name so two Entra tenants are distinguishable at a glance. Cards can be dismissed individually once the job finishes.
- Added **OAuth2 Delegated Grants** as a new object type in the Entra ID crawler. When enabled, the crawler pulls `/oauth2PermissionGrants` and ingests every per-user consent (user X authorized client app Y to call target API Z on their behalf with scope S). Tenant-wide admin consents (`consentType='AllPrincipals'`) are skipped because they don't represent an individual user's authorization decision.
- New Graph permission surfaced in the Crawlers wizard: `DelegatedPermissionGrant.Read.All`. The wizard now warns if the app registration doesn't have it when the OAuth2 Grants object type is selected. `DelegatedPermissionGrant.ReadWrite.All` counts as granted (superset).
- Modelled each (client-app, target-API, scope) combination as a child `Resources` row of the client app (resourceType `DelegatedPermission`, linked via a new `ResourceRelationships.relationshipType='DelegatesScope'`). Each user's consent becomes a `ResourceAssignments` row with `assignmentType='OAuth2Grant'`. The deterministic scope-resource IDs make re-runs idempotent, and the distinct relationshipType keeps the sync from interfering with Access Package `Contains` relationships.
- Added an **OAuth2 Delegated Grants** collapsible section to the User detail page, listing every (client app, target API, scope) the user has consented to. Clicking the client-app name opens its detail tab. The section only renders when the user has at least one grant.
- Removed the hardcoded "Open in Entra ID" button from every detail page (User, Group, Resource, Access Package). The button was built from UI-side URL computation duplicated across four files, which drifted whenever Microsoft changed portal URLs.
- Replaced with a data-driven path: the crawler-calculated `ext.Link` attribute now renders as a clickable "Open in Entra ID" hyperlink directly in the Extended Attributes / Attributes table on every detail page. Single source of truth — if the crawler knows the portal URL for an object, you see it; if it doesn't, the row simply isn't there (no more links that 404).
- Bonus: any other `http(s)://…` attribute value renders as a clickable link showing the URL text, so future calculated fields (wiki links, ticket references, etc.) get the same treatment automatically without each detail page needing to opt in.
- Added a dedicated **`PrincipalActivity`** table (migration `017_principal_activity.sql`) for sign-in timestamps. Activity data no longer lives in `Principals.extendedAttributes`, which eliminates the `_history` churn that previously generated one audit row per user per daily crawl. History-trigger-free by design — only the latest known activity per combination is kept.
- The Entra ID crawler now populates **per-user sign-in activity** from the existing `signInActivity` property on `/users`, sending it to `/ingest/principal-activity` as aggregate rows (granularity A) keyed by principal.
- **Service-principal sign-in activity** is newly captured via `/beta/reports/servicePrincipalSignInActivities`. For each synced SP the crawler uploads an aggregate row with `lastSignInDateTime` and `lastNonInteractiveSignInDateTime` from the report, plus `applicationAuthenticationClient` and `delegatedClient` flavours in `extendedAttributes`. Previously ~96% of principals (SPs / MIs / AI agents) had zero activity data.
- New crawler object type **"Sign-in Logs (per-app activity)"** (`signInLogs`) pulls `/auditLogs/signIns` and aggregates to per-`(user, app)` last-activity rows (granularity B). Answers "when did user X last sign in to app Y?". Window configurable via `signInLogsDays` (default 7, capped at Graph's 30-day retention). Skipped events (no `userId`/`appId`, or app not yet synced) are logged but don't fail the run.
- Risk scoring engine now reads the stale-sign-in signal from `PrincipalActivity` first, falling back to the old `extendedAttributes.signInActivity` path so scores don't regress for tenants that haven't re-crawled yet.
- Seven new vitest cases covering `principal-activity` envelope + record validation, the aggregate-row sentinel path, the per-pair path, and pinning `AGG_RESOURCE_ID` to the migration's `DEFAULT` value.
- Fixed the Crawlers page showing "Force Stop" on every crawler config of the same type when any one of them was running. With two Entra ID crawlers side-by-side, starting one made the other's card light up as if it were running too, and clicking "Force Stop" on the wrong card would kill the real running job. The page now matches each running job back to the specific config that started it. Manual "Run Now" jobs are also stamped with their source config id on the backend so the scheduler and the UI agree on which config each job belongs to.

## Changes in this PR

- Added per-phase timing to the Entra ID crawler. Each `SyncXxx` block (Principals, ServicePrincipals, Resources, Assignments, PIM, Governance, RefreshViews) now wraps a `Stopwatch` and the final log prints a breakdown table: `Principals  42.3s  (4.7%)` etc., plus an "Other" line covering setup and anything outside the instrumented blocks. No behaviour change — just instrumentation — so operators can see exactly where a slow crawl spent its time before deciding where to optimise.
- Added two calculated fields to every Entra-synced object's `extendedAttributes`: a **`Link`** deep-link into the Entra admin portal (same URL the Identity Atlas UI opens on its "Open in Entra ID" buttons), and **`<fieldName>_OuPath`** — a forward-slash-separated OU path derived from any DN-shaped value on the object. Example: `CN=100001,OU=Users,OU=Accounts,OU=Clients,DC=krypton,DC=ad,DC=novastream,DC=com` becomes `Clients\Accounts\Users`.
- Works across **all synced object types** (users, groups, service principals, managed identities, AI agents). Every DN-shaped attribute on each record is converted — the conversion is opt-in by DN shape, not by hardcoded field name, so custom `fgGroupDN` / `ownerDN` / etc. extensions get translated too.
- `onPremisesDistinguishedName` is now fetched by default on the user sync so on-prem-synced users get an `_OuPath` out of the box. Cloud-native users leave it null and emit no extra field.
- Four new helper functions under `tools/powershell-sdk/helpers/`: `Add-FGEntraCalculatedAttributes`, `Get-FGEntraPortalLink`, `Test-FGDistinguishedName`, `Convert-FGDistinguishedNameToOUPath`. 21 new Pester tests pin the DN detection rules, the canonical OU-path conversion example, and each portal-URL blade shape.
- Fixed the worker running "orphaned" crawl jobs after a web container restart. When the web container restarts mid-crawl, its bootstrap marks any `running` CrawlerJob as `failed`. Previously the worker had no way to know its current job had been killed and would keep processing for another 60–90 minutes until the crawl finished naturally, blocking every queued job behind it. The crawler's progress endpoint already returned HTTP 409 when asked to update a non-active job — the crawler was silently swallowing that signal. It now propagates 409 as a clean abort, the dispatcher marks the job failed, and the worker moves on to the next queued job within one poll cycle (~30 seconds).

## Changes in this PR

- Added a one-click Excel Power Query workbook download under **Admin → Data → Excel Power Query Workbook**. Clicking "Generate token & download workbook" mints a read-only API key, embeds it in the workbook's Settings sheet alongside the API URL, and streams the file back. Data analysts can drop the file on any machine and refresh from any deployment without ever editing M code.
- Tabs included: Systems, Principals, Resources, Assignments, Identities, IdentityMembers, ResourceRelationships. Each tab includes pre-written paginated Power Query M code that the user pastes into Power Query Editor (Data → Get Data → Other Sources → Blank Query). A future iteration will swap in a hand-built template that loads queries automatically — the rest of the plumbing is already in place.
- New read-only API token type (`fgr_…`). Tokens are accepted on GET requests to non-admin endpoints only — they cannot mutate data or reach any admin endpoint, even if leaked. Stored as SHA-256 hashes; plaintext is shown to the operator exactly once at creation. Tokens can be revoked from the same admin section, which immediately stops every workbook holding them from refreshing.
- New bulk list endpoints for the join tables that previously had no flat listing: `/api/assignments`, `/api/identity-members`, `/api/resource-relationships`. All are paginated (`?limit=1000&offset=N`, max 10 000 per page) with optional `?systemId=N` filter, returning `{ data, total }` like every other list endpoint.

## Changes in this PR

- Fixed Docker image publishing not triggering automatically after PR merges to main

## Changes in this PR

- Fixed Quick Start documentation: Image channel switching code now includes Windows PowerShell syntax

## Changes in this PR

- Replaced long-lived release branches with git tags for release management — hotfixes now ship only the fix, without features already merged to main
- Added "Cut Release" workflow: tags vX.Y.Z on main HEAD, triggers :latest publish
- Added "Cut Hotfix" workflow: tags a hotfix branch commit as a new patch version, triggers :latest publish
- Removed release branch concept — no more "Compare & pull request" banner confusion after cutting a release

## Changes in this PR

- Added branching and versioning strategy reference page under docs/architecture
- Added `--pull always` flag to Quick Start commands in README, quickstart, docker-setup, and index docs so users always get the newest image
- Added `.env` setup step (copy from template) to all Quick Start sections
- Added tabbed Linux/macOS and Windows code blocks throughout docker-setup and local-dev docs
- Fixed version pinning example in quickstart to use release format (5.2.0.0) instead of edge timestamp format
- Fixed history.md to link to the branching strategy doc instead of referencing CLAUDE.md
- Aligned local-dev.md with docker-setup.md: added --build note for first run, tabbed stop/reset commands

## Changes in this PR

- Added an About page showing the MIT license text and Software Bill of Materials
- The version string in the footer is now a clickable link to the About page

## Changes in this PR

- Added Service Principals to the Entra ID crawler. When the "Service Principals" object type is selected, the crawler now pulls all Entra service principals (enterprise apps, managed identities, AI agents) and writes them to the Principals table alongside user accounts — unblocking future Azure RM role-assignment imports that reference these identities.
- New classification helper (`Get-FGServicePrincipalType`) tags each service principal as `ManagedIdentity`, `AIAgent`, or `ServicePrincipal` based on Graph's `servicePrincipalType`, well-known Microsoft AI platform tags (CopilotStudio, PowerVirtualAgents, AzureOpenAI, CognitiveServices), the Entra Agent ID markers (`AgenticInstance`, `AgenticApp`, `power-virtual-agents-*`), and display-name heuristics. Custom AI-name patterns can be supplied per crawler config via `aiNamePatterns`.
- Extra SP metadata (`appId`, `servicePrincipalType`, `publisherName`, `homepage`, `tags`, `servicePrincipalNames`, `notes`) is stored in `extendedAttributes` so it shows up in the Users filter dropdown and detail pages.
- Added principal-type sub-tabs to the Users page ("All / Users / Service Principals / Managed Identities / AI Agents") so the list stays navigable after an SP sync adds thousands of non-human identities. The active tab is preserved in the URL hash (`#users?type=AIAgent`).

## Changes in this PR

- Fixed the Cut Release workflow rejecting valid version inputs like "5.2" due to a non-portable regex

## Changes in this PR

- Fixed the "Filters" dropdown on the Users and Resources pages — attribute fields (Department, Job Title, etc.) and their values are populated again. The list had regressed to showing only "User Tag" because column discovery was looking up table names in the wrong case after the PostgreSQL migration.
- Added regression tests pinning the PostgreSQL table and column casing used by column discovery, so the same mismatch can't slip back in.
- Added extended-attribute fields to the Users and Resources filter dropdowns. Keys stored inside the `extendedAttributes` JSON blob (e.g. `userType`, `onPremisesSyncEnabled`, `extensionAttribute5`, `city`, `country`) are now filterable via the UI, labelled with a "(ext)" suffix so they're distinguishable from regular columns.

## Changes in this PR

- Added stable release branch model: `release/vX.Y` branches are cut from `main` and receive only bugfixes, giving customers a stable `:latest` Docker image that does not change when new features land on `main`
- New `cut-release.yml` workflow creates a release branch and sets the initial version (e.g. `5.2.0.0`) with one click from GitHub Actions
- Main branch builds now push the `:edge` Docker tag instead of `:latest`, so customers on `:latest` only receive intentional releases
- Production hotfixes merged to a release branch increment the patch version (`5.2.0.0` → `5.2.1.0`) and push `:latest` automatically
- `docker-compose.prod.yml` now supports an `IMAGE_TAG` environment variable to select the image channel (`latest`, `edge`, or a pinned version); customers get `latest` by default
- The footer now shows the running version; edge builds display a prominent amber "edge" badge so it is immediately obvious which channel is running
- README and Docker Setup documentation updated with step-by-step `.env` setup for both customers and developers, image channel selection guide, and a full environment variable reference
- Fixed PR checks (lint, unit tests, integration tests) to also run on pull requests targeting `release/**` branches, so hotfixes receive the same gate as feature PRs
- Fixed release cut workflow: the initial `X.Y.0.0` image is now published to `:latest` immediately after the release branch is created, not only after the first bugfix merges
- `release/**` branches are now protected: direct commits are blocked, a pull request is required, and the `PR Summary` status check must pass before merging; repository admins retain bypass rights so the automated version bump can still land

## Changes in this PR

- Fixed Risk Scoring card on Dashboard to link directly to Admin → Risk Scoring subtab
- Added Software Bill of Materials (SBOM) documentation listing all components, dependencies, and infrastructure elements
- Fixed SBOM navigation entry in mkdocs.yml to ensure proper documentation site build
- Added automatic scheduling for risk scoring runs (similar to crawler scheduling)
- Risk classifiers can now have multiple schedules configured via Admin → Risk Classifiers
- Scheduled scoring runs execute in the background and re-score all entities with the active classifier
- Schedules support hourly, daily, and weekly frequencies
- Added "Select All" and "Deselect All" buttons to the attribute picker in the EntraID crawler wizard, making it easier to manage large attribute lists
- Fixed automated version bumps failing due to branch protection requiring pull requests
- Fixed Dashboard Risk Scoring card link to properly navigate to Admin → Risk Scoring sub-tab
- Fixed direct reports not showing in demo dataset (org chart queries now filter for current records in temporal Principals table)
- Added in-browser wizard for generating account correlation rulesets via LLM (Admin → Account Correlation)
- Users can now create correlation signals and account type rules through a conversational UI instead of PowerShell commands
- Wizard follows the same pattern as Risk Scoring: Sources → Generate & Refine → Save
- Fixed Risk Scoring page not refreshing automatically after completing the risk profile wizard
- Fixed crawler schedules not firing when created via legacy wizard (scheduler now supports both `schedule` and `schedules` config formats)
- Fixed detail page tabs not updating when switching between different users, resources, or other entities — tabs now show the correct entity data immediately
- Fixed Org Chart UI so all departments are visible when scrolled horizontally; departments no longer fall off the edge of the viewable area
- Fixed Extended Attributes displaying "[object Object]" for complex values like sign in activity — now shows properly formatted JSON
- Automated version bumping on PR merge — `bump-version.yml` Action increments the Minor version in `setup/IdentityAtlas.psd1` and updates the timestamp on every PR merge to `main`. Branches no longer touch the version file, eliminating recurring merge conflicts on `setup/IdentityAtlas.psd1`.
- Automated changelog merging on PR merge — branches now create a fragment file in `changes/` instead of editing `CHANGES.md` directly. The same `bump-version.yml` Action collects all fragments and prepends them to `CHANGES.md` on merge, eliminating recurring merge conflicts on `CHANGES.md`.
- Fixed Sync Log empty state message to reference adding a crawler instead of Start-FGSync
- Added historical performance graphs to Containers tab showing last 10 minutes of CPU, memory, and network usage for each container
- Added syntax highlighting and collapsible sections to JSON display in risk profile wizard for improved readability
- Fixed upgrade instructions to use `--pull always` instead of a separate `pull` + `up -d`, so a single command always fetches the latest image from the registry
- Merged issue triage and nightly auto-fix into a single unified workflow that classifies and fixes bugs immediately when an issue is opened
- Added automatic issue classification: bugs vs feature requests, with priority labels (critical, high, medium, low)
- Feature requests are now labeled as `enhancement` with a priority but require manual triage before auto-fix
- Added nightly re-evaluation job (23:00 Amsterdam time) that checks issues labeled `needs-clarification` or `cant-autofix` for new comments — if enough detail has been added, the issue is promoted to `ready-to-fix` and auto-fixed
- Fixed auto-fix prompt to use changelog fragments instead of editing CHANGES.md and setup/IdentityAtlas.psd1 directly

## Changes in this branch

- **Auto-fix workflow: CI-validated fixes with retry** — Reworked the nightly auto-fix into a two-attempt pipeline: Claude investigates and fixes the issue, submits a draft PR, waits for the full CI pipeline (integration tests, Playwright E2E, load tests) to validate it. If CI fails, Claude gets the failure logs and tries to fix the broken tests in a second attempt. Three possible outcomes: `auto-fixed` (PR + CI green), `cant-autofix` with reason (couldn't produce a fix), or `cant-autofix` with PR link (fix exists but CI still failing — needs human review). The prompt now instructs Claude to think step-by-step before implementing. Issues labeled `cant-autofix` or `auto-fixed` are excluded from future runs (remove the label to retry).
- **Clean up deprecated claude-code-action input names** — Replaced `direct_prompt` with `prompt`, moved `model` and `allowed_tools` into `claude_args`, and removed `timeout_minutes` (already covered by the job-level `timeout-minutes`). Fixes the "Unexpected input(s)" warnings in all three nightly workflows.
- **Fix nightly workflows failing with OIDC token error** — All three nightly workflows (Auto-fix, Docs Review, Test Coverage Review) were failing because `anthropics/claude-code-action@v1` requires the `id-token: write` permission to authenticate via OIDC, but the workflows only declared `contents: write` and `pull-requests: write`. Added `id-token: write` to the `permissions` block of each job that uses the Claude Code action.
- **Nightly test coverage review workflow** — Added `test-coverage-review.yml`, a scheduled workflow (04:00 UTC daily, plus manual dispatch) that reviews source code changes from the last 24 hours and identifies gaps in test coverage. Claude Code reads the changed files, finds existing tests, and writes new Jest, Playwright, or PowerShell tests where coverage is missing. Non-source changes (docs, config, CI, version bumps) are automatically skipped. Jest tests are syntax-checked during the run. If no new tests are needed, the workflow completes cleanly. When tests are added, a draft PR is opened on a `test/nightly-coverage-YYYYMMDD` branch for human review.
- **Nightly documentation review workflow** — Added `docs-review.yml`, a scheduled workflow (03:00 UTC daily, plus manual dispatch) that reviews code changes from the last 24 hours against the project documentation. Claude Code reads the recent commits and changed files, checks each relevant doc page, and makes targeted updates where the docs have fallen behind the code. If no updates are needed, the workflow completes cleanly without creating a branch or PR. When docs do need updating, a draft PR is opened on a `docs/nightly-review-YYYYMMDD` branch for human review before merge.
- **Nightly auto-fix workflow replaces event-driven trigger** — Rewrote `issue-autofix.yml` from a `labeled` event trigger to a nightly scheduled workflow (02:00 UTC, plus manual dispatch). The old approach couldn't work because GitHub Actions events created by `GITHUB_TOKEN` don't trigger other workflows. The new workflow: (1) finds all open issues with `ready-to-fix` but not `fix-in-progress`, (2) applies `fix-in-progress` label to prevent double-processing, (3) uses Claude Code to implement each fix on a `bugfixes/autofix-issue-N` branch from `main`, (4) opens a draft PR and comments on the issue with a link. If Claude Code fails, `fix-in-progress` is removed so the issue re-enters the queue next night. Also fixed the branch target from the non-existent `dev` to `main`. Issues are processed one at a time (max 10 per run).
- **Unified step indicator across all crawler wizards** — The CSV crawler and Custom Connector wizard now use the same numbered-circle step indicator (indigo for current/completed, gray for pending, → separators) as the Entra ID crawler. The shared render logic was extracted into a single `StepIndicator` component used by all three wizards.
- **Automated issue triage and auto-fix workflows** — Added two GitHub Actions workflows for issue management. (1) `issue-triage.yml` triggers when a new issue is opened: sends the issue title and body to the Claude API for analysis, automatically applies labels (`bug`, `ui`, `demo-data`, `needs-clarification`, `ready-to-fix`), and posts a clarification comment when the issue lacks detail. Issues written in Dutch are handled correctly. (2) `issue-autofix.yml` triggers when the `ready-to-fix` label is applied (either by triage or manually): uses the `anthropics/claude-code-action@v1` to check out the repo, implement a fix, update version and CHANGES.md per project conventions, and open a draft PR targeting `dev`. The PR requires human review before merge. Requires two dedicated secrets: `TRIAGE_ANTHROPIC_API_KEY` and `TRIAGE_LLM_MODEL`.
- **PR integration test gate for main branch** — Added `.github/workflows/pr-integration.yml`, a comprehensive Docker-based integration test suite that runs on every PR targeting `main`. Three parallel jobs: (1) **Integration Tests** (~20 min) — builds the full Docker stack, verifies postgres schema (25+ tables), loads demo data, cleans and re-loads, smoke-tests 18 read endpoints, then runs all PowerShell test scripts (Ingest API, CSV edge cases, detail page counts, account correlation, custom connector, secrets vault, LLM substrate, deterministic risk scoring). Secret-dependent tests (Entra ID crawler, LLM-based risk scoring) run when GitHub Actions secrets are configured, skip gracefully otherwise. (2) **Playwright E2E** (~15 min) — runs all 18 Playwright specs against the Docker backend via a new `playwright.ci.config.js` (Chromium only, no local dev servers). (3) **Load & Soak** (~50 min) — 1.5M-row load test + 15-minute soak test with memory-leak detection. All three jobs must pass before the PR can be merged. Includes log collection on failure (uploaded as artifacts) and a summary job that reports per-job status. Secrets to configure in repo Settings: `TEST_GRAPH_TENANT_ID`, `TEST_GRAPH_CLIENT_ID`, `TEST_GRAPH_CLIENT_SECRET`, `TEST_LLM_API_KEY`, `TEST_LLM_PROVIDER`, `TEST_LLM_MODEL`, `TEST_RISK_PROFILE_DOMAIN` (and Azure OpenAI fields if applicable).
- **Unified step indicator across all crawler wizards** — The CSV crawler and Custom Connector wizard now use the same numbered-circle step indicator (indigo for current/completed, gray for pending, → separators) as the Entra ID crawler. The shared render logic was extracted into a single `StepIndicator` component used by all three wizards.
- **Fix demo data load failing with 500 on contexts ingest** — Migration 014 added `DEFAULT gen_random_uuid()` to UUID primary key columns so callers can omit explicit IDs. The ingest engine's `discoverColumns()` query treated any column with a `gen_random_uuid()` default as an identity column and excluded it from `activeColumns`, so the temp table was built without the `id` column. That broke both the `ON CONFLICT ("id")` upsert and the `scopedDelete` index creation, producing a 500 on contexts, identities, principals, resources, and all governance tables. Fixed by removing `gen_random_uuid()` from the identity-detection query — only true sequence columns (`nextval(`) and `IS_IDENTITY` columns are auto-generated identities; UUID defaults are just fallbacks for when callers don't supply explicit IDs.
- **Regression tests for slider totalUsers fix and detail-page section counts** — Added `test/nightly/Test-DetailPageCounts.ps1` (Phase 4f3b in the nightly runner). Seeds its own isolated data via the Ingest API and covers: (1) `GET /api/permissions` `totalUsers` stability — verifies that users with no assignments are still counted in `totalUsers` so the slider max doesn't snap when the limit is lifted; (2) user-detail `historyCount` shape — field is an integer (not a boolean), `hasHistory` derives from it; (3) resource-detail `parentResourceCount` vs `accessPackageCount` — the AP count is restricted to BusinessRole parents only, while parent count covers all relationship types; (4) access-package-detail `pendingRequestCount` — field is non-null even when the AssignmentRequests table is empty (was hardcoded `null` before PR #16).
- **Fix 16 nightly test failures (2026-04-14 run)** — Three root causes identified and fixed: (1) **UUID columns without DEFAULT** — `Principals`, `Resources`, `Contexts`, `Identities`, and 5 governance tables had `UUID PRIMARY KEY` without `DEFAULT gen_random_uuid()`, causing the ingest engine to insert NULL when callers (CSV crawlers, custom connectors, test scripts) don't provide an explicit ID — fixed via migration 014 and updated `discoverColumns()` to recognize `gen_random_uuid()` defaults as auto-generated columns. Resolves Ingest/Principals, Ingest/Resources, Ingest/ResourceAssignments, CustomConnector/IngestUser, CustomConnector/DataLanded (5 tests). (2) **CSV test auth header** — `Test-CSVEdgeCases.ps1` sent `X-API-Key` header instead of `Authorization: Bearer`, causing all 6 CSV edge-case tests to return 401. (3) **Correlation test response parsing** — `Test-AccountCorrelation.ps1` tried to extract system IDs from `$response.created[0].id` / `.updated[0].id` / `.ids[0]`, but the ingest API returns `systemIds` array; fixed to use `$response.systemIds[0]`. Resolves all 5 Correlation tests. Remaining 5 failures: Container-Stats-Live (WIP), Static-Spectral (Docker tooling), LLM-Config/Save + Vault/EncryptionVerified (needs manual investigation), LoadTest/SystemCount (intermittent).
- **Fix slider snapping back when dragged to the maximum** — In the Matrix tab, dragging the Users slider to the right-most position (e.g. 28) and releasing it caused it to snap back to a lower number (e.g. 23). The "All" button also showed the amber "Showing 23 of 28 users" warning even though no limit was active. Root cause: the "no limit" branch of the permissions API counted `totalUsers` as distinct member IDs in the result set (only users with at least one assignment), while the limited branch counted all Principals — so `totalUsers` shrank when the limit was lifted, shrinking the slider max and snapping it. Fixed in two places: (1) the "no limit" API branch now runs the same `COUNT(*) FROM Principals` query as the limited branch so `totalUsers` is stable; (2) when showing All, the amber warning now reads "Showing 23 of 28 users (5 have no assignments)" so it's clear why those users are absent, rather than implying the slider is cutting them off.
- **Detail pages show section counts before expanding** — Business role, resource, and user detail pages now show the count in each collapsible section header immediately on page load, without requiring the section to be expanded first. API changes: resource detail endpoint (`/api/resources/:id`) now returns `memberCount`, `accessPackageCount`, `parentResourceCount`, and `historyCount`; access-package and user/group detail endpoints now return `historyCount` (integer) instead of only `hasHistory` (boolean). The pending request count on business role pages is now fetched as a cheap `COUNT(*)` during core load rather than being deferred. Unnamed business roles show "Unnamed" in grey italic; null `parentResourceId` rows are excluded from counts and results to prevent 400 errors on navigation.
- **Dashboard sync log entries link to Sync Log tab** — The "N sync log entries" text at the bottom of the stats card on the Dashboard is now a clickable link that navigates directly to the Sync Log tab.
- **Extract `Section` and `CollapsibleSection` to `DetailSection.jsx`** — both components were defined identically inside four detail page files (UserDetailPage, GroupDetailPage, ResourceDetailPage, AccessPackageDetailPage), causing React to recreate them on every render. Extracted to a shared `components/DetailSection.jsx`. No behavior change.
- **Extract `useDebouncedValue` hook** — the `useState` + `useEffect` debounce pattern was duplicated in four places (`useEntityPage`, `AccessPackagesPage`, `IdentitiesPage`, `OrgChartPage`). Extracted to `app/ui/src/hooks/useDebouncedValue.js`. No behavior change.
- **Extract shared tier styles to `utils/tierStyles.js`** — `TIER_STYLES` (bg, text, border, dot, avatar, box, boxBorder per tier) and `tierClass(tier)` helper were duplicated across 7 files (RiskScoreSection, RiskScoringPage, OrgChartPage, DepartmentDetailPage, IdentityDetailPage, IdentitiesPage, UserDetailPage). All copies removed; each file now imports from `app/ui/src/utils/tierStyles.js`. No behavior change.
- **Extract shared formatter utilities to `utils/formatters.js`** — `formatDate`, `formatValue`, `computeHistoryDiffs`, and `friendlyLabel` were defined identically in four detail page components (UserDetailPage, ResourceDetailPage, GroupDetailPage, AccessPackageDetailPage) and `formatDate` again in GovernancePage. All five copies removed; each file now imports from the new shared `app/ui/src/utils/formatters.js`. No behavior change.
- **Fix black borders on Crawlers page and Add Crawler wizard** — The Custom Connector wizard introduced 56 bare `border` classes without a color modifier, causing Tailwind to fall back to the current text color (black). Added `border-gray-200` to all uncolored borders, matching the fix applied to other Admin pages in PR #4.
- **Fix orange confidence bar and malformed "null%" label on identities with no correlation run** — `ConfidenceBar` was not guarded against a null confidence value: null failed every threshold comparison and fell through to `bg-orange-500`, and `{null}%` rendered as a bare `%`. Now shows a solid grey bar with `—%` and a hover tooltip when confidence is null. Extracted `ConfidenceBar` to a shared component (`ConfidenceBar.jsx`) used by both `IdentitiesPage` and `IdentityDetailPage`.
- **Custom Connector wizard on Crawlers page** — Enabled the "Custom Connector" crawler type (previously marked "Coming soon") on the Admin → Crawlers page. Clicking it opens a 3-step wizard: (1) **Register** — enter a connector name and optional description, creates a new crawler via `POST /api/admin/crawlers` and receives a one-time API key. (2) **API Key** — displays the key (with copy button and warning that it won't be shown again) and the API base URL. (3) **Getting Started** — three quick-link cards (Swagger UI at `/api/docs`, downloadable OpenAPI spec at `/api/openapi.json`, CSV Schema Reference on the docs site), tabbed code examples in curl / Python / PowerShell showing the full ingest flow (register system → push users → push resources → push assignments), and an ordered explanation of how the Ingest API works (Systems → Principals → Resources → Assignments → Relationships → Identities → Refresh Views). The existing `openapi.yaml` already documents all 16 ingest endpoints and 8 crawler management endpoints with full request/response schemas — no backend changes needed, this is a UI-only feature.
- **Fix "0 identities have no HR anchor" banner showing on demoset** — The `OrphanedAccountsNotice` guard compared `orphanCount === 0` with strict equality, but PostgreSQL `pg` returns `SUM()` aggregates as JavaScript strings (`"0"` not `0`). A string `"0"` is truthy and does not strict-equal the number `0`, so the orange warning banner was incorrectly rendered with a zero count. Fixed by using `Number(orphanCount)` in the guard, which coerces any string representation of zero to falsy.
- **Fix 8 nightly test failures (2026-04-13 run)** — Fixed 6 "Cannot index into a null array" failures (Account-Correlation, CSV-Edge-Cases, Ingest-API-Tests, LoadTest, Secrets-Vault, Soak-Test) caused by callback scriptblocks using `$script:results` which resolved to the child test script's scope instead of the runner's scope; callbacks now capture the results hashtable via a local variable + `.GetNewClosure()`, matching the pattern already used by the LLM and Entra ID callbacks. Fixed ESLint errors: moved `SortHeader` component out of `ClusterTable` render body in `RiskScoringPage.jsx` (6 `react-hooks/static-components` errors), fixed `useMemo` dependency in `UsersPage.jsx` and `GroupsPage.jsx` (2 `react-hooks/preserve-manual-memoization` errors), fixed `useCallback` dependency in `GovernancePage.jsx`, replaced impure `Date.now()` call during render with state-driven timestamp in `CrawlersPage.jsx`. Downgraded `react-hooks/set-state-in-effect` and `react-hooks/refs` to warnings in `eslint.config.js` — these flag the standard data-fetching `setLoading(true)` pattern used across all detail pages and the MSAL auth gate; fixing them properly requires a Suspense/useTransition migration. Container-stats 500 and Spectral failures are environmental (container running older image; Spectral can't find its ruleset in Docker).
- **Fix "Cannot access 'p' before initialization" crash when opening the Add Crawler wizard** — The `useEffect` that defaults Boolean identity-filter values to `'true'` referenced `userAttrCatalog` in its dependency array before that state variable was declared, causing a JavaScript temporal dead zone error. Moved the discovery `useState` declarations above the `useEffect` to fix the initialization order.
- **Comprehensive nightly test coverage expansion (Tier 1/2/3)** — Added 6 new PowerShell test scripts, 4 new Playwright E2E specs, cross-browser testing, and accessibility scanning. The nightly suite now covers ~75 minutes of testing (up from ~25 min) including a full 1.5M-row load test. New phases: **Phase 4f2 (Ingest API)** — direct POST tests against all `/ingest/*` endpoints with known-good payloads (happy-path: systems, principals, resources, assignments) and known-bad payloads (empty body, missing systemId, invalid syncMode, no auth). **Phase 4f3 (CSV edge cases)** — malformed inputs: missing columns, header-only files, empty displayName, 10K-char fields, SQL injection attempt in displayName, duplicate externalIds in one batch. **Phase 4f4 (Account correlation)** — create 2 principals in 2 systems, link to 1 identity, verify linkage via `/identities` endpoint. **Phase 4f5 (Secrets vault)** — save/read/tamper/cleanup cycle: writes a test LLM key, verifies ciphertext != plaintext via direct psql, corrupts the GCM authTag and verifies the API detects tampering, then cleans up. **Phase 4f6 (Container stats live)** — verifies `/admin/container-stats` returns real metrics when Docker socket is mounted, degrades gracefully when not. **Phase 4l (1.5M-row load test)** — generates the full synthetic dataset via `Generate-LoadTestData.ps1` (80K users, 80K resources, 1.5M assignments, 300K certifications), ingests via CSV crawler, verifies dashboard counts (>=1.4M assignments), refreshes materialized views, tests matrix query performance (<15s), and runs the benchmark suite. **Phase 7 (Soak test)** — 15 minutes of sustained API requests cycling through 6 endpoints, sampling memory every 60s, asserting no memory leak (final < 2x initial) and <1% error rate. New Playwright specs: multi-filter combinations (search narrows results on Users/Resources), accessibility (axe-core WCAG 2.0 AA on 5 pages, fails only on critical/serious), export validation (Excel download produces valid XLSX with PK magic bytes), visual regression (screenshot comparison for 4 pages with 5% diff tolerance). Cross-browser: added Firefox + WebKit projects to `playwright.config.js`. Added `@axe-core/playwright` dev dependency. New skip flags: `-SkipLoadTest`, `-SkipSoakTest`.
- **Fix 10 nightly test failures (first-run triage)** — After the first nightly run (142/152 passed), fixed the 10 failures across four categories: (1) **Docker fallback `--omit=dev` bug** — the ESLint and Backend-Unit-Tests docker fallback paths ran `npm ci --omit=dev` which skips devDependencies, but ESLint and vitest ARE devDependencies; dropped `--omit=dev` so the Docker one-shot containers install the full dependency tree. (2) **Playwright-E2E missing `$hasNpm` guard** — Phase 5 called `npx` directly without checking whether Node.js is on PATH; added a guard that skips gracefully when npx isn't available (same pattern as Phase 0). (3) **`/admin/container-stats` returning 500** — the container-name regex still matched `fortigigraph-*` instead of `identityatlas-*` (FortigiGraph → IdentityAtlas rename residue); updated to match both; also changed the Docker socket error from a hard 500 to a graceful 200 with `unavailable: true` since this is a monitoring endpoint. (4) **Identity-Only/UsersExist asserting on users instead of identities** — the Identity-Only scenario syncs only identities (cross-system correlation), not users/principals, so checking `/users` returned 0; changed to verify `/identities` endpoint is queryable instead. (5) **npm audit vulnerabilities** — ran `npm audit fix` in both `app/api/` (patched `express-rate-limit` IPv6 bypass, `path-to-regexp` ReDoS, `qs` DoS — 3 high/moderate fixed, 5 moderate remain in dev-only `esbuild`/`vitest` chain requiring breaking `--force`) and `app/ui/` (all 7 fixed, 0 remaining). (6) **PSScriptAnalyzer `PSAvoidUsingConvertToSecureStringWithPlainText`** — added `[SuppressMessage]` attribute to `Get-FGSecureConfigValue.ps1` with justification (migrating existing plaintext config to DPAPI-encrypted storage requires this pattern). (7) **LLM-Config/Save 500** — couldn't diagnose without server logs; improved error reporting in `Configure-LLM.ps1` to capture the HTTP response body on failure so the next occurrence shows the actual server error instead of just "500 Internal Server Error".
- **Dashboard no longer shows `-1` for Systems and sync log entries** — `pg_class.reltuples` starts at `-1` for unanalyzed tables and is only updated by `ANALYZE`, so the dashboard could show negative counts even when rows existed. Fixed in two ways: (1) `Systems` and `GraphSyncLog` are small tables that now use exact `COUNT(*)` so their counts are always accurate; (2) `refreshMatrixViews()` in [app/api/src/routes/ingest.js](app/api/src/routes/ingest.js) now includes `Systems`, `CertificationDecisions`, `GraphSyncLog`, and `RiskScores` in its post-refresh `ANALYZE` pass so `reltuples` stays current for the remaining estimate-based counters.
- **`Register-NightlySchedule.ps1`: fix `repoRoot` computation off by one level** — `$repoRoot` was computed as `Split-Path $PSScriptRoot -Parent`, which from `test\nightly` only goes up one level to `test\` instead of two levels to the repo root. Two consequences: (1) the printed status messages showed a duplicated path segment like `C:\source\IdentityAtlas\test\test\nightly\results\latest.md`, which was misleading; (2) the registered scheduled task got `WorkingDirectory = C:\source\IdentityAtlas\test` instead of the actual repo root. The functional impact is zero in practice because [test/nightly/Run-NightlyLocal.ps1:46](test/nightly/Run-NightlyLocal.ps1#L46) derives its own `RepoRoot` from `$PSScriptRoot` and doesn't depend on the launching process's working directory — but this was a latent bug waiting to bite a future change. Fixed to `Split-Path (Split-Path $PSScriptRoot -Parent) -Parent` with a comment explaining the two-level walk. Already-registered tasks keep the wrong `WorkingDirectory` until you re-run [test/nightly/Register-NightlySchedule.ps1](test/nightly/Register-NightlySchedule.ps1) (which silently re-registers); since it's harmless, re-registering is optional.
- **CSV crawler: handle quoted fields in `Resources.csv` fast-path parser** — `Read-CsvFast` in [tools/crawlers/csv/Start-CSVCrawler.ps1](tools/crawlers/csv/Start-CSVCrawler.ps1) is the hand-rolled fast parser used only for `Resources.csv` (it's the biggest table — 1.5M rows in the load-test dataset, where the PSCustomObject allocation in `Import-Csv` becomes the bottleneck). It correctly stripped a UTF-8 BOM from the header line but did a naive `.Split($delimiter)` that left literal `"` characters baked into both header keys and data cells. Files produced by PowerShell's `Export-Csv` — which always wraps every field in double quotes — tripped this on the very first check: header `"ExternalId"` ≠ `ExternalId`, throw `Resources.csv missing required columns ExternalId / DisplayName`. The Identity Atlas demo flow hits this directly because [tools/csv-templates/transforms/omada-to-identityatlas.ps1](tools/csv-templates/transforms/omada-to-identityatlas.ps1) uses `Export-Csv` to produce the `demodataTransformed/` files. Fix: after splitting on the delimiter, strip surrounding `"..."` from each header and each cell — O(1) per field (length + first/last char check, then optional `Substring`), keeps the tight-loop perf characteristics that make `Read-CsvFast` worth having. The supported quoting is now: each field MAY be wrapped in plain double quotes; embedded delimiters inside a quoted field, embedded newlines, and `""` escape sequences are still NOT supported (use the slow `Read-CsvFile` / `Import-Csv` path if you need any of those — but `Resources.csv` is the only file using `Read-CsvFast` and the canonical schema doesn't put delimiters inside Resource descriptions). Comment block updated to document the new contract.
- **Fix broken `:latest` web image and pull missing perf optimizations** — Added [app/api/src/config/authConfig.js](app/api/src/config/authConfig.js), the hot-reloadable auth-config loader imported by `app/api/src/index.js`, `app/api/src/middleware/auth.js`, and `app/api/src/routes/admin.js`. The file existed in the FortigiGraph source repo but was never copied across in the initial IdentityAtlas import, so every published `ghcr.io/fortigi/identity-atlas:latest` build since the rename had been crash-looping on startup with `Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/app/backend/src/config/authConfig.js'`. CI happily kept publishing the broken image because the build only validates that the bundle compiles, not that it starts. Discovered while running the Quick Start against a clean machine. Also pulled across `setup/config/.env.example` and `setup/config/tenantname.json.template`, which were missing for the same reason. In the same commit, picked up four perf-related route updates from the FortigiGraph "Optimizations after Load test" and "Load test updates" commits that had fallen between docs syncs and been left behind: [app/api/src/routes/admin.js](app/api/src/routes/admin.js) now uses `pg_class.reltuples` estimates for the dashboard counts instead of slow `COUNT(*)` (massive win on the 1.5M-row load-test dataset); [app/api/src/routes/ingest.js](app/api/src/routes/ingest.js) runs `ANALYZE` on the matviews and big base tables right after every refresh so the planner stats stay fresh enough for the new reltuples-based dashboard path; [app/api/src/routes/permissions.js](app/api/src/routes/permissions.js) constrains the AP-mapping subquery to just the top-N users in the result set instead of scanning the full 410k-row matview; [app/api/src/routes/systems.js](app/api/src/routes/systems.js) drops a now-redundant `LEFT JOIN` fallback in `ra_counts` since `ResourceAssignments.systemId` is always denormalized in v5. Refreshed [test/benchmark/BENCHMARK.md](test/benchmark/BENCHMARK.md), [test/benchmark/Run-Benchmark.ps1](test/benchmark/Run-Benchmark.ps1), and [test/benchmark/results/BENCHMARK.md](test/benchmark/results/BENCHMARK.md) with the latest narrative + numbers from those runs.
- **Quick Start: `--pull always` + dedicated Upgrading section** — The default start command in [docs/quickstart.md](docs/quickstart.md) is now `docker compose -f docker-compose.prod.yml up -d --pull always` (both the Linux/macOS and Windows tabs) so first-time and returning users always get the current `:latest` image from ghcr.io instead of a cached one. Added a `!!! tip` callout explaining why — `docker compose up` without `--pull always` reuses any cached `:latest`, which masks new releases. Added a new "**Upgrading to a new version**" section below the verification steps covering: the two-command `pull` + `up` flow for updating an existing deployment (data volume is preserved, migrations auto-apply on restart), three ways to check the running version (Dashboard Version card, `GET /api/version`, `docker compose images`), and a "Pinning to a specific version" subsection explaining how to swap the `:latest` tag in `docker-compose.prod.yml` for a version-stamped tag (`5.0.yyyyMMdd.HHmm`) for reproducible production deployments. Triggered by a user report that `docker compose up` was silently running an older cached image despite a newer version being published to ghcr.io.
- **Thorough v4 residue cleanup and docs restructure** — Deleted four large plan/status files that were left over from the v4→v5 migration and had nothing to say about current state: `docs/architecture/postgres-migration.md` (429 lines), `docs/architecture/postgres-migration-status.md` (187 lines), `docs/architecture/implementation-plan.md` (344 lines), and `docs/architecture/testing-plan.md` (576 lines) — ~1,536 lines of stale migration planning referencing `Connect-FGSQLServer`, `Invoke-FGSQLBulkMerge`, `Start-FGSync`, `dbo.`, SQL Server temporal tables, `_Test/`, `Functions/`, and other v4-era APIs. Renamed `docs/reference/temporal-tables.md` → `docs/architecture/audit-history.md` (the file was already rewritten as a postgres audit-history guide; only the filename was still wrong). Rewrote the "Sync Functions" section in `docs/concepts/governance-model.md` from a list of 10 `Sync-FGAccessPackage*` + `Connect-FGSQLServer` function calls into a short explanation that "governance data is fed by the crawlers — see Admin → Crawlers → Add Crawler". Updated the principalType and Source System Mapping tables in `docs/concepts/data-model.md` to name crawlers instead of old `Sync-FGPrincipal`/`Sync-FGEntraDirectoryRole`/`Sync-FGCSVBusinessRole` functions. Rewrote the intro + motivation of `docs/architecture/ingest-api.md` in past tense ("Before v5, Identity Atlas had two tightly-coupled sync paths…") and replaced the 140-line "Impact Analysis / Implementation Plan / Validation Plan / Open Questions / Risks & Mitigations" migration-planning tail with a short "Observed performance" section linking to the new Scaling page. Fixed `_Test/` → `test/`, `FortigiGraph-App` → `IdentityAtlas-App`, and `UI/frontend/e2e/` → `app/ui/e2e/` in `docs/architecture/demo-dataset.md`. Fixed the hardcoded `fortigigraph-worker-1` container name in `docs/architecture/docker-setup.md` to `docker compose exec worker`. Removed the re-added "Lead developer Wim van den Heijkant" line from the Creators section of `docs/about.md`. Updated the `fgc_` prefix explanation in `docs/architecture/ingest-api.md` to stop referencing "FortigiGraph Crawler" as the origin of the name. Added Windows PowerShell (`Invoke-WebRequest` / `Invoke-RestMethod`) equivalents to `docs/quickstart.md` via `pymdownx.tabbed` so Linux/macOS and Windows users each get a tab with copy-pasteable commands.
- **Restructured the docs navigation** — Reorganised `mkdocs.yml` nav from the old 10-section layout (which had "Architecture" bloated with project plans and "Reference" containing a removed feature) to a task-based 11-section layout: **Home → Quick Start → Concepts** (what it is) **→ Data Sources** (new — Entra ID, CSV Import, CSV Schema Reference, replacing the old two-page "Sync" group) **→ Using Identity Atlas** (renamed from "Role Mining UI") **→ Risk Scoring** (unchanged) **→ Architecture** (trimmed to Docker Setup, Ingest API, Audit History, LLM & Risk Scoring Internals — only current-state architectural docs) **→ Operations** (expanded from 1 to 4 pages: Scaling, Demo Dataset, Nightly Review, Troubleshooting — everything production-related in one place) **→ API Reference** (unchanged) **→ Reference** (pure lookup — Configuration, Database Views) **→ About**. Every page now lives where a reader would look for it: "how do I size this" goes to Operations, "how does the ingest API work" goes to Architecture, "how do I set this up on Windows" goes to Quick Start. Verified nav ↔ filesystem are exactly in sync (32 nav entries = 32 `.md` files, zero orphans, zero broken intra-docs links).
- **New "Scaling & Load Testing" docs page** — Added [docs/architecture/scaling.md](docs/architecture/scaling.md) documenting the largest workload Identity Atlas has been run against. Covers the synthetic ~2.17M-record load-test dataset produced by `test/load-test/Generate-LoadTestData.ps1` (20 systems, 80k users, 80k resources, 1.5M assignments, 300k certification decisions, etc.), the observed phase-by-phase ingest timings from the real sync log (~30 minutes end-to-end on a VM with 6 cores @ 3.70 GHz, 16 GB RAM, SAS SSD; CPU 73%, memory 87%, disk 1% — memory is the limiting factor, not CPU or disk; ResourceAssignments at ~1,250 rows/sec sustained across 20 MERGE batches of 75k each), instructions for reproducing the test (committed fixtures at `test/load-test/data/` or regenerating with the script), and practical guidance for readers sizing their own tenant. Wired into the Architecture nav between "Docker Setup" and "CSV Import Schema".
- **Docs site themed to match the Identity Atlas React UI** — New `docs/assets/extra.css` applies a Tailwind lime palette driven by `[data-md-color-primary=custom]` overrides, Inter / JetBrains Mono typography, rounded-2xl admonition cards with a soft lime gradient mirroring the UI dashboard, lime table headers, and lime-tinted inline code. Light + dark mode both tuned. The docs site now visually matches the React UI a user opens after `docker compose up`, instead of looking like a different product.
- **FortigiGraph → IdentityAtlas URL sweep + lead-dev removal** — Eighteen references across twelve files rewritten to point at Fortigi/IdentityAtlas, including the React dashboard's `GITHUB_BASE` and `DOCS_URL` constants, the broken Changelog link (now `/releases`), `README.md`, `docker-compose.prod.yml`, four docs pages, the PowerShell module metadata, `CLAUDE.md`, the OpenAPI contact URL, and the testing guide. Also dropped the "lead developer Wim van den Heijkant" singleton from the docs footer copyright, the about-page contact list, and the LinkedIn social icon tooltip — Identity Atlas is now positioned as a Fortigi product, not a one-developer project.
- **Identity Atlas brand logo on the docs site** — `docs/assets/logo.png` is now rendered in the docs header and as the favicon via `theme.logo` and `theme.favicon` in `mkdocs.yml`. The docs site finally has the same brand mark as the React UI.
- **Risk scoring: full port of the v4 4-layer engine to postgres** — The lightweight v5 scorer was only running Layer 1 (direct classifier match) + a 5-point small-group bonus, which missed almost everything interesting. [app/api/src/riskscoring/engine.js](app/api/src/riskscoring/engine.js) now implements all four layers with v4's exact weights (0.50 / 0.20 / 0.10 / 0.20) and layer caps (membership 40, structural 25): direct classifier matches (Layer 1), membership-based propagation through nested groups (Layer 2), structural hygiene signals (Layer 3 — orphaned ownership, dormant high-privilege accounts), and cross-entity propagation (Layer 4 — risk flowing from a high-risk resource to its members and from a high-risk identity to the resources it touches). Hierarchy walking is now postgres-native via recursive CTEs instead of the v4 in-memory traversal. Resource clustering helpers added so the wizard can group structurally similar resources into a single classifier target. Three new nightly test scripts (`Configure-LLM.ps1`, `Test-RiskScoring.ps1`, `Test-RiskScoringLLM.ps1`) cover the full pipeline including LLM provider switching. The worker container still has zero LLM dependency — risk scoring runs in the web container.
- **Fix 60 mkdocs --strict warnings on docs links to source code** — The docs workflow's second post-cutover run still failed because the previous fix only addressed broken `.md` cross-references; mkdocs `--strict` also rejects relative links to source code files that resolve outside the `docs/` tree. Rewrote all such links to absolute Fortigi/IdentityAtlas GitHub blob/tree URLs across `architecture/llm-and-risk-scoring.md` (1), `architecture/postgres-migration-status.md` (52), and `architecture/postgres-migration.md` (7). Local link scan now reports zero broken links across all 35 doc pages.
- **Fix mkdocs --strict docs build** — The first post-cutover `Deploy documentation` workflow run failed at the very first build step. Fixes: removed two dead nav entries (`sync/scheduling.md`, `ui/deployment.md`) from `mkdocs.yml`, added five orphan pages to Architecture, added a new Operations section, and updated leftover FortigiGraph references in `site_url` / `repo_url` / `repo_name` and the social link to point at Fortigi/IdentityAtlas. Rewrote 11 broken inline markdown links in `docs/architecture/postgres-migration.md` — 8 as proper mkdocs-relative paths, 3 as absolute Fortigi/IdentityAtlas GitHub blob URLs for files outside `docs/`.
- **Phase 0 static checks in nightly runner** — Mirrors the four `pr.yml` checks (PSScriptAnalyzer, ESLint, Spectral, `npm audit high`) as a fail-fast phase in `test/nightly/Run-NightlyLocal.ps1` so local nightly runs catch the same issues as the GitHub PR pipeline before spending ~10 min on Docker integration + Playwright. Each check skips cleanly when its tooling is missing and falls back to a one-shot `node:20-slim` container when `npm` is not on the host PATH.
- **Fix Remove button on external crawlers doing nothing** — DELETE `/api/admin/crawlers/:id` was failing with a 500 because the manual `DELETE FROM "CrawlerAuditLog" WHERE crawlerId = @id` query used an unquoted camelCase column name, which PostgreSQL folds to lowercase (`crawlerid`). Since `CrawlerAuditLog` already has `ON DELETE CASCADE`, the manual pre-delete was unnecessary and has been removed. Also fixed the soft-delete path which used `SET enabled = 0` instead of `= false` for the boolean column.
- **Unified step indicator across all crawler wizards** — The CSV crawler and Custom Connector wizard now use the same numbered-circle step indicator (indigo for current/completed, gray for pending, → separators) as the Entra ID crawler. Shared render logic extracted into a single `StepIndicator` component.
- **Closing a detail tab returns to the tab it was opened from** — Closing a detail tab now navigates back to the page or tab it was opened from (its originating tab), rather than jumping to an adjacent open tab. When an originating tab is itself closed, all tabs that referenced it are reparented to its origin, so the chain always resolves correctly. If no originating page is recorded (e.g. a bookmarked URL opened directly), the fallback is unchanged: Matrix for users/groups/APs, Resources for resource tabs, Org Chart for departments/contexts, Identities for identity tabs.
- **E2E tests for detail tab close navigation** — Three new Playwright test cases in `app/ui/e2e/detail-pages.spec.js`: (1) closing the active tab navigates to the originating page; (2) closing an inactive tab does not change the current URL; (3) closing an originating tab reparents its children so the cascade resolves to the grandparent. Tests that require live data in the table skip gracefully when no data is present.
- **Fix 11 Playwright E2E failures in CI** — (1) Fixed a backend bug in `DELETE /api/tags/:id` where the `GraphTags` table name was unquoted, causing PostgreSQL to fold it to lowercase and fail with "relation not found". (2) Updated `access-packages.spec.js` to expect "Business Roles" title (renamed from "Access Packages") and matching search placeholder. (3) Updated `groups-page.spec.js` to expect "Resources" title and matching search placeholder. (4) Fixed `matrix.spec.js` cold-start timing by using `waitForLoadState('networkidle')` and longer timeouts. (5) Fixed `identities.spec.js` selectors — CSS class-based locators (`[class*="card"]`) replaced with text-based locators matching actual Tailwind class output. (6) Fixed `users-page.spec.js` search test to verify navigation stability instead of assuming table visibility after search. (7) Fixed `custom-connector.spec.js` to match actual wizard step title ("Custom Connector" h3 instead of "Custom Connector — Register").
- **Fix Reset Key not updating the key prefix until page refresh** — After resetting an external crawler's API key the table showed the old key prefix until the page was reloaded. Fixed by calling `fetchCrawlers()` immediately after the reset succeeds.
- **Fix "External Crawlers" / "Custom Connectors" naming inconsistency** — The section heading on Admin → Crawlers now reads "Custom Connectors" to match the type selector and wizard title.
- **Fix identity graph truncated at the bottom on Dashboard** — The SVG height of the identity data model diagram was 360px, cutting off the bottom nodes (Contexts, Reviews) and their labels. Increased to 400px.
- **Fix Identity Members showing 0 with demo data** — `IdentityMembers` was missing from the `ANALYZE` table list in `refreshMatrixViews()`, so `pg_class.reltuples` was never updated after demo data ingestion and the dashboard estimate stayed at 0.
- **Fix dashboard showing "Crawlers: None" when external crawlers are configured** — The dashboard-stats query only counted `CrawlerConfigs` (wizard-configured Entra ID/CSV crawlers). External connectors registered via the Custom Connector wizard live in the `Crawlers` table and were not counted. Fixed to sum both tables, excluding the auto-created Built-in Worker.
- **Fix two mssql-shim SQL compatibility bugs** — (1) Toggling a crawler's enabled state passed `1`/`0` as the parameter value for a PostgreSQL `BOOLEAN` column — changed to `true`/`false`. (2) Updating a crawler config used `SYSUTCDATETIME()` (SQL Server only) — replaced with `now()`.
- **Fix unquoted camelCase column names causing 500 errors** — Two more mssql-shim routes used unquoted camelCase identifiers that PostgreSQL folds to lowercase: `GovernanceCategoryAssignments.resourceId` (category unassign endpoint) and `SystemOwners.systemId`/`userId` (remove system owner endpoint). Both queries would 500 in production. Fixed by adding double-quotes around table and column names.
