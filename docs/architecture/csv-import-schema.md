# CSV Import Schema

## Design principle

Identity Atlas defines **one canonical CSV schema** per entity type. Column names, types, and relationships are fixed and documented. Identity Atlas owns the target schema; the user owns how their source reaches it.

A source whose columns are named differently reaches it one of two ways:

1. **An explicit, admin-configured mapping in the crawler config — no guessing.** Upload the export as it is, pick each file's object type in the wizard, and map its columns onto the schema per schema field. The mapping (and each file's delimiter) is stored in `CrawlerConfigs.config` and applied by the crawler at read time on **every** run; the uploaded files are never rewritten. Nothing is inferred that the admin cannot see: the wizard detects each file's delimiter and shows what it chose, and the crawler itself detects nothing at all — it applies only stored values, and fails the job by name when a stored mapping no longer fits its file. There are no built-in aliases and no fuzzy column matching.
2. **A pre-import transform script**, as before — the right tool when the source needs more than a column rename (splitting rows, resolving references, deriving values). See "Using the Omada transform" below; `tools/csv-templates/transforms/omada-to-identityatlas.ps1` remains fully supported.

Files already in the canonical schema bypass mapping entirely and load exactly as they always have.

### CSV files and their schemas

Every file is **semicolon-delimited, UTF-8 with BOM** (matching the de facto standard for European CSV exports). The delimiter is configurable per crawler config, and **per file**: the wizard detects each uploaded file's delimiter (candidates `,` `;` tab — most columns wins; a tie, including a single-column file, keeps the config-level value), shows what it detected, and lets you override it. Pipe stays manually selectable and is never auto-detected. A file the config says nothing about is read with the config-level delimiter, so existing configs need no migration.

All files are **optional** — import only what your source system has. The minimum viable import is: `Resources.csv` + `Users.csv` + `Assignments.csv`. Everything else adds depth.

#### 1. `Systems.csv` (optional)

Defines the authorization systems. If omitted, all data is scoped to the single system defined in Step 1 of the wizard.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ExternalId` | string | yes | Unique identifier in the source (used as dedup key) |
| `DisplayName` | string | yes | Human-readable name (e.g. "SAP ERP", "Active Directory") |
| `SystemType` | string | no | Grouping label (e.g. "SAP", "AD", "ServiceNow"). Defaults to the wizard's System Type if omitted |
| `Description` | string | no | Free text |

Extra columns are stored in `extendedAttributes` JSON.

#### 2. `Resources.csv` (required)

Permissions, roles, groups, apps — anything a user can be assigned to.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ExternalId` | string | yes | Unique identifier in the source system |
| `DisplayName` | string | yes | Human-readable name |
| `ResourceType` | string | no | Classification: `Group`, `SAPRole`, `BusinessRole`, `ApplicationRole`, etc. Free-form; `BusinessRole` has special treatment (shown on the Business Roles page) |
| `Description` | string | no | Free text |
| `SystemName` | string | no | Must match a `DisplayName` from `Systems.csv` or the wizard's system name. Omit when all resources belong to the same system |
| `Enabled` | bool | no | `true`/`false`. Default: `true` |

Extra columns → `extendedAttributes`.

#### 3. `Users.csv` (required)

People, service accounts, bots — anything that can hold permissions.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ExternalId` | string | yes | Unique identifier (employee number, sAMAccountName, etc.) |
| `DisplayName` | string | yes | Full name |
| `Email` | string | no | Primary email / UPN |
| `EmployeeId` | string | no | HR employee number. The same number as `Identities.csv → EmployeeId`: it is Account Linking's strongest signal, so supplying it here is what lets an account be correlated to its person automatically |
| `GivenName` | string | no | First name. Used by Account Linking's name signals |
| `Surname` | string | no | Last name. Used by Account Linking's name signals |
| `PrincipalType` | string | no | One of: `User`, `ServicePrincipal`, `ManagedIdentity`, `WorkloadIdentity`, `AIAgent`, `ExternalUser`, `SharedMailbox`, `MachineAccount`. Any other value falls back to `User`. Default: `User` |
| `JobTitle` | string | no | |
| `Department` | string | no | Stored on the account; the `department-from-principal` context plugin can turn it into `Department` contexts |
| `ManagerExternalId` | string | no | The `ExternalId` of another row in this file — the person's manager. Feeds the org chart, the manager-hierarchy contexts and the "reports to" filters. Order does not matter: the manager may appear anywhere in the file, or have been imported earlier. A row naming itself is ignored, and a manager that is not in the file (and not already imported) leaves the field empty and is counted in the job's warnings rather than stored as a link to nobody |
| `SystemName` | string | no | Like Resources — links to a system. Omit for single-system imports |
| `Enabled` | bool | no | `true`/`false`. Default: `true` |

Extra columns → `extendedAttributes`.

#### 4. `Assignments.csv` (required)

Who has access to what.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ResourceExternalId` | string | yes | Must match an `ExternalId` from `Resources.csv` |
| `UserExternalId` | string | yes | Must match an `ExternalId` from `Users.csv` |
| `AssignmentType` | string | no | `Direct` (default), `Indirect` or `Eligible` — ingest rejects any other value. Assignments to `BusinessRole` resources are flagged `governed` automatically after the import |
| `SystemName` | string | no | Scopes the assignment. Omit for single-system |

Extra columns are **not** kept for this file (named in the job log instead): at tens of millions of rows an attribute per assignment costs more than it is worth.

#### 5. `ResourceRelationships.csv` (optional)

Parent–child links between resources (role nesting, group membership, business-role contains permission).

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ParentExternalId` | string | yes | ExternalId of the parent resource |
| `ChildExternalId` | string | yes | ExternalId of the child resource |
| `RelationshipType` | string | no | `Contains` (default) or `GrantsAccessTo` — see below. Any other value is rejected by the ingest |
| `SystemName` | string | no | The system both ends of the row belong to. For `GrantsAccessTo` it also decides whose members are inherited — see below |

**`GrantsAccessTo` means inherited access, and the import expands it.** Holding the
**parent** grants the **child**, so everyone who holds the parent — directly, or by
inheritance further up — is loaded as an `Indirect` member of the child, at any
depth. Use it for nested groups (and anything shaped like them: LDAP groups, SAP
composite roles).

For an Active Directory export, that means **parent = the member group, child = the
containing group**: `DEPT-IT` being a member of `APP-FINANCE` is the row
`ParentExternalId=DEPT-IT; ChildExternalId=APP-FINANCE; RelationshipType=GrantsAccessTo`,
and everyone in `DEPT-IT` then shows on `APP-FINANCE` with the `I` badge, exactly as
with an Entra ID import.

Details worth knowing:

- Only `Direct` holders propagate. An `Eligible` (PIM-style) assignment is not active
  access and is not inherited, and an `Indirect` row you supplied yourself never seeds
  another hop.
- Someone who holds the child both directly and through the parent keeps **one** row,
  the `Direct` one — it is the stronger statement.
- Cycles (A grants B grants A) and diamonds terminate and are never double-counted.
- **Nesting is expanded per system.** One import can feed several systems, and nothing
  stops two of them using the same `ExternalId`, so a `GrantsAccessTo` row only links
  resources of its own `SystemName` and only inherits members from the `Assignments.csv`
  rows of that same system. If an import covers more than one system, give the nesting
  row and the memberships it should carry the **same** `SystemName` — mismatched, they
  inherit nothing, and the job log says so (`N resource(s) are nested in one system but
  hold their Direct members in another`).
- The inherited rows are re-computed on every import and reconciled like any other
  assignment: drop the nesting row from the file and the inherited rows go with it.
  `Indirect` rows listed in your own `Assignments.csv` are kept for as long as the file lists them,
  and removed like any other row once it no longer does.
- **`Contains` is never expanded.** It also means a business role's resource grants
  (see the governance model), and `ResourceType` is free text, so the two uses cannot
  be told apart — use `GrantsAccessTo` for nesting.

#### 6. `Contexts.csv` (optional)

Organisational units, departments, cost centres. Every row becomes a `synced` context. If omitted, no synced contexts are created; run the `department-from-principal` context plugin to derive department contexts from `Users.csv → Department` instead.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ExternalId` | string | yes | |
| `DisplayName` | string | yes | |
| `ContextType` | string | no | Free text, e.g. `OrgUnit` (default), `Department`, `CostCenter`, `Division`, `Team` |
| `TargetType` | string | no | What the context groups: `Identity` (default), `Principal`, `Resource` or `System`. A child should have the same `TargetType` as its parent |
| `Description` | string | no | |
| `ParentExternalId` | string | no | For hierarchical org structures |
| `OwnerUserId` | string | no | Owner of the grouping (free text) |
| `SystemName` | string | no | |

#### 6b. `ContextMembers.csv` (optional)

Explicit membership of a context. Synced as one set; `SystemName` is ignored (see below).

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ContextExternalId` | string | yes | Must match an `ExternalId` from `Contexts.csv` |
| `MemberExternalId` | string | yes | ExternalId of the member |
| `MemberType` | string | yes | `Identity`, `Principal`, `Resource` or `System` — the context's `TargetType` |

#### 7. `Identities.csv` (optional)

Real persons (as opposed to accounts). Used when one person has multiple accounts across systems.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ExternalId` | string | yes | |
| `DisplayName` | string | yes | |
| `Email` | string | no | |
| `EmployeeId` | string | no | HR employee number |
| `Department` | string | no | |
| `JobTitle` | string | no | |

#### 8. `IdentityMembers.csv` (optional)

Links identities to their accounts (principals). Required when `Identities.csv` is provided and you want to show which accounts belong to which person.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `IdentityExternalId` | string | yes | Must match an `ExternalId` from `Identities.csv` |
| `UserExternalId` | string | yes | Must match an `ExternalId` from `Users.csv` |
| `AccountType` | string | no | `Primary`, `Secondary`, `Service`, `Admin` |

#### 9. `Certifications.csv` (optional)

Access review / certification decisions.

| Column | Type | Required | Description |
|--------|------|----------|-------------|
| `ExternalId` | string | yes | Unique ID of the decision |
| `ResourceExternalId` | string | no | The resource being reviewed |
| `UserDisplayName` | string | no | Who was reviewed |
| `Decision` | string | no | The outcome: `Approve`, `Deny`, `DontKnow` or `NotReviewed` (any casing; `Approved` and `Denied` are read as `Approve` and `Deny`). Any other word is kept as the decision's detail and the outcome stays empty |
| `ReviewerDisplayName` | string | no | Who made the decision |
| `ReviewedDateTime` | datetime | no | ISO 8601 |

### Key design decisions

**1. ExternalId is the dedup key, not UUID**

Every entity uses `ExternalId` as its natural key. Identity Atlas generates deterministic UUIDs from `<SystemType>-<EntityType>:<ExternalId>`. Users never need to generate or know about UUIDs. Re-importing the same file is idempotent.

**2. Cross-file references use ExternalId**

`Assignments.csv` references resources and users by their `ExternalId`, not by UUID. The normalization layer resolves these to deterministic UUIDs using the same prefix. This means:
- No pre-processing step to look up UUIDs
- Files can be generated independently
- Order of import doesn't matter (the crawler imports in the right order)

**3. SystemName is optional everywhere**

For single-system imports (the common case), omit `SystemName` from all files. Everything goes to the system defined in Step 1 of the wizard. For multi-system imports, add a `SystemName` column to any file where entities belong to different systems. Unrecognised or blank values fall back to the wizard system.

**4. BusinessRole assignment auto-classification**

When the target resource has `ResourceType = 'BusinessRole'`, the assignment is automatically flagged `governed` after the import (its `AssignmentType` stays `Direct`). This means Omada-style exports (where all assignments are "Direct") work correctly on the Business Roles page without the user having to manually tag governed assignments.

**5. Extra columns become extendedAttributes**

A column not in a file's schema is stored as JSON in the entity's `extendedAttributes` field for `Systems`, `Contexts`, `Resources`, `ResourceRelationships`, `Users`, `Identities` and `Certifications`. This means:
- Source-specific fields (Omada's `ODWBusiKey`, SAP's `AGR_NAME`, a logical application's configuration-management reference) are preserved
- The UI can show them on detail pages under "Extended Attributes"
- No schema changes needed to support new source fields

A **schema** column's name matches case-insensitively, so `department` is the `Department` column, not an extra one. An **extra** column, by contrast, keeps the spelling your header gives it, and the ingest matches a field to a real database column case-sensitively — so an extra column is stored as an extended attribute under its own name, and only an exact camelCase match (`employeeId`) would reach a real column. Don't rely on that: if a value belongs in a real column, the file needs an official schema column for it (which is why `Users.csv` has `EmployeeId`, `GivenName` and `Surname`). Blank values are not stored, and a column named like an ingest bookkeeping field (`id`, `systemId`, `extendedAttributes`, `createdAt`, `updatedAt`, `deletedAt`) is never forwarded.

Three files do **not** keep extra columns, and the job log names the ones it ignores: `Assignments.csv` (tens of millions of rows — an attribute per assignment costs more than it is worth), and `IdentityMembers.csv` / `ContextMembers.csv` (their tables have no attribute storage).

**6. Standard CSV quoting, failing loudly**

Files are parsed as RFC 4180: a quoted value may contain the delimiter, a doubled quote or a line break, so distinguished names (`"CN=x,OU=y,DC=z"`) load intact from a comma-delimited file. A row that cannot be parsed fails the import with its file and line; nothing is loaded as shifted columns, and a failed run never reconciles away existing rows.

**7. An undeclared SystemName is reported**

A `SystemName` that `Systems.csv` does not declare still loads — into the crawler's own system — but the job log warns with the row count and the unknown names, per file. `ContextMembers.csv` ignores `SystemName`: a membership belongs to its context's system, and the file is synced as one set.

**8. Nesting is expanded at import time, and each relationship type is synced on its own**

Inherited access is materialised by the crawler (step 6b of the job log), not computed when the matrix is read — the same choice the Entra ID and SCIM crawlers make, and the reason an inherited member looks and filters exactly like any other `Indirect` one. The expansion is built from `ResourceRelationships.csv`'s `GrantsAccessTo` rows plus the `Direct` rows of `Assignments.csv`, without reading either file twice, so an export with no `GrantsAccessTo` row costs nothing.

Each resource's inherited members are worked out **once**, in an order that reaches every resource after the resources that grant it, and the rows go to the ingest as they are produced. Depth therefore costs the import no more than breadth: a chain of 10,000 nested groups is one pass, not one climb of the chain per group. Only a nesting *cycle* falls back to walking, and only for the resources inside it.

`ResourceRelationships.csv` is synced as one full sync **per `RelationshipType`**, which is what lets a row dropped from the file be removed: a full sync only reconciles the type it declares. Every supported type (`Contains`, `GrantsAccessTo`) gets its sync on every import of the file, including one the import has no row of — so dropping the **last** `GrantsAccessTo` row removes it, exactly like dropping one of several. The same applies per system: each type is reconciled for every system the file's rows name.

The usual fail-safe still holds, and it is about the file rather than the type: a **missing** file means "not supplied" and never deletes anything, and so does one with no usable row (header-only, or every row missing an endpoint). To clear every relationship of a type, keep the file with at least one row in it — of any type — and re-import without the rows you want gone.

Assignments are reconciled the same way, split between the two steps that write them. `Assignments.csv` (step 6) reconciles the `Direct` and `Eligible` rows it owns, one assignment type at a time — so an `Eligible` row that vanished from the file is removed. The `Indirect` rows are reconciled by step 6b, which is the only step that may: that one assignment type has two writers in a run — the `Indirect` rows your file supplies and the ones the expansion computes — and step 6b reconciles it against the clock read before step 6 wrote its first row, so a row either of them touched survives. **Re-importing unchanged files therefore changes nothing**: inherited access is not deleted and re-created on every sync, so its history is intact and it never briefly reads as removed. Drop the nesting row (or the supplied `Indirect` row) and only the rows that genuinely went away are removed. The fail-safe is the file's again: an `Assignments.csv` that is missing, header-only or all-skipped reconciles nothing at all, including the inherited rows.

### Minimum viable imports

| Scenario | Files needed |
|----------|-------------|
| **Basic permission review** | `Resources.csv` + `Users.csv` + `Assignments.csv` |
| **With org structure** | + `Contexts.csv` + `ContextMembers.csv` for explicit membership (or just the `Department` column in `Users.csv`, turned into contexts by the `department-from-principal` plugin) |
| **Multi-system** | + `Systems.csv` + `SystemName` column in other files |
| **With identity correlation** | + `Identities.csv` + `IdentityMembers.csv` |
| **With access reviews** | + `Certifications.csv` |
| **With role hierarchy** | + `ResourceRelationships.csv` |
| **With nested groups (AD, LDAP)** | + `ResourceRelationships.csv` with `RelationshipType = GrantsAccessTo` rows |
| **Full model** | All 10 files |

### Pre-import transformation

For each source system, the user writes a small transformation script that maps their column names to the Identity Atlas schema. The schema templates and one example transform ship in the repository:

```
tools/
  crawlers/
    csv/
      schema/                    ← empty CSV files with just headers (the spec)
        Systems.csv
        Resources.csv
        Users.csv
        Assignments.csv
        ResourceRelationships.csv
        Contexts.csv
        ContextMembers.csv
        Identities.csv
        IdentityMembers.csv
        Certifications.csv
      csv-slots.json              ← label/required metadata for the schema/ files
  csv-templates/
    transforms/                  ← example transformation scripts
      omada-to-identityatlas.ps1
```

Example Omada transform (the "pre-import script"):

```powershell
# Transform Omada Identity exports → Identity Atlas CSV schema
param([string]$SourceFolder, [string]$OutputFolder)

# Systems
Import-Csv "$SourceFolder/System.csv" -Delimiter ";" |
  Select-Object @{N='ExternalId';E={$_._ID}},
                @{N='DisplayName';E={$_._DISPLAYNAME}},
                @{N='Description';E={$_.DESCRIPTION}} |
  Export-Csv "$OutputFolder/Systems.csv" -Delimiter ";" -NoTypeInformation

# Resources
Import-Csv "$SourceFolder/Permission-full-details.csv" -Delimiter ";" |
  Select-Object @{N='ExternalId';E={$_._UID}},
                @{N='DisplayName';E={$_._DISPLAYNAME}},
                @{N='ResourceType';E={$_.ROLETYPEREF_VALUE}},
                @{N='Description';E={$_.DESCRIPTION}},
                @{N='SystemName';E={$_.SYSTEMREF_VALUE}},
                @{N='Enabled';E={$_.RESOURCESTATUS_ENGLISH -eq 'Active'}} |
  Export-Csv "$OutputFolder/Resources.csv" -Delimiter ";" -NoTypeInformation

# Users
Import-Csv "$SourceFolder/Users.csv" -Delimiter ";" |
  Select-Object @{N='ExternalId';E={$_.Employee_ID}},
                @{N='DisplayName';E={$_.Employee_fullname}},
                @{N='PrincipalType';E={if($_.Employee_Type -eq 'Employee'){'User'}else{'ExternalUser'}}},
                @{N='Department';E={$_.OU_KEY}},
                @{N='JobTitle';E={$_.Job_Title}},
                @{N='ManagerExternalId';E={$_.Managers_CorperateKey}} |
  Export-Csv "$OutputFolder/Users.csv" -Delimiter ";" -NoTypeInformation

# Assignments
Import-Csv "$SourceFolder/Account-Permission.csv" -Delimiter ";" |
  Select-Object @{N='ResourceExternalId';E={$_.ResouceUID}},
                @{N='UserExternalId';E={$_.Employee_ID}} |
  Export-Csv "$OutputFolder/Assignments.csv" -Delimiter ";" -NoTypeInformation
```

A transform like this is short, easily auditable, and keeps Identity Atlas clean.

### Custom column mapping (stored in the crawler config)

Choosing **Custom mapping** as the source format in step 1 of the wizard adds a per-file section to `CrawlerConfigs.config`, keyed by uploaded file name:

```jsonc
{
  "systemName": "Active Directory",
  "systemType": "AD",
  "delimiter": ";",                 // the fallback for any file without an entry
  "sourceFormat": "custom",         // absent or "identityatlas" = today's behaviour
  "files": {
    "ad_users.csv": {
      "slot": "users",              // which schema slot this file feeds (csv-slots.json key)
      "delimiter": ",",             // this file's own delimiter
      "columns": {                  // schema field -> this file's column
        "ExternalId": "sAMAccountName",
        "DisplayName": "cn",
        "Email": "mail"
      }
    },
    "ad_memberships.tsv.csv": {
      "slot": "assignments",
      "delimiter": "\t",
      "columns": { "ResourceExternalId": "group", "UserExternalId": "members" },
      "split": { "field": "UserExternalId", "delimiter": ";" }
    }
  }
}
```

Rules, all enforced by the crawler:

- **`slot` is what makes a non-canonical filename readable.** Every phase asks for its schema slot; without an entry it falls back to the canonical file name (`Users.csv`, …), which is why a config saved before this feature existed behaves identically. Two files claiming one slot fails the job naming both.
- **Unmapped source columns** are kept as `extendedAttributes` under their **source** names, exactly as extra columns always were. For Assignments / IdentityMembers / ContextMembers — the three files that deliberately don't keep extras — they are named in the job log instead.
- **`split`** turns a multi-value cell into one row per value (`user1;user2;user3` → three assignments). Offered on the **Assignments** slot only, on exactly one of `ResourceExternalId` / `UserExternalId`; empty segments are skipped and every value is trimmed. More than one split per file fails the job naming the file — a cartesian product is never produced silently.
- **A mapping that no longer fits its file fails the job**, naming the file and the missing column, rather than quietly importing without that field. A configured file that is absent from the folder is named in a warning and the run continues under the usual optional/required rules.
- Re-mapping an existing crawler reads each uploaded file's header from `GET /api/admin/crawler-configs/:configId/files/:filename/header` (first line, bounded read) — including files copied straight into the server folder.

### Implementation details

| Component | What it does |
|-----------|-------------|
| **CSV crawler** (`tools/crawlers/csv/Start-CSVCrawler.ps1`) | Reads the schema column names. `Assert-Columns` validates required columns upfront with clear error messages — on the **post-mapping** header, so a mapped file is checked for what it actually supplies. No `Get-Col` fallback logic. |
| **Column mapping** (`tools/crawlers/csv/CSVCrawler.Mapping.ps1`) | Applies the config's per-file section at read time: which uploaded file feeds which slot, its delimiter, its schema-field → source-column map, and an optional multi-value split. Pure functions, applied at the header/row boundary — the record shapers, streaming, dedup and reconcile scopes downstream are untouched. |
| **Mapping rules, wizard side** (`tools/crawlers/csv/csvMapping.js`, `MappingEditor.jsx`) | Delimiter detection, the exact-name mapping pre-fill, and post-mapping validation. Detection happens here and only here — the crawler never sniffs. |
| **Validation** (`app/api/src/ingest/validation.js`) | `requiredOneOf` supports both UUID and ExternalId forms (e.g. `resourceId` or `resourceExternalId`). |
| **Normalization** (`app/api/src/ingest/normalization.js`) | Converts `*ExternalId` fields to deterministic UUIDs using `${sysPrefix}-resources` / `${sysPrefix}-principals` / `${sysPrefix}-identities` prefixes. |
| **File slots** (`tools/crawlers/csv/csv-slots.json`) | 10 slots matching the schema files (label, required, hint). Shared by the wizard and the generic upload-schema endpoint — single source of truth, not hand-duplicated. |
| **Upload + schema routes** (`app/api/src/routes/crawlerFiles.js`) | Generic per-crawler-type file upload/list/delete, and `GET /api/admin/crawlers/csv/upload-schema` reading real template files (not a hardcoded header map). |
| **UI wizard** (`tools/crawlers/csv/ConfigWizard.jsx`) | Self-contained crawler plugin (see `docs/architecture/crawler-architecture.md`). "Download schema templates" link in the upload step. |
| **Schema templates** (`tools/crawlers/csv/schema/*.csv`) | Header-only CSV files — the canonical spec. Lives under the crawler's own folder so it's covered by the same Docker/node-launcher mirroring as the rest of `tools/crawlers/`. |
| **Omada transform** (`tools/csv-templates/transforms/omada-to-identityatlas.ps1`) | Example transform mapping Omada CSV exports to the Identity Atlas schema. |
| **Auto-classify** (`POST /api/ingest/classify-business-role-assignments`) | Post-import: flags Direct assignments to BusinessRole resources as `governed`. |

### Design rules

- No column-name guessing in the crawler: it applies an explicit, admin-configured mapping, or nothing
- No auto-detection at crawl time — the wizard detects a delimiter once, visibly, and the chosen value is what the crawler applies
- A stored mapping that no longer fits its file fails the job naming file and column; it is never worked around
- No source-specific logic in the crawler
- One schema, clearly documented — users map their columns onto it (in the wizard or with a transform script)
- Extra columns preserved in `extendedAttributes` for every file except Assignments / IdentityMembers / ContextMembers
- Subset imports supported (only provide what your source has)
- Multi-system supported via optional `SystemName` column

### Using the Omada transform

```powershell
# Transform Omada exports to Identity Atlas schema
pwsh tools/csv-templates/transforms/omada-to-identityatlas.ps1 `
    -SourceFolder ./OmadaExport -OutputFolder ./ForImport

# Upload the transformed files to the CSV crawler wizard in the UI
```

To support a new source system, copy the Omada transform and adapt the column mappings. The crawler and Identity Atlas schema stay stable.
