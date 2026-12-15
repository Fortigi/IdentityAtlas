# Odoo HR crawler — developer notes

User docs: [`docs/sync/odoo.md`](../../../docs/sync/odoo.md).

## What it does

Reads `hr.employee` and `hr.department` over Odoo's **JSON-2 API** (Odoo 19+):
`POST <base>/json/2/<model>/<method>`, `Authorization: bearer <api key>`, keyword
arguments as the JSON body, `X-Odoo-Database` when a server hosts several databases.

| Odoo | Ingest entity | externalId |
|---|---|---|
| employee records of one person | `identities` | employee number (config `employeeIdField`, default `barcode`), else `employee:<odoo id>` |
| `hr.department` | `contexts` (synced, `Department`, `OrganizationalUnit`, target `Identity`) | `department:<odoo id>` |
| active employment's department | `context-members` | — |
| `hr.version` of the persons read | `employment-periods` | `version:<odoo id>` |

No principals and no identity-members: an HR system has no accounts. Account
Linking attaches other systems' accounts by `employeeId` (weight 95 in
`app/api/src/accountlinking/defaultRules.js`).

## Files

| File | What |
|---|---|
| `Start-OdooCrawler.ps1` | thin entry point |
| `OdooCrawler.Functions.ps1` | session, `Invoke-OdooRequest` (retry), paging, config, `Send-OdooBatch` |
| `OdooCrawler.Transform.ps1` | pure shapers: grouping into persons, identity / department / member records |
| `OdooCrawler.History.ps1` | pure shapers: versions → employment periods (period ends, manager per version) |
| `OdooCrawler.Phases.ps1` | read and write phases, orchestration, finalise |
| `ConfigWizard.jsx` | 4-step wizard (connection, API key, objects, schedule) |

Tests: `test/unit/OdooCrawler{Transform,History,Functions,Phases}.Tests.ps1` (Pester),
`configValidation.test.js` (API vitest), `wizardLogic.test.js` + `ConfigWizard.test.jsx` (UI vitest).

## Gotchas

- Odoo's empty value is JSON `false`, a many2one is `[id, "display name"]`:
  always go through `Get-OdooString` / `Get-OdooRefId` / `Get-OdooRefName`.
- Fields differ between Odoo versions (`employee_type_id` vs `employee_type`): the
  read asks `fields_get` first and requests only fields the server has.
- One person can hold several `hr.employee` records (one per company). They are
  grouped by work e-mail; the primary is active first, then the longest-running.
- A function that returns its list with a leading comma (`return , @(...)`) hands
  the WHOLE list down a pipeline as one object: assign it to a variable before
  piping it into `ForEach-Object`.
- Archived records are read with `context: { active_test: false }`.
- A version (`hr.version`) has a start (`date_version`) and no end: it runs until the
  next version of the same employee record, or until the contract's last day or the
  departure date. Odoo's end dates name the LAST day; `validTo` is the day after.
  A contract end on or before the version's own start is a leftover of an earlier
  contract and is ignored (seen on real data: 2 current versions of 3,526).
- The manager is not versioned in Odoo. `versionManagerField` names a custom many2one
  on `hr.version`; the newest version falls back to `hr.employee.parent_id`.
- Full sync only. Every batch is scoped to the system (identities by systemId,
  contexts by `variant`/`contextType`/`scopeSystemId`), so nothing of another source
  is reconciled away. A write phase whose read failed is skipped.
