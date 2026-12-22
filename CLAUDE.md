# FortigiGraph - AI Assistant Development Guide

> **IMPORTANT: After making ANY code changes, you MUST add a changelog fragment!**
> 1. Create or update `changes/<branch-name>.md` (e.g. `changes/fix-mssql-shim-boolean.md`) with bullet points describing the functional change (user-facing language, not implementation details).
> 2. Do **NOT** edit `CHANGES.md` directly — the `bump-version.yml` Action merges all fragments into it on PR merge.
> 3. Do **NOT** edit `ModuleVersion` in `setup/IdentityAtlas.psd1` — version bumps are also automated by the same Action.

## Coding Principles

> **Reuse before creating.** Search before writing any function, constant, helper, hook, or component. Only create something new when nothing suitable exists. Applies across all languages (PowerShell, JavaScript, SQL). See each subdirectory CLAUDE.md for known utilities specific to that layer.

> **Declare once — derive or guard every copy.** A list or definition that more than one file needs is declared in **one** place: a closed vocabulary (principal, assignment or relationship types), a per-type presentation map, a test or mutation scope, a workflow body. Every other place **derives** it: imports it, is generated from it (with a CI check that the generated file is current, like `npm run ontology:check`), references it (`$ref`, a reusable workflow, a composite action), or reads it at runtime. Where a copy genuinely cannot be derived (a JSON Schema enum, a PowerShell list in a crawler that cannot import JS), a **guard test fails CI when the copy disagrees with the source**, naming the file (the `assignmentTypes.guard.test.js` pattern). The smell to catch in your own PR: **making the same edit in two or more files.** Stop and move the thing to one place instead of adding another copy. Hand-kept copies drift silently: the CSV crawler's private principal-type list turned every type it didn't know into `User`, `WorkloadIdentity` went missing from the non-human list, and adding one principal type took 36 files ([#1695](https://github.com/Fortigi/IdentityAtlas/issues/1695)). Existing copies are being removed by [#1695](https://github.com/Fortigi/IdentityAtlas/issues/1695), [#1696](https://github.com/Fortigi/IdentityAtlas/issues/1696) and [#1697](https://github.com/Fortigi/IdentityAtlas/issues/1697); don't add new ones meanwhile. See principle **C2** in [`docs/architecture/decision-principles.md`](docs/architecture/decision-principles.md).

> **Fix at the source, not the surface.** When a value is missing, wrongly shaped, or derived, fix it where the data is produced — the crawler, the ingest layer, the schema, or the matview — so every consumer benefits. **Before writing any client-side workaround** (computing, deriving, reshaping, or faking in the UI what the data should already provide), stop and ask: *should this live in the data model instead?* Client-side patches that paper over a data-model gap silently accrue as duplication and drift — e.g. the matrix once simulated "owner as its own row" in React while the data still stamped `assignmentType='Owner'` on the group; two mechanisms for one concept, kept in sync by hand. Prefer the deeper fix. If a surface-level fix is genuinely the right call, say why in the PR.

> **Grow coverage toward 100% — every code change must ratchet it up, never down.** This applies to **functional code changes only** (PowerShell, JavaScript, SQL) — *not* to documentation, CI/workflow/pipeline files, config, or generated artifacts. We are not at 100% line + branch coverage yet and you do **not** have to reach it in one commit — the rule is directional: a commit that adds or changes code must (a) ship tests that cover the lines and branches it introduces or touches, and (b) **not lower** the suite's line or branch coverage. New functions/modules ship with tests; when you edit existing code, extend its tests to cover the new paths. Over time this walks every layer (API, UI, PowerShell SDK, crawlers) up to full coverage. If a change genuinely can't be unit-tested, say why in the PR.
>
> **Coverage is a floor, not the goal — it cannot tell a real assertion from an empty one.** Every line of the following sat under green coverage in this repo: tests named for HTTP 429/404/503 that never reached those branches (one asserted the opposite of its name); `Should -Invoke -Times 1` passing while the code retried five times; a shipped back-off ladder no test ever ran because every test overrode it; a whole integration suite executing inside the unit run and manufacturing coverage nobody wrote. Read **[Writing tests that actually assert](docs/contributing/writing-tests-that-assert.md)** before adding tests — especially the part on choosing inputs that *discriminate*: two batches against the same functions, at equal effort, killed 2 and 9 mutants respectively, and the whole difference was the values chosen.

> **Keep source files small enough to reason about — split before they sprawl.** A source file past ~600 lines is a smell; past ~1000 lines it must be broken into focused files/functions *before* more is added to it. Split by responsibility — extract helpers, sub-routines, and distinct phases into their own files. The `Start-*Crawler.ps1` crawlers **used to be** the cautionary example — up to ~2,700 lines with functions trapped inside a top-level `Main` body, and untestable for exactly that reason. That refactor has landed: every entry point is now a thin orchestrator (37–367 lines, no functions inline), with the work in sibling `*.Phases.ps1` / `*.Functions.ps1` / `*.Transform.ps1` files. The oversized files today are the extracted **`*.Phases.ps1`** ones (`EntraIDCrawler.Phases.ps1` at 1,873 lines, `OmadaCrawler.Phases.ps1` at 1,081), grandfathered in `.ci/filesize-baseline.json` and allowed only to shrink. They are *decomposed* — named functions, unit-tested — just still too big as files. Don't add to them; new code lands in small, single-responsibility units.
>
> Be careful not to carry the old description forward: "the crawlers are monoliths with functions trapped in `Main`" was still being repeated after it stopped being true, and it was used to justify skipping mutation testing on files that turned out to hold 158 named functions and 263 existing tests. Check the file before citing this paragraph about it.

> **Architecture fit is a checklist, not a vibe.** When a feature request raises "does this fit the existing architecture" — a new resourceType, a new plugin, a materialize-vs-query-time choice, whether an issue needs decomposing — check it against [`docs/architecture/decision-principles.md`](docs/architecture/decision-principles.md) before treating it as an open question for a human. Each entry is a testable question with a confidence rating and cited example issues; 🟢 entries are safe to apply directly, 🟡 entries should still go to the architect the first few times.

### Enforcement

The six principles above are framed identically ("MUST"), but they are **not** enforced identically. Some are hard CI gates that fail your PR; others rely on reviewer judgement. Know which is which:

| Principle | How it's actually enforced |
|-----------|----------------------------|
| **Reuse before creating** | Reviewer judgement, backed by the `jscpd` duplication gate — `Lint: Code duplication (jscpd)` in `.github/workflows/pr.yml`, threshold in `.jscpd.json`. It catches copy-paste, not all missed-reuse. |
| **Declare once** | Per list, not globally: a copy is only caught where a guard or generation check exists for it (`assignmentTypes.guard.test.js`, `npm run ontology:check`, the release-key environment guard). Everywhere else it is reviewer judgement: a PR that makes the same edit in several files gets asked why. [#1695](https://github.com/Fortigi/IdentityAtlas/issues/1695) (vocabularies) and [#1696](https://github.com/Fortigi/IdentityAtlas/issues/1696) (mutation scopes) add checks for the biggest existing copies. |
| **Fix at the source, not the surface** | Reviewer only — no automated gate. Call out in the PR when you took a surface fix and why. |
| **Architecture fit** | Reviewer/architect judgement per `docs/architecture/decision-principles.md` — no automated gate. The 🟢/🟡 confidence labels are the only signal of how settled an answer is. |
| **Coverage never down** | Hard gate — two committed ratchets, both enforced by the `Unit Tests: Vitest (API)` / `Unit Tests: Vitest (UI)` PR Checks jobs (`npm run test:coverage`): the **aggregate** floor (Vitest thresholds in `app/api/vitest.config.js` + `app/ui/vite.config.js`) and a **per-file** floor (`tools/coverage/ratchet.py` + `.ci/coverage-baseline.json`, only ratchets up) so one file can't quietly shed coverage while another rises. A drop below either floor fails the PR. Changed-line coverage (80% of a PR's changed lines) is reported by the `Diff coverage (advisory)` job in PR Checks (it reuses the suites' lcov rather than re-running them), which is **advisory, not blocking** — it is not aggregated into `CI Passed` and no ruleset requires it, because pure-JSX page shells still produce expected reds ([#725](https://github.com/Fortigi/IdentityAtlas/issues/725)). Treat a red there as a question to answer, not a gate to pass. |
| **Keep files small (>1000 must split)** | Hard gate — the file-length ratchet: `.github/workflows/filesize.yml` + `tools/filesize/ratchet.py` + `.ci/filesize-baseline.json`. Grandfathered files may only shrink; a new/crossing-the-ceiling oversized file fails. |
| **Paint from the design tokens** | Hard gate, two halves: the `local/no-raw-palette` ESLint rule (new and already-clean files under `app/ui/src/`) and the raw-palette ratchet (`tools/palette/ratchet.py` + `.ci/ui-palette-baseline.json`), which covers **both** `app/ui/src/**` and `tools/crawlers/**` per file. Raw Tailwind palette classes (`bg-blue-600`, `bg-white`) and one-off colour/font-size/spacing arbitrary values (`text-[11px]`, `p-[3px]`) are the two things counted; the baseline matches exactly, so it cannot grow *or* go stale. See [`docs/contributing/style-guide.md`](docs/contributing/style-guide.md) § Enforcement. |

| **Build a control from the shared set** | Hard gate, two halves (#2016): the `local/no-handrolled-controls` ESLint rule (new and already-clean files under `app/ui/src/`) and the controls ratchet (`tools/palette/controls_ratchet.py` + `.ci/ui-controls-baseline.json`), which covers **both** `app/ui/src/**` and `tools/crawlers/**` per file, with the same exact-match, shrink-only semantics as the palette one. A native `<button>` / `<input>` / `<select>` / `<textarea>` carrying its own skin in `className` fails and is pointed at `<Button>` / `<Checkbox>` / `<Radio>` / `<Select>` / `<Field>`; the same element with `className={buttonClass(…)}` / `inputClass(…)` passes, and a layout-only one (`className="w-full"`) is never flagged. |

**Related gate — per-function complexity ratchet:** `.github/workflows/complexity.yml` + `tools/complexity/ratchet.py`, with baselines in `.ci/complexity-baseline.json` (cyclomatic) and `.ci/cognitive-baseline.json` (cognitive). No unit may exceed its grandfathered baseline, and new/touched units must stay under the per-language threshold. Both baselines only ratchet down.

## Project Overview

Identity Atlas is a Docker-deployed application that pulls authorization data from Microsoft Graph (and other systems via CSV) into a **PostgreSQL** database, then surfaces it through a React role-mining UI. The worker container ships PowerShell crawler scripts; all persistence flows through the Node.js API.

**Key Information:**
- **Languages:** PowerShell (crawlers), JavaScript (Node API + React UI), SQL (postgres migrations)
- **Stack:** PostgreSQL 16 + Node.js API (port 3001) + PowerShell worker — all in Docker
- **Author:** IdentityAtlas — https://github.com/Fortigi/IdentityAtlas
- **Current Version:** 6.x.yyyyMMdd.HHmm (auto-bumped by `bump-version.yml` on every PR merge to `main`; `Major` follows the newest release tag)

**Subdirectory coding guides (loaded contextually):**
- `Functions/CLAUDE.md` — PowerShell SDK conventions (style, naming, Graph API patterns) — note: folder paths inside are v4-era; conventions still apply
- `tools/crawlers/CLAUDE.md` — Crawler dev quick-reference (rules, key files, tests); authoring guide in `docs/sync/building-a-crawler.md`, architecture in `docs/architecture/crawler-architecture.md`
- `app/api/CLAUDE.md` — Node.js API conventions, testing, migrations
- `app/ui/CLAUDE.md` — React/UI conventions, dark mode, shared utilities

**Architecture docs:** `docs/architecture/` contains postgres-migration, context-redesign, entity-detail-pages, llm-and-risk-scoring, docker-setup, csv-import-schema.

---

## Branching & Versioning Strategy

> **These are hard rules. Always follow them exactly.**

### Branch Model

| Branch | Purpose | PR required? | Approval required? |
|--------|---------|-------------|-------------------|
| `main` | Integration trunk. Never commit directly. Merges push `:edge` Docker tag. | Yes | Yes (at least 1) |
| `feature/<name>` | All feature work. Created from `main`. Merged back to `main` via PR. | Yes (to `main`) | No |
| `bugfixes/<name>` | Bug fixes. Branch from `main`. To bring a merged fix to the stable line, branch from `release/X.Y` and `cherry-pick -x` it. | Yes (to `main`, or to `release/X.Y`) | No |
| `release/X.Y` | The **one** maintained stable line (newest stable minor). Created by Cut Release at `vX.Y.0`; Dependabot updates it weekly; the weekly stable route releases it. | Yes | No (CI must pass) |

**Rules:**
- `feature/` branches must be branched off `main`.
- `bugfixes/` branches branch from `main`. A fix the stable line needs too is merged to `main` first, then brought over in a PR into `release/X.Y` holding one `git cherry-pick -x <main commit>`.
- **Main first — nothing is released that is not on `main`,** with exactly one exception: Dependabot's own dependency updates merged into `release/X.Y` (they cannot be cherry-picked onto its drifted lockfiles). Cut Release / Cut Beta / Cut Hotfix enforce both (`tools/release/Assert-ReleaseFromMain.ps1`: the exception only admits Dependabot-authored, GitHub-merged commits on that line that change nothing but dependency versions) and refuse to tag anything else.
- **Only the newest stable minor is maintained.** When `X.Y.0` is released, the previous line gets nothing more; 5.x has ended.
- All merges go through a Pull Request — no direct pushes to `main` ever.
- Branch names: `feature/<short-descriptive-name>` or `bugfixes/<short-descriptive-name>` (lowercase, hyphens).
- When starting work, always create a new branch. Never work directly on `main`.
- **One issue per branch.** Each branch must fix exactly one issue or implement exactly one feature.

### Version Number Scheme

| Context | Version format | Example | Docker tag pushed |
|---------|---------------|---------|-------------------|
| `main` dev builds | `Major.Minor.yyyyMMdd.HHmm` | `5.3.20260419.1430` | `:edge` |
| Betas of the next minor | `Major.Minor.0-beta.N` | `6.2.0-beta.1` | `:beta` |
| Patch betas of the release line | `Major.Minor.Patch-beta.N` | `6.1.2-beta.1` | its own tag only (never `:beta`) |
| Release tags (`v*`) | `Major.Minor.Patch.0` | `5.2.1.0` | `:latest` |
| `feature/*` / `bugfixes/*` | — | — | Nobody |

**Who updates versions:**

| Context | Who updates it | When |
|---------|---------------|------|
| `main` dev builds | `bump-version.yml` (automated) | Every PR merge — increments `Minor`, updates timestamp. `Major` follows the highest `vX.Y.Z` tag (Minor restarts when it moves), so cutting `v7.0.0` puts `main` on `7.x` |
| Pre-release tags | `cut-beta.yml` (automated) | Weekly (Tuesday): a beta of `main` when it got Dependabot updates of shipped code, a patch beta of `release/X.Y` when that moved. Or by hand (Actions → Cut Beta) |
| Release tags | `cut-hotfix.yml` / `cut-release.yml` (automated) | Patch releases: the weekly stable route, once the patch beta passed the release test. A new minor `X.Y.0`: by hand, Actions → Cut Release |
| `feature/*` / `bugfixes/*` | **Nobody** | Never touch `setup/IdentityAtlas.psd1` on a branch |

### Changelog Fragments

Every feature/bugfixes branch must add a fragment file under `changes/`. **Never edit `CHANGES.md` directly.**

- **Filename:** `changes/<descriptive-name>.md` — use the branch name or a short slug. One file per branch is typical.
- **Content:** Bullet points only. User-facing language. No implementation details.

**Fragment format:**
```markdown
- <Functional description of change 1>
- <Functional description of change 2>
```

**Rules:**
- Write in user-facing language ("Added X", "Fixed Y", "Improved Z").
- Do not describe internal refactors unless they affect observable behavior.
- Add a bullet immediately after each meaningful change — don't batch them up at the end.

---

## Data Model

### Universal Data Model (v3.1)

The data model supports importing authorization data from any system. Resources, ResourceAssignments, and ResourceRelationships are also used for governance data (business roles, governed assignments, resource grants).

```
                                    ┌──────────┐
                                    │ Systems  │
                                    └────┬─────┘
                         ┌───────────────┼───────────────┐
                         │               │               │
                    ┌────▼────┐    ┌─────▼─────┐   ┌─────▼─────┐
                    │Resources│    │Principals │   │ Contexts  │
                    └────┬────┘    └─────┬─────┘   └───────────┘
                         │               │               ▲
                    ┌────▼────────┐      │        ContextMembers
                    │Resource     │◄─────┘         ┌─────┴─────┐
                    │Assignments  │  principalId   │Identities │
                    └─────────────┘                └─────┬─────┘
                         │                         ┌─────▼──────┐
                    ┌────▼────────┐                │Identity    │
                    │Resource     │                │Members     │
                    │Relationships│                └────────────┘
                    └─────────────┘
```

**Tables:**
- **Systems** — Connected authorization sources (EntraID, SharePoint, AzureRM, DevOps, etc.). A system that grants access to accounts sourced elsewhere points at that directory with `directorySystemId` (Azure RM → Entra ID). It may then *reference* the directory's Principals/Resources but never take ownership of them — the ingest enforces that, which is what stops two crawlers writing one objectId from overwriting each other. Auto-linked on `tenantId`; see `docs/sync/building-a-crawler.md` → "When your source reads a directory you don't own"
- **Resources** — Any permission-granting resource (groups, roles, app roles, sites) **and** business roles (`resourceType='BusinessRole'`) with `extendedAttributes` JSON
- **ResourceAssignments** — Who has access to what (`resourceId` + `principalId` or `identityId` + `assignmentType` ∈ {`Direct`, `Indirect`, `Eligible`}). Governance-driven assignments carry `governed=true`
- **ResourceRelationships** — Resource-to-resource links (see "Relationship types in use" below). Business role resource grants use `relationshipType='Contains'`
- **Principals** — Accounts from any system with `principalType` (`User`, `ServicePrincipal`, `ManagedIdentity`, `WorkloadIdentity`, `AIAgent`, `ExternalUser`, `SharedMailbox`, `MachineAccount`) and `extendedAttributes` JSON
- **PrincipalRelationships** — Account-to-account links with `relationshipType` ∈ {`Owner`, `Sponsor`, `SyncedFrom`}: `relatedPrincipalId` is the owner or sponsor of `principalId`, or the account it was provisioned from
- **Contexts** / **ContextMembers** — Groupings of identities, principals, resources or systems (see "Contexts" below)
- **Identities** — Real persons aggregated from multiple accounts (account correlation)
- **IdentityMembers** — Links identities to their principals across systems

**Resource types in use:**

| `resourceType` | Source | What it represents |
|---|---|---|
| `Group` | Entra crawler | Security / Microsoft 365 group |
| `EntraDirectoryRole` | `SyncDirectoryRoles` phase | One resource per Entra directory role (`id` = roleDefinitionId). `extendedAttributes` holds the role's granular `allowedResourceActions`, `isBuiltIn`, and `templateId`. Assigned to principals via `Direct` (active) or `Eligible` (PIM-eligible) |
| `BusinessRole` | Governance sync (Entra access packages, Omada business roles) | Wraps groups via `relationshipType='Contains'`; flagged `governanceResource=true`; assigned to users via a `Direct` membership flagged `governed=true` |
| `Application` | OAuth2 / AppRoles phases | Enterprise application (service principal). Doesn't grant access by itself — it's the parent of AppRole / DelegatedPermission children |
| `AppRole` | `SyncAppRoles` phase | One synthetic resource per (Application, appRoleId). Parent app linked via `relationshipType='HasAppRole'`. Assigned to users via `Direct` (direct) or `Indirect` (expanded from a group's role) |
| `DelegatedPermission` | `SyncOAuth2Grants` phase | One synthetic resource per (clientSP, targetApiSP, scope). Parent app linked via `relationshipType='DelegatesScope'`. Assigned to users via `Direct` |
| `ApplicationPermission` | `SyncAppPermissions` phase | One synthetic resource per (clientSP, targetApiSP, appRole) — the app-only (admin-consented) permission an SP holds on another API (e.g. `Mail.Read` on Microsoft Graph). The app-only sibling of `DelegatedPermission`. Parent client app linked via `relationshipType='HasApplicationPermission'`. Held by the SP itself via a `Direct` assignment whose `principalType` is the holder's class (`ServicePrincipal` / `ManagedIdentity` / `AIAgent`) — this is how a managed identity's or AI agent's tenant-wide API access shows up |
| `ServicePrincipalOwnership` | `SyncAppOwners` phase | Owners of an enterprise-app service principal. One resource per owned app, named after the app, linked to its `Application` via `relationshipType='HasAppOwnership'`. Each owner is a `Direct` assignment |
| `ApplicationOwnership` | `SyncAppOwners` phase | Owners of an app registration — they can add a credential and authenticate *as* the app. Matched to the app's SP by `appId` and linked via `HasAppOwnership`. Each owner is a `Direct` assignment |
| `GroupOwnership` | `SyncAssignments` phase | Owners of a group. One resource per owned group, named after the group, linked to it via `relationshipType='HasOwnership'`. Each owner is a `Direct` assignment |
| `ResourceOwnership` | SQL connector | Owners of a resource loaded by the SQL connector, linked via `HasOwnership`; the owned resource's type is in `extendedAttributes.ownedResourceType` |
| `AppRegistration` | `SyncAppRegistrations` phase | One per app registration (`id` = application object id; `appId` in `extendedAttributes` joins it to its service principal). Grants nothing and has no assignments — it carries the app's security set-up: credential metadata (never values), `isFallbackPublicClient`, redirect URIs, implicit grant, `requiredResourceAccess`, federated credentials |

**Assignment types in use:**

`Direct`, `Indirect`, `Eligible` — the three universal "how does this user have it" values, and the **only** accepted ones (ingest rejects anything else; `app/api/src/ingest/assignmentTypes.guard.test.js` statically scans the crawlers so a retired type can't be reintroduced). Everything that used to be its own assignmentType is now modelled differently:
- **Ownership** → a `Direct` membership on a `GroupOwnership` resource (named after the owned group), not an `Owner` type.
- **Governance** → the `governed` boolean flag on the assignment (the business role / access package itself is flagged `governanceResource`), not a `Governed` type.
- **Source-attribute detail** (former `OAuth2Grant`, `AppRole`, `AppRoleViaGroup`, `DirectoryRole`, `DirectoryRoleEligible`) → collapse to `Direct`/`Indirect`/`Eligible`, with `resourceType` carrying the source detail.

**Assignment origin:** *where* a grant came from is separate from *how* it is held. The optional `origin` column is one of `Automatic` (a rule or birthright policy), `Requested` (requested and approved) or `Discovered` (the source found it on the target system); empty means the source does not say. The source's own word sits beside it in `originDetail`. Neither is part of the assignment's key or reconcile scope.

See [`docs/architecture/matrix.md`](docs/architecture/matrix.md) for the badge-display rules.

**Relationship types in use:** `Contains` (BusinessRole → group), `HasAppRole` (Application → AppRole), `DelegatesScope` (Application → DelegatedPermission), `HasApplicationPermission` (Application → ApplicationPermission), `HasOwnership` (group → GroupOwnership, SQL-connector resource → ResourceOwnership), `HasAppOwnership` (Application → Application/ServicePrincipal ownership), `GrantsAccessTo` (holding the parent implies access to the child; emitted by the CSV and SQL connectors and the demo dataset, no built-in crawler), `SyncedFrom` (the child is a copy of the parent group in another system, made by provisioning: a ServiceNow group from its Entra ID group; stated by the target system's crawler on an exact anchor). All live in `ResourceRelationships`; account-to-account `Owner` / `Sponsor` / `SyncedFrom` links live in `PrincipalRelationships`.

**Core + JSON pattern:** Frequently-queried attributes are real SQL columns; system-specific attributes live in `extendedAttributes` JSON.

**Core ontology:** `ontology/core.ttl` (OWL/Turtle, namespace `https://identityatlas.io/ontology#`) is the formal description of all of the above — every core table, column, type value and relationship type. A change to the model (new column, relationship type, principal type, closed value list, ingest entity) must update it in the same PR: `npm run ontology:check` (app/api, also in CI) fails otherwise. The generated docs (`docs/reference/core-model.md`, the `BEGIN GENERATED` regions) are regenerated on `main` after merge by `generated-docs.yml` — `npm run ontology:generate` previews them, but do not commit its output. See [`docs/contributing/maintaining-the-ontology.md`](docs/contributing/maintaining-the-ontology.md).

**Backward compatibility:** Account and resource data lives in the universal `Principals` and `Resources` tables. The pre-v3.1 `GraphUsers` / `GraphGroups` tables are **gone from the schema** (never created by the v5 migrations) — there is no runtime fallback to them.

### Contexts (v6, April 2026)

Contexts are a unified data surface. Single `Contexts` table with three variants (synced / generated / manual) and four target types (Identity / Resource / Principal / System). Membership lives in `ContextMembers`.

Legacy tables — `OrgUnits`, `GraphResourceClusters`, `GraphResourceClusterMembers`, `Identities.contextId`, `GraphTags`, `GraphTagAssignments` — are gone. Tags are now `contextType='Tag'` manual Contexts (with backward-compat `GraphTags` / `GraphTagAssignments` views). Clustering, org-chart (manager-hierarchy) derivation, departments, AD OUs and the other derived trees are context-algorithm plugins (14, in `app/api/src/contexts/plugins/registry.js`) that register at startup and emit generated Contexts. Contexts carry no manager, `department` or `memberCount` columns — a manager-hierarchy node records its manager only as its `externalId`.

See `docs/architecture/context-redesign.md` for the design.

### Governance Model (v3.1 — Unified)

Business roles, certifications, and access policies from any IGA platform. Business roles and their assignments/resource grants are stored in the shared Resources, ResourceAssignments, and ResourceRelationships tables.

**Governance-specific tables:** AssignmentPolicies, AssignmentRequests, CertificationDecisions, and the CertificationCampaigns (one run of an access review) and CertificationReviewers (who it asked, and who the request went on to) a decision belongs to. A decision's `decision` is one of `Approve`, `Deny`, `DontKnow`, `NotReviewed` for every source (the crawler translates; the source's own word sits beside it in `decisionDetail`, and ingest rejects anything else). A **catalog** (Entra access package catalog) is not a table: it is a synced context of the `Catalog` template whose members are its business roles (migration 117 dropped `GovernanceCatalogs` and `Resources.catalogId`).

**IGA platform mapping:**

| Table | Column Filter | Entra ID | Omada | SailPoint |
|-------|---------------|----------|-------|-----------|
| Contexts | `contextCategory='Catalog'` | Catalog | — | Source |
| Resources | `resourceType='BusinessRole'` | Access Package | Business Role | Access Profile |
| ResourceRelationships | `relationshipType='Contains'` | Resource Role Scopes | Role Entitlements | Entitlements |
| ResourceAssignments | `governed=true` | AP Assignment | Role Assignment | Access Request Result |
| AssignmentPolicies | — | AP Assignment Policy | Assignment Policy | Access Request Config |
| AssignmentRequests | — | AP Assignment Request | — | Access Request |
| CertificationDecisions | — | AP Access Review | CRA | Certification |
| CertificationCampaigns | — | Access Review Instance | Survey | Certification Group / Campaign |
| CertificationReviewers | — | Contacted reviewer | Survey assignee | Certifier |

---


## Repository Setup (One-Time)

### GitHub Actions Secrets

The version/release workflows (`bump-version.yml`, `cut-release.yml`, `cut-hotfix.yml`)
authenticate as a **GitHub App** — `actions/create-github-app-token` mints a
short-lived installation token that pushes tags and commits to `main` (a PAT is
no longer used).

| Secret | Purpose |
|--------|---------|
| `BOT_APP_ID` | Client ID of the GitHub App used to mint the installation token. |
| `BOT_PRIVATE_KEY` | Private key (PEM) for that GitHub App. An **environment** secret of `release-automation` (main and `release/*` only), never a repository secret: every job that reads it must declare `environment: release-automation` (`app/api/src/releaseKeyEnvironment.guard.test.js` enforces this). |

### Branch Protection

Branch protection for `main` is configured via a GitHub **repository ruleset**
(Settings → Rules → Rulesets) — there is no setup script. The ruleset requires a
pull request with at least 1 approval before merging to `main`. Manage it in the
GitHub UI.

---

## Development Workflow

### Starting New Work

**Feature (not yet released):**
```bash
git checkout main && git pull
git checkout -b feature/<name>
```

**Pre-release bugfix:**
```bash
git checkout main && git pull
git checkout -b bugfixes/<name>
```

**Fix for the stable line (bug in a released version):**
```bash
# 1. Fix it on main first: bugfixes/<name> from main → PR → approval → merge
# 2. Then branch from the release line and cherry-pick the MERGED commit with -x
git checkout -b bugfixes/<name>-on-6.1 origin/release/6.1
git cherry-pick -x <merged commit on main>
git push origin bugfixes/<name>-on-6.1
gh pr create --base release/6.1        # ONE cherry-pick per PR; CI must pass, no approval needed
# 3. Nothing else: the weekly stable route releases release/6.1 as 6.1.(Z+1)
```

### Making Changes

1. **Create/Edit** the relevant files
2. **Test locally** against the running Docker stack
3. **Add bullets to `changes/<branch-name>.md`** (create if it doesn't exist — do NOT edit `CHANGES.md`)
4. **Commit** with descriptive messages

> **Do NOT flip audit/assessment status rows on a branch.** The remediation-tracking tables in `docs/ux/assessment.md` and `docs/security/maintenance-audit-2026-06.md` (per-finding status + the summary roll-up counts) are **reconciled in a single pass on `main`** after PRs merge — never edited on a feature/bugfix branch. Every branch would otherwise touch the same rows and roll-up table while `main` moves on, which reliably produces a merge conflict there (we hand-resolved a dozen of these). Your PR fixes the finding in code + tests + a `changes/` fragment and links the issue with a plain `Closes #N`; the status cell gets flipped later, in the batch reconciliation. Same rule for `CHANGES.md` and `setup/IdentityAtlas.psd1` — automation owns those.

### Stacked PRs (preferred workflow)

Break features into a stack of small, focused PRs. Each step gets its own branch targeting the previous branch in the stack.

```bash
# First slice — targets main
git checkout main && git pull
git checkout -b feature/foo-step-1
gh pr create --base main --title "step 1: ..."

# Second slice — stacked on top of step 1
git checkout -b feature/foo-step-2
gh pr create --base feature/foo-step-1 --title "step 2: ..."
```

When a bottom PR merges, retarget the next one: `gh pr edit <number> --base main`.

### Merging to Main

1. Open PR from `feature/<name>` or `bugfixes/<name>` into `main`
2. Use the fragment content from `changes/<branch-name>.md` as the PR description
3. Requires 1 approval — then add it to the **merge queue** (`gh pr merge --squash --auto`, or "Merge when ready"). The queue re-runs PR Checks against the current `main` before it lands, because a PR's own green run can be weeks old. Integration tests are not re-run in the queue. See `docs/architecture/ci-scope-testing.md` → "Merge queue"
4. After merge: `bump-version.yml` increments Minor + timestamp; `docker-publish.yml` pushes `:edge`

### Release policy (Nov 2026)

- `Major.Minor` = features built and tested together (6.1 ≠ 6.2). The last digit counts dependency updates since `X.Y.0`; at most one new stable a week.
- **Every Dependabot update ships, once a week** (Tuesday), security or not: no labels, no triage. Something that cannot wait a week: run Release weekly by hand.
- **Only the newest stable minor is maintained**; no major library upgrades on it (they come with the next minor).
- **Test what changed**: Docker upgrade + backup/restore, fresh install, sign-in and portable for every release; Azure only for the first beta of a minor and when the Azure templates changed.

Details, the weekly routes, failure handling and the one-time setup: [`docs/contributing/release-process.md`](docs/contributing/release-process.md).

### What happens each week (`release-weekly.yml`, Tuesday 02:07 UTC)

- **Stable route:** `release/X.Y` moved since `vX.Y.Z` → `vX.Y.(Z+1)-beta.N` → release test → `vX.Y.(Z+1)` on `:latest`, same commit, only if green.
- **Beta route:** `main` got Dependabot updates of shipped code → `vX.(Y+1).0-beta.N` on `:beta` → release test. No promotion.
- A failure publishes nothing further and opens one issue per route. A manual run is a dry run unless unticked; do not untick it to "try it out".

### Cutting a Release (a new minor, by hand)

1. Pick the `X.Y.0-beta.N` you are promoting and make sure it passed a **full** release test, Azure included (the first beta of a minor always does; otherwise run Release weekly by hand with that tag as `candidate`)
2. **Actions → Cut Release → Run workflow**, version `X.Y.0`, ref = that beta tag
3. The workflow tags it (it must be on `main`), `docker-publish.yml` pushes `:latest` + `:X.Y.0.0`, and it creates `release/X.Y` and opens a PR that points Dependabot's release-line entries at it. **Merge that PR the same day.** The previous line then stops.

Patch releases are never cut by hand: bring a fix to `release/X.Y` (see "Fix for the stable line" above) and the weekly stable route releases it.

---

## User Workflow (Getting Started)

```bash
curl -O https://raw.githubusercontent.com/Fortigi/IdentityAtlas/main/docker-compose.prod.yml
# The prod compose refuses to start without POSTGRES_PASSWORD — generate one once
[ -f .env ] || echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" > .env
docker compose -f docker-compose.prod.yml up -d --pull always
# Open http://localhost:3001 → Admin → Crawlers → Add Crawler
```

The same commands appear in `README.md`, `site/index.html`, `docs/quickstart.md` and `docs/architecture/docker-setup.md`; `app/api/src/docs/installPath.guard.test.js` fails when one of them stops setting the password. Change them together.
