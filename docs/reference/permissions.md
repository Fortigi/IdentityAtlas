# Permissions & Role Mapping

Identity Atlas authorizes every API request against a **fixed catalog of permissions**. Customers map their Entra ID **app roles** to those permissions, so "who can do what" is configurable without code changes.

This page is the reference for the permission model. The catalog below is kept in sync with the code by a test (`app/api/src/auth/docsCoverage.test.js`) — if a permission is added to the catalog without being documented here, CI fails.

## How authorization works

1. **Authentication** — when `AUTH_ENABLED=true`, every `/api/*` request must carry a valid Entra ID bearer token (or a read/crawler API key). When `AUTH_ENABLED=false` (the default for local/laptop use) the API runs in **open mode**: all gates are no-ops and a banner warns that anyone with the URL has full access. Open mode is a supported deployment for evaluation and single-user local runs — **do not** use it on a network without a trusted boundary.
2. **Role → permission resolution** — the token's `roles` claim is resolved to a set of permissions via the configured mapping (Admin → Authentication → Roles & Permissions), falling back to the built-in seed mapping.
3. **Per-route enforcement** — each protected route declares the permission(s) it needs via `requirePermission(...)`. The gate is attached to the **individual route**, not the `/api` mount, so one router's permission never affects another's endpoints.
4. **Wildcard** — a role mapped to `*` is granted every permission (including ones added in future releases). The seed `Admin` role uses `*`.

!!! note "Read & crawler API keys"
    - **Read API keys (`fgr_…`)** are accepted only on `GET` requests to non-admin endpoints (the `/api/admin/` check ignores path casing) and resolve to `data.read`. They're used by the generated Excel/Power Query workbook.
    - **Crawler API keys (`fgc_…`)** authenticate the worker on `/api/crawlers/*` and `/api/ingest/*` only, with their own per-crawler scope (`systemIds`) and permissions (`ingest`, `refreshViews`, `admin`). They are separate from the user-facing permission catalog below.

## Permission catalog

Permissions are grouped into **Read**, **Export**, **Write**, and **Admin**.

Where a permission is declared follows what owns it. The **Read / Export / Write** permissions belong to no single page and are declared in `app/api/src/auth/permissions.js`. Every **Admin** permission belongs to one admin feature and is declared in that feature's own manifest, `app/api/src/features/<key>/manifest.js`, together with the routes it guards, the feature's router, its tables and its admin sub-tab — the catalog the API serves is the two merged. A guard test (`app/api/src/features/features.guard.test.js`) fails the build if an `admin.*` permission is written into the shared list instead, or if a feature registers only half of itself.

### Read

| Permission | Label | Notes |
|---|---|---|
| `data.read` | Read all data | Implicit: any signed-in user who holds **at least one** permission can read; a user with none is refused everything (see below). There is no per-route `requirePermission('data.read')` gate. `fgr_` read tokens are granted it implicitly. The Dashboard reads (`GET /api/admin/dashboard-stats`, `/dashboard-timeseries`), run history (`GET /api/risk-scoring/runs`, `/api/context-plugins/runs`, `/api/account-linking/runs`) `GET /api/updates/intent` and the Performance request log (`GET /api/perf*`, which also refuses `fgr_` read tokens) additionally require **at least one** mapped permission, so a signed-in user whose roles map to nothing is refused. |
| `mcp.use` | Use the MCP server | Lets the holder connect an AI assistant (Claude, ChatGPT, Copilot) to `POST /mcp` and have it read data on their behalf. It is a gate, not a grant: each MCP tool also needs the permission the same data needs in the UI — reports need **Read all data**, `describe_data_model` and `run_query` need **Ask questions in plain language** — so an assistant never sees more than its user could. Only takes effect while sign-in is on and the experimental **MCP server** feature is switched on. Not in any seed role except `Admin` (`*`). See [MCP server](mcp-server.md). |

### Export

| Permission | Label | Gated endpoint (representative) |
|---|---|---|
| `data.export.ui` | Export to Excel/CSV | `POST /api/admin/data-export/workbook` |
| `data.export.apikey` | Generate read-only API keys | `POST /api/admin/read-tokens` (mint your own `fgr_` token) |
| `data.share` | Create matrix share links | `POST /api/matrix/shares` (also `GET /api/matrix/shares` and `POST /api/matrix/shares/:id/revoke` — the Shared matrices management page). Only takes effect while the experimental **Matrix sharing** feature is switched on — see [Experimental features](experimental-features.md#matrix-sharing). See [Sharing a matrix](../ui/sharing-a-matrix.md). |

### Write

| Permission | Label | Gated endpoint (representative) |
|---|---|---|
| `data.write.tags` | Manage tags | `POST/PATCH/DELETE /api/tags…`; tags apply to users, resources and business roles |
| `data.write.reports` | Build custom reports | `POST/PUT/DELETE /api/nl-reports/saved…`, the report builder (`/api/nl-reports/*`), and saving, changing or deleting a report view (`POST/PUT/DELETE /api/report-views…`). Running or downloading a report needs only Read data. |
| `data.read.reports` | Ask questions in plain language | Lets the holder ask the local model a question and read the answer: `POST /api/nl-reports/interpret`, `run`, `resolve` and the read-only `status`, `catalog`, `lookup` and their own `conversations`. Deliberately separate from **Build custom reports**: somebody who may ask a question should not thereby be able to create and delete the saved reports every analyst sees, and asking is NOT implied by building either — the seed `RoleMiner` role carries both. Only takes effect while the experimental **custom reports** feature is switched on. |
| `data.write.contexts` | Build contexts | The context assistant (`/api/context-assistant/*`), and creating manual contexts and editing context members (`/api/contexts…` writes — also allowed with `admin.context-plugins`). Viewing contexts needs only Read data. |
| `data.write.risk` | Risk score overrides | `PUT/DELETE /api/risk-scores/:type/:id/override` |
| `data.write.identity` | Identity link decisions | `PUT/DELETE /api/identities/:id/members/:userId/override` (confirm / reject / clear an account-linking decision) |
| `data.write.certifications` | Certification decisions | Review a business role step by step and sign the review (`POST /api/access-package/:id/composition-reviews`, its people lookup `GET …/composition-reviews/people` and its role-mining suggestions `GET …/composition-reviews/improvements`; the **Composition review** section on Requests & reviews, experimental). A role's own Accountable or Responsible may do this without the permission where the relative-permission grid ticks **Composition review** for their role (Accountable or Responsible). Certification decisions from the source are still ingested by the crawlers (`POST /api/ingest/governance/certifications`). |
| `data.write.review-campaigns` | Review campaigns | Set up campaigns that ask the Accountable of business roles to review them, and follow their progress (`/api/review-campaigns`, the **Reviews** tab; experimental, part of Composition review). Doing a review that a campaign asks of you needs no permission. |

### Admin

| Permission | Label | Gated endpoint (representative) |
|---|---|---|
| `admin.crawlers` | Crawler configuration | `GET/POST/PATCH/DELETE /api/admin/crawlers…`, crawler jobs, trigger risk-scoring runs, account-linking config + runs (`GET/PUT /api/account-linking/config`, `POST /api/account-linking/runs`), risk profile/classifier reads (`GET /api/admin/risk-profile`, `/api/admin/classifiers`) |
| `admin.systems` | Systems configuration | `PUT /api/systems/:id`, owners, clean-database (and its `/plan`), history-retention (read + write), auto-update status/log/toggle (`/api/admin/updates/*`) |
| `admin.llm` | LLM configuration | `/api/admin/llm/*`, risk profiles/classifiers (incl. `GET /api/admin/risk-profile`, `/api/admin/classifiers`) — all `404` while risk scoring is switched off |
| `admin.context-plugins` | Context plugins | `/api/context-plugins…` (run/configure clustering, manager-hierarchy, etc.) |
| `admin.csv-import` | CSV import | `/api/admin/crawler-configs/:id/files` (any upload-supporting crawler type), custom-connector ingest |
| `admin.read-tokens` | Manage read API keys | `GET/DELETE /api/admin/read-tokens` (list/revoke tokens minted by others) |
| `admin.feature-flags` | Feature flags | `POST /api/admin/features/toggle` |
| `admin.audit-log` | Audit log | `GET /api/admin/audit-log`, `GET /api/admin/audit-log/users`, `GET/PUT /api/admin/audit-log/settings` (Admin → Audit Log) |
| `admin.auth` | Authentication & roles | `GET/PUT/DELETE /api/admin/roles` — edits this very mapping. A self-lockout guard prevents a save that would strip your own `admin.auth`. |

## Seed (default) role mapping

A fresh install ships with this mapping (customisable in the Admin UI):

| Role | Permissions |
|---|---|
| `Admin` | `*` (all permissions) |
| `RoleMiner` | `data.read`, `data.read.reports`, `data.export.ui`, `data.export.apikey`, `data.share`, `data.write.reports`, `data.write.contexts` |
| `Servicedesk` | `data.read` |

### No-role users fail closed

A signed-in user whose roles resolve to **no** permissions is **denied everything**: every endpoint except `/api/auth-me` answers 403 with `code: "NO_ROLE"`, and the app shows a "no role" page. There is deliberately no "no roles → full admin" fallback (that was a privilege-escalation flaw), and since November 2026 no "no roles → read everything" fallback either. The one way in without a role is [context-owner access](../admin/authentication.md#relative-permissions-letting-owners-in). `data.read` stays implicit: any caller who holds at least one permission reads.

### Getting the first admin in (bootstrap)

Because there's no fallback, you must grant access explicitly:

1. In Entra ID, assign your user to an **app role** that the mapping maps to permissions — the seed maps the **`Admin`** role to `*` (full access).
2. Then enable auth (`AUTH_ENABLED=true`) and sign in.

**Locked yourself out?** If you enabled auth before assigning yourself a role, no one can reach the admin UI. Recover from the host shell with the auth CLI — disable auth, assign the role in Entra, then re-enable:

```bash
# 1. Disable auth (recovery path), then restart:
docker compose exec web node src/cli/auth-config.js disable
docker compose restart web

# 2. Assign your user the Admin app role in Entra ID.

# 3. Re-enable auth and restart:
docker compose exec web node src/cli/auth-config.js enable --tenant <tenant-guid> --client <client-guid>
docker compose restart web
```

## UI gating

The SPA calls `GET /api/auth-me` after sign-in to learn its own permissions and hides controls the user can't use (the **Admin** tab, its sub-tabs, and export buttons). The server remains the source of truth — hidden controls are also enforced server-side, so hiding is a UX nicety, not a security boundary.

The **Admin** entry in the top navigation appears when at least one permission-gated Admin sub-tab is actually visible to the user — the same check the sub-tab bar itself runs, feature flags included. So a user whose only relevant permission is `data.share` reaches Admin → Shared Matrices while matrix sharing is on (and does not see the entry while it is off), and a user who holds only `admin.csv-import` — which gates the CSV upload inside the Crawlers wizard rather than a sub-tab of its own — is not offered an Admin page with nothing on it. The sub-tabs that need no permission at all (Performance, About) do not put the entry in front of everyone.

## Deployment notes

- **Open mode (`AUTH_ENABLED=false`)** — supported for local/evaluation use; all permission gates are bypassed.
- **Azure App Service** — `AUTH_ENABLED=true` is set from first boot; the Authentication admin sub-tab is hidden (managed platform).
- Tenant/client IDs are configured via `AUTH_TENANT_ID` / `AUTH_CLIENT_ID`; the role→permission mapping is edited live in Admin → Authentication.
- **Token audience** — the API accepts only access tokens whose audience is `api://<client-id>` (its exposed API scope). ID tokens are rejected. This is why the setup walkthrough has you "Expose an API" with the default `api://<client-id>` Application ID URI.

## Testing

Enforcement is verified by:

- **`app/api/src/auth/permissionMatrix.test.js`** — for every gated permission, asserts the representative endpoint is reachable **with** the permission and returns `403` **without** it; plus a completeness guard that fails if any catalog permission is unclassified.
- **`app/api/test-utils/routePermissions.js`** — the committed table of what **every** route requires (one or more permissions, any permission, or a crawler key). Adding a route means adding its line here, or — for a route that belongs to one admin feature — in that feature's manifest, which this table merges in.
  - **`app/api/src/auth/routePermissionTable.test.js`** — the table covers every route the app serves, and each route opens for exactly the permissions it lists.
  - **`app/api/src/auth/routeRoleMatrix.test.js`** — every route × every shipped role (Admin, RoleMiner, Servicedesk) answers as the table says.
- **`app/api/contract-tests/matrixShareRecipients.integration.test.js`** — a matrix-share recipient without a role cannot open the share; with Servicedesk they open the share addressed to them, and only that one.
- **`app/api/src/middleware/requirePermission.test.js`** — unit tests for the gate decision logic.
- **`app/ui/e2e/permission-gating.spec.js`** — confirms the UI shows/hides the Admin tab and sub-tabs per permission.
- **`app/api/src/auth/docsCoverage.test.js`** — fails if a catalog permission is missing from this page.
- **`app/api/src/features/features.guard.test.js`** — fails if an admin feature registers only half of itself: an `admin.*` permission hand-added to the shared catalog, a sub-tab with no API manifest (or the reverse), a sub-tab requiring a permission the catalog does not have, or a page module that does not exist.
- **`app/ui/e2e/admin-feature-registry.spec.js`** — confirms against a running deployment that the assembled catalog, the sub-tab bar and the Admin nav rule above are what it actually serves.
