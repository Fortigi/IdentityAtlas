# Node.js API — Coding Guide

## Reuse Before Creating

Before writing any helper, utility, middleware, or route logic — search first. If equivalent logic already exists, use or extend it.

**Known shared utilities in `src/`:**
- `db/connection.js` — connection pool; never create one-off connections
- `lib/ssrfGuard.js` — `assertPublicUrl(url, { allowPrivateNetwork, requireHttps })`, `classifyAddress`, `pinnedSafeLookup`: the one SSRF address guard. Run it on every admin-supplied URL before fetching, and fetch with `redirect: 'manual'`. Crawler configs go through `routes/jobs/urlPolicy.js` (`assertConnectorUrl`), which applies a config's opt-ins
- `lib/cappedBody.js` — `readCappedBody(resp, maxBytes, label)`: read a fetch() body under a hard byte cap; use it for any response whose size someone else controls
- `db/columnCache.js` — column discovery with 5-minute TTL; never query `information_schema` per-request
- `lib/jsonb.js` — `parseJsonbColumn(value)` — normalises a value read from a JSONB column. **node-postgres already parses JSONB**, so `JSON.parse(row.someJsonbCol)` throws on every request; use this helper (passes an already-parsed value through, `JSON.parse`s a legacy raw string, returns null on null/invalid) instead of a hand-rolled `typeof x === 'string' ? JSON.parse(x) : x` guard
- `db/migrate.js` — migration runner; add files to `src/db/migrations/`, never edit existing ones
- `middleware/auth.js` — Entra ID JWT validation (v1 + v2 tokens)
- `middleware/perfMetrics.js` — request timing + Server-Timing headers
- `secrets/vault.js` — encrypted secret storage/retrieval. Every read / existence check / delete takes the row's **scope** (`getSecret(id, scope)`); a row in another scope is treated as absent. Crawler credentials go through `secrets/crawlerSecrets.js` (all four credential fields vaulted per config; which config's credentials a job receives comes only from `CrawlerJobs."configId"`, never from job JSON). Master-key rotation: `cli/rotate-master-key.js`
- `crawlerManifests.js` — the crawler manifest registry (`CRAWLER_MANIFESTS_DIR`, `VALID_JOB_TYPES`, `validateCrawlerConfig`), scanned once at startup from `tools/crawlers/*/crawler.json`; shared by `routes/jobs.js` and `routes/crawlerFiles.js` to avoid a circular import between them
- `accountlinking/orphanQuery.js` — `fetchOrphanPrincipals()` / `orphanPrincipalsSql(selectList, {joins, tail})` / `ORPHAN_QUERY_PARAMS` / `loadActiveLinkingRules()` / `NON_HUMAN_PRINCIPAL_TYPES`. The single definition of "a **live** account linked to no identity" — the anti-join *plus* `p."deletedAt" IS NULL`, because a full sync tombstones principals that vanished from the source rather than deleting them, and a removed account is neither a linking candidate nor outstanding analyst work. Shared by the orphaned-accounts context plugin, the orphaned-accounts report and the linking engine (`engine.js`'s candidate load + `countOrphans`). Don't re-inline the `Principals LEFT JOIN IdentityMembers … IS NULL` anti-join anywhere else — need a different projection? call `orphanPrincipalsSql(...)` with `ORPHAN_QUERY_PARAMS`. The engine's two hand-copies are exactly how the `deletedAt` filter came to be missing from all three ([#1442](https://github.com/Fortigi/IdentityAtlas/issues/1442))
- `accountlinking/rulesMerge.js` — `effectiveLinkingRules(savedRules)`. The one merge of a tenant's `AccountLinkingConfig.rules` over the shipped `DEFAULT_RULES`, and the only correct way to read them: `signals` are merged **by name** (a signal the saved dictionary lacks is added with its shipped definition, a signal it has keeps the tenant's values verbatim, weight 0 is the off-switch), ordered by the shipped ladder so equal-weight precedence never depends on when a signal shipped; every other key keeps shallow semantics. Used by `engine.js` (`loadRules`), `orphanQuery.js` (`loadActiveLinkingRules`) and `GET /account-linking/config`. Don't write `{ ...DEFAULT_RULES, ...row.rules }` anywhere — that shallow spread let a saved `signals` array shadow the shipped one, so a tenant that had ever pressed Save never received a newly shipped signal and the settings editor showed and re-saved the stale list ([#1469](https://github.com/Fortigi/IdentityAtlas/issues/1469)); it existed in two hand-copies, exactly as in [#1442](https://github.com/Fortigi/IdentityAtlas/issues/1442)
- `lib/principalTypes.js` — `GROUP_PRINCIPAL_TYPE` (`'#microsoft.graph.group'`), the Graph `@odata.type` for a group principal (a container excluded from "who has access" rollups). Import the constant — SQL sites interpolate `'${GROUP_PRINCIPAL_TYPE}'`, JS sites use it directly — never re-hardcode the magic string

## Always Test Locally Before Committing

After any change to the API, rebuild the container and verify the fix before touching git:

```bash
docker compose build web && docker compose up -d web
# then hit a representative endpoint, e.g.:
curl -s -X POST http://localhost:3001/api/ingest/contexts \
  -H "Authorization: Bearer <key>" -H "Content-Type: application/json" \
  -d '{"records":[{"id":"...","contextType":"Department","displayName":"Test","systemId":1}],"syncMode":"full","systemId":1}'
```

Only proceed to branch/commit/push once the endpoint returns a 2xx response. The prod compose file (`docker-compose.prod.yml`) uses a pre-built image from ghcr.io — source file changes have no effect until the image is rebuilt with `docker compose build`.

### Windows: rebuild `re2` before running the unit tests

The `re2` dependency ships a **platform-specific native binary**, and `node_modules` is populated for Linux (the Docker/CI target). On Windows, importing the app — which several unit tests do transitively (`re2` is used by `accountlinking/classifier.js`, `contexts/plugins/manager-hierarchy.js`, and `riskscoring/engine.js`) — crashes with a native-module load error until you rebuild it for your platform:

```bash
cd app/api && npm rebuild re2
```

Run it once after `npm install` (and again after any `npm install` that repopulates `node_modules`). CI and Docker are unaffected — they install and run on Linux.

## Route Unit Tests — use the shared mocks

Two shared pieces, so a route test is only its own cases:

- `test-utils/routeTestKit.js` — `mountRouter(router)` builds the express app.
- `src/db/__mocks__/connection.js` — the **manual mock** for `db/connection.js`. Vitest hoists `vi.mock(...)` above the imports, so a mock factory can't reference a helper's exports; a sibling `__mocks__/` module sidesteps that. Don't write an inline `vi.mock('../db/connection.js', () => ({...}))` factory — that boilerplate was the largest jscpd clone family in the suite. Instead:

```js
vi.mock('../db/connection.js');                        // picks up src/db/__mocks__/connection.js
import { query, queryOne } from '../db/connection.js'; // the mocked spies
beforeEach(() => { query.mockReset(); queryOne.mockReset(); });
```

The mock exports the whole surface (`query`, `queryOne`, `tx`, `getPool`, `closePool`, default), with `tx` and `getPool` routing back through the `query` spy so transaction/pool queries stage the same way. Reset only the spies you stage — resetting `tx`/`getPool` drops that forwarding. `src/db/connectionMock.test.js` pins the surface and ratchets the count of remaining inline factories downward.

**These mocks are SQL-blind** — they return scripted recordsets without parsing the SQL string, so a green unit test says nothing about whether the query is valid. Contract tests (below) remain the only guard for SQL correctness.

## Database Schema

**Never modify the schema manually.** All schema changes go through versioned migration files in `app/api/src/db/migrations/`. The web container applies them automatically at startup.

Migration files are numbered sequentially (`001_core_schema.sql`, `002_governance.sql`, etc.). Add a new file for each schema change — never edit existing migration files.

If a migration has to be **renumbered after it shipped** (two branches picked the same number), rename the `.sql` and its `.test.js`, move its key in `.ci/migration-hashes.json`, and add `"<new filename>": "<old filename>"` to `migrations/renames.json`. A database that recorded the old name then records the new one at boot instead of running the file again (`migrate.js` → `recordRenamedMigrations`); the old row is kept for traceability.

**No runtime DDL.** Don't create/alter schema from route, ingest, or startup code — no `CREATE TABLE IF NOT EXISTS` "just in case" (this pattern was removed for `SavedMatrixFilters` in #794). The migration runner owns all schema; a table a route depends on must exist as a migration, not be lazily materialised on first request (which hides drift, races under concurrency, and needs write privileges at request time).

**Classify every new table.** A migration that creates a table also adds it to `src/db/tableClassification.js` with one label (crawler / derived / curated / config / audit / secret) and a reason, and seeds a row for it in `test-utils/cleanDatabaseSeed.js`. A table owned by one admin feature goes in that feature's manifest instead (`src/features/<key>/manifest.js` — see "Admin features" below), which both files merge in; only **kept** labels may be declared there, because the base list's order is the removal order. The label decides what Admin → Data → Clean database does with it: crawler and derived rows go, the rest stay. `src/db/tableClassification.guard.test.js` fails on an unclassified table, and on a CASCADE foreign key that would let a clean remove person-made rows the dialog does not name.

**Describe it in the core ontology.** A migration that adds or changes a column on a core table (Systems, Principals, Resources, Identities, Contexts and the five edge tables), or a new closed value list / relationship type in `ingest/validation.js`, also updates `/ontology/core.ttl` — `npm run ontology:check` and `contract-tests/coreOntology.contract.test.js` fail otherwise. The type lists in `validation.js` are exported for that check; add values there, never to a second list. Tooling lives in `src/ontology/` (dev/CI only, never imported by the server). See `docs/contributing/maintaining-the-ontology.md`.

## Admin features

An admin feature — something with its own permission, routes, admin sub-tab and tables — declares all of that in **one** file next to its code: `src/features/<key>/manifest.js` (#2023). Nothing central is edited for it. Use the audit log (`src/features/audit-log/`) as the worked example.

| Field | What it registers | Derived into |
|---|---|---|
| `permissions` | `admin.<x>` → label / group / description | `auth/permissions.js` → `PERMISSIONS` |
| `gatedEndpoints` | one representative endpoint per owned permission | `auth/permissionManifest.js` → `GATED_ENDPOINTS` |
| `routePermissions` | `"<METHOD> /<path>"` → the permissions that open it | `test-utils/routePermissions.js` → `ROUTE_PERMISSIONS` |
| `router: true` | the feature ships `router.js`, mounted under `/api/admin` | `routes/admin.js` (via `features/routers.js`) |
| `tables` | kept-label tables the feature owns | `db/tableClassification.js` → `TABLE_CLASSIFICATION` |
| `seed({ q, one, mark })` | one row per owned table + its clean expectation | `test-utils/cleanDatabaseSeed.js` |
| `tab: true` | the feature owns an admin sub-tab, declared in its UI half | `app/ui/src/components/admin/features/<key>.js` |

Rules the guard test (`src/features/features.guard.test.js`) enforces, each failing CI by name:
- `key` matches the directory; an unknown field is a typo and throws **at startup**, naming the file.
- A feature gates only permissions it owns, declares each route and table once, and declares no crawler/derived table.
- `tab: true` ⇔ a UI half of the same key declaring a tab; `router: true` ⇔ a `router.js` on disk.
- No `admin.*` permission, gated endpoint or `/api/admin/*` route stays behind in a base set.

The halves are split per package because the frontend build stages only `app/ui/` and `tools/crawlers`; one shared file would have to be staged into three pipelines (decision principle C2 — a copy that cannot derive gets a guard instead).

## Key Patterns

- **Column cache:** Use `db/columnCache.js` for column discovery — it has a 5-minute TTL. Don't run `information_schema` queries per-request.
- **Connection pool:** Always use the pool from `db/connection.js`. Never create one-off connections.
- **Error responses:** Return generic messages to clients. Log `err.message` server-side, not the full error object (avoids leaking schema info).
- **Input validation:** Validate IDs with `parseInt(..., 10)` + `isNaN()` check. Validate hex colors with `/^#[0-9a-fA-F]{6}$/`. Cap array inputs at 500 items.
- **SQL parameters:** Always use parameterized queries. Never interpolate user input into SQL strings.

## Route Files

| File | Responsibility |
|------|---------------|
| `routes/permissions.js` | Permissions, AP groups, sync log |
| `routes/businessRoleList.js` | Business roles list (`/access-packages`, tags + `?tagId=` filter) and its column fields |
| `routes/details.js` | User/group/resource detail endpoints with history |
| `routes/resources.js` | Resource CRUD, filtering, column discovery |
| `routes/systems.js` | Systems CRUD, owners, statistics |
| `routes/identities.js` | Identities + linked accounts; per-account analyst override management (confirm/reject/clear) |
| `routes/accountLinking.js` | Account-linking config + run endpoints |
| `routes/riskScores.js` | Risk score reading + analyst override endpoints |
| `routes/contexts/` | Contexts CRUD and member management (`routes/contextPlugins.js` runs the plugins) |
| `routes/reports.js` | Report listing + running. Generic: `:name` is a registry lookup into `src/reports/` and the response carries whatever `form`/`columns` the template declared — **never branch on a report name here** (a guard test fails the PR if you do). Adding a report is a template file plus one line in `src/reports/templates/index.js`; see [`docs/architecture/reports.md`](../../docs/architecture/reports.md) |
| `routes/jobs.js` | Crawler config CRUD, job queuing, manifest-driven job type discovery |
| `routes/perf.js` | Performance metrics API |
| `middleware/auth.js` | Entra ID JWT validation (v1+v2 tokens) |
| `middleware/perfMetrics.js` | Request timing + Server-Timing headers |

## OpenAPI spec & drift guard

`src/openapi.yaml` documents the public API surface; `.spectral.yaml` lints its syntax (the `Lint: OpenAPI spec` PR gate). Separately, `routes/openapi.drift.test.js` classifies every router module under `routes/` as **documented** (at least one of its routes appears in `openapi.yaml`) or **undocumented** (read/internal APIs, listed in an explicit allowlist inside that test). A **new router module that is neither documented nor allowlisted fails the completeness test.** So when you add a router: either document its routes in `openapi.yaml`, or add the file to the undocumented allowlist in `openapi.drift.test.js` — otherwise the suite goes red.

## Crawler Job System

Crawler types and their config schemas are auto-discovered from `tools/crawlers/*/crawler.json` manifests at startup. See `tools/crawlers/CLAUDE.md` for the manifest schema.

**Key exports from `crawlerManifests.js`** (re-exported by `routes/jobs.js` for existing consumers):
- `VALID_JOB_TYPES` — array of valid job type strings, built from manifests (falls back to `['demo','entra-id','csv','omada']` if manifests are unreachable)
- `validateCrawlerConfig(type, config)` — validates a config object against the crawler's `configSchema`; returns an error string or `null`
- `validateStoredCrawlerConfig(type, config, configId)` — same, but for a config that came from storage (an edit, a "Run Now", a scheduled run) rather than a fresh wizard submission. **Always use this one, not `validateCrawlerConfig` directly, whenever the config might be missing a vaulted credential field** (`clientSecret`, `password`, `apiToken`, `cookieString` — all four are vaulted per config and stripped from the stored JSON; the wrapper checks `vaultedConfigFields(configId)` for whichever the schema error names). The `clientSecret` history below applies to all four. Some types' schemas declare `clientSecret` required (directly, like entra-id, or conditionally via an `authMethod` `allOf`/`if-then`, like omada/midPoint's OAuth2CC/OAuth2ROPC) — but `clientSecret` is deliberately stripped out of `CrawlerConfigs.config` once saved (it lives only in the vault, see `secrets/crawlerSecrets.js`), so a config freshly loaded from storage never has it. Calling plain `validateCrawlerConfig` on it always fails the schema's `required` check even though credentials are genuinely present — this broke editing/running/scheduling such a crawler without re-entering the secret every time, for any type whose schema requires it, until this wrapper was added. No crawler-type branching needed in the caller — it generically checks `hasConfigSecret(configId)` only when the plain validation actually failed on a missing `clientSecret`.
- `maskConfig(config)` — redacts credential fields for safe logging/display

**Manifest discovery path** (checked in order):
1. `CRAWLER_MANIFESTS_DIR` env var (set to `/app/crawlers` in Docker, `bundled-scripts/tools/crawlers` in node-launcher)
2. Relative to `src/routes/`: `../../../../tools/crawlers` (works in local dev)

If the directory is unreachable, an error is logged and `VALID_JOB_TYPES` is empty — there is no hardcoded fallback list.

**Model data path** (`lib/modelDir.js`): the closed vocabularies (`model/vocabularies/`) and the classification registries (`model/classifications/`) are core's, not the crawler tree's. `IA_MODEL_DIR` names the folder (`/app/model` in both images, `bundled-scripts/model` in the node launcher); otherwise the nearest `model/vocabularies` above `lib/` is used (a checkout, a Stryker sandbox). A missing or unreadable file throws at startup.

**`scheduler.js`** fires scheduled crawler jobs. It imports `VALID_JOB_TYPES` from `routes/jobs.js` and `validateStoredCrawlerConfig` from `crawlerManifests.js` directly — do not duplicate that logic here.

**Live-discovery endpoint:** `POST /api/admin/crawlers/:type/discover` is a generic route in `routes/jobs.js` that dynamically imports `{CRAWLER_MANIFESTS_DIR}/{type}/discover.js` at request time and calls its default export. To add live discovery to a crawler, drop a `discover.js` into its folder — no route changes needed. The handler signature is:

```js
export default async function handler(req, res, { db, getConfigSecret, getConfigCredentials, assertConnectorUrl }) { ... }
```

Types not in `VALID_JOB_TYPES` or without a `discover.js` return 404. The type slug is validated against `/^[a-z][a-z0-9-]*$/` before the filesystem lookup to prevent path traversal.

**Testing a `discover.js` handler:** the test file does **not** live in `routes/` alongside `jobs.js` — it's co-located with the handler at `tools/crawlers/<type>/discover.test.js` (nothing crawler-specific belongs outside its own folder; see `tools/crawlers/CLAUDE.md` → Rules). `vitest.config.js`'s `test.include` adds `'../../tools/crawlers/**/discover.test.js'` alongside `src/**/*.test.js` so `npm test` here still picks these up. See `tools/crawlers/omada/discover.test.js` or `tools/crawlers/entra-id/discover.test.js`.

**Testing a crawler's `configSchema`:** same rule — detailed assertions about which fields one crawler type's schema requires (e.g. Omada's auth-method matrix) live at `tools/crawlers/<type>/configValidation.test.js`, calling `validateCrawlerConfig` from `crawlerManifests.js` directly. `vitest.config.js` adds a matching glob for this filename too. `routes/jobs.configValidation.test.js` keeps only the generic, type-agnostic engine tests (`maskConfig`, `VALID_JOB_TYPES` discovery). See `tools/crawlers/omada/configValidation.test.js`.

## Contract Tests

Contract tests verify that the SQL emitted by API code is correct against the real PostgreSQL 16 schema — catching wrong table names, column names in WHERE clauses, wrong casts, or missing views before they reach production. Unit tests (which mock the DB) cannot catch these.

**Location:** `app/api/contract-tests/` — deliberately outside `src/` so that changes to contract tests do not trigger E2E or load & soak CI jobs (those fire on `app/api/src/**`).

**Run:** `npm run test:contract` (uses `vitest.contract.config.js`). Not included in `npm test`.

**Infrastructure:** `test-utils/withRealDb.js` starts a `postgres:16-alpine` container via testcontainers, runs all migrations, and returns a connection string. `test-utils/contractGlobalSetup.js` wires this into Vitest's `globalSetup`, migrates once, and clones the database once per worker (`test-utils/contractWorkerDb.js`); the setupFile `test-utils/contractWorkerSetup.js` points each worker's `CONTRACT_DB_URL` at its own clone. Files run in parallel across workers but strictly one at a time within a worker, so a file still never shares its database with a concurrently running one — keep scoping cleanup to your own rows, because earlier files on the same worker leave theirs. `test-utils/contractApp.js` boots the real Express app against that database for supertest.

**Shared fixtures:** when several contract files need the same seeding, put it in `test-utils/` rather than copying it — the jscpd duplication gate counts clones across contract tests too. `test-utils/columnValuesFixture.js` is the example: `seedDescribedResources` / `dropSeededResources` / `storedDescriptions` back the three matrix column-value files, which then contain only their own assertions. A file that calls `vi.resetModules()` must import such a fixture dynamically, after the reset.

**Writing a contract test:**
- Import `pg` directly and create a `Pool` from `process.env.CONTRACT_DB_URL` in `beforeAll`.
- Use `beforeEach` to `DELETE` test rows (don't `DROP` tables or `TRUNCATE` — schema must survive).
- Insert a `Systems` row first (`systemType`, `displayName`) to satisfy foreign keys on `Principals`/`Resources`/etc.
- If querying a materialized view, call `REFRESH MATERIALIZED VIEW "..."` in `beforeAll` after the pool is ready — migrations create matviews unpopulated.
