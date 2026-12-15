# ServiceNow Crawler — Developer Guide

Reads one ServiceNow instance over the Table API (read-only): users, groups, roles, group
memberships, role grants (direct and inherited) and group managers. Users that Entra ID
provisioned are linked to their Entra account with a `SyncedFrom` principal relationship, and
provisioned groups to their Entra group with a `SyncedFrom` resource relationship (the
ServiceNow group is the child, the Entra group the parent).

User-facing docs: [`docs/sync/servicenow.md`](../../../docs/sync/servicenow.md).

## Files

| File | Role |
|---|---|
| `crawler.json` | Manifest: type `servicenow`, `emits`, `urlFields`, `configSchema` |
| `Start-ServiceNowCrawler.ps1` | Thin entry point: settings, connect, register system, phases, finish |
| `ServiceNowCrawler.Transform.ps1` | Pure: ServiceNow rows → principal / resource / assignment / relationship records |
| `ServiceNowCrawler.Functions.ps1` | Settings, auth (Basic / OAuth2 client credentials), the HTTP boundary with retry, paging, system registration, Entra presence lookup, batch writer |
| `ServiceNowCrawler.Cmdb.ps1` | CMDB business applications → LogicalApplication contexts (owner = Accountable via ownerUserId, Responsible via /ingest/context-roles), tags |
| `ServiceNowCrawler.Phases.ps1` | Read (per selected object) → build model → send scoped full-sync batches → Entra links |
| `ConfigWizard.jsx` / `wizardLogic.js` | UI |

Unit tests: `test/unit/ServiceNowCrawlerTransform.Tests.ps1`, `test/unit/ServiceNowCrawlerPhases.Tests.ps1`, `test/unit/ServiceNowCrawlerCmdb.Tests.ps1`.

## Model

| ServiceNow table | Identity Atlas |
|---|---|
| `sys_user` | Principal `User` (`accountEnabled` = active and not locked out) |
| `sys_user_group` | Resource `Group`; `parent` → `Contains` (parent → child) |
| `sys_user_role` | Resource `ServiceNowRole`; `sys_user_role_contains` → `GrantsAccessTo` (role → contained role) |
| `sys_group_has_role` | `GrantsAccessTo` (group → role) |
| `sys_user_grmember` | `Direct` assignment on the group |
| `sys_user_has_role` | `Direct`, or `Indirect` when `inherited=true` (granted through a group or a containing role) |
| `sys_user_group.manager` | `GroupOwnership` resource (`ownership:<group sys_id>`) + `HasOwnership` + `Direct` assignment |

- Ids are deterministic from the `sys_id` (prefix `servicenow-<host>`), so a re-run updates in place.
- ServiceNow already materialises inherited role grants in `sys_user_has_role`; they are stored
  as `Indirect`. `GrantsAccessTo` links are for display only — no expansion runs on them.
- The system registers with `tenantId` = the instance host. **Never** the Entra tenant id: that
  would auto-link it as a dependent of the Entra system (`systemBoundary.js`).

## Rules

- **Full sync only, scoped batches.** A batch for a scope the run did not read would delete
  that scope. `Send-ServiceNowModel` only sends a scope when every table behind it was read
  (memberships need users + groups; role grants need users + roles; …). Empty batches for a
  read scope **are** sent — that is how deletions reach Identity Atlas.
- **Entra links only for present accounts.** `SyncedFrom` points at an Entra principal; the
  crawler asks `/ingest/principals-presence` which ids exist and links only those. When
  Identity Atlas has no Entra data for the tenant, or no anchor field / tenant is configured,
  the batch is skipped (not sent empty), so the previous run's links stay.
- The anchor field is a column name that lands in a query: `entraAnchorField` is validated
  against `^[A-Za-z0-9_]*$`.
- `baseUrl` goes through the SSRF guard (`urlFields`); private / http instances need the
  explicit opt-ins.

- **Hidden roles.** A non-admin account cannot read some `sys_user_role` rows (`admin` among
  them) but can read their grants. `Read-ServiceNowHiddenRoles` finds the referenced role ids
  the role read missed and takes each name from one referencing row's display value; the
  role is stored with `detailsHidden=true` so its grants are not dropped.

- **Context roles name rows by id.** `/ingest/context-roles` takes contextId and principalId, not
  external ids. They are computed with the shared `Get-IngestDeterministicId` (the ingest's own
  formula; idPrefix gets `-<entity>` appended). The roles call is one full sync per run: it is
  skipped, not split, past 5,000 records, and skipped when users were not read.
- **CMDB rows are read with `sysparm_display_value=all`**: labels for choices and references,
  values for dates (display dates are in the reader's time zone).

## Authentication notes

- Since the Brazil release, basic auth on the API needs the role `snc_basic_auth_api_access`
  (or a web-service-only user). A 401 says so.
- The account needs read on the seven tables above (role `snc_read_only` + `user_admin` read
  ACLs, or `admin` in a lab).
