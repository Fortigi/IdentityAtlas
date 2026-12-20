// Express application factory.
//
// createApp() builds and returns the fully-wired Express app (security headers,
// CORS, body parsing, all route mounts, SPA fallback) WITHOUT binding a port or
// running startup side-effects (loadAuthConfig, bootstrapWorker, app.listen).
// That lives in index.js (the process entry point).
//
// Splitting it this way lets tests import the real app and drive it with
// supertest — see src/auth/permissionMatrix.test.js — instead of duplicating
// the middleware chain or spinning up a real server.

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';
import { authMiddleware } from './middleware/auth.js';
import { noteContextUse } from './middleware/contextUse.js';
import { auditLog, noteSignIn } from './middleware/auditLog.js';
import { resolveMe, getPrincipalPhoto } from './auth/resolveMe.js';
import * as dbConnection from './db/connection.js';

// Attach the caller's own photo to a resolveMe() result, so the header avatar
// needs no second round trip. Only reads the blob when the resolver already
// said there is one. A failure here must never fail /api/auth-me — the UI
// depends on that call for its permission gating, and a missing face is
// cosmetic.
async function withMyPhoto(me) {
  if (!me?.principal?.hasPhoto) return me;
  try {
    const pool = await dbConnection.getPool();
    return { ...me, photo: await getPrincipalPhoto(pool, me.principal.id) };
  } catch {
    return me;
  }
}
import { resolveModuleVersion } from './version.js';
import { readFeatures } from './featureFlags.js';
import { createMcpRouter } from './mcp/router.js';
import { perfMetrics } from './middleware/perfMetrics.js';
import { createRequestOriginGuard } from './middleware/requestOriginGuard.js';
import { resolveTrustProxy, principalRateLimitKey, createUnconfiguredProxyCheck } from './middleware/rateLimitKeys.js';
import permissionsRouter from './routes/permissions.js';
import matrixRouter from './routes/matrix.js';
import effectiveAccessRouter from './routes/effectiveAccess.js';
import tagsRouter from './routes/tags.js';
import businessRoleListRouter from './routes/businessRoleList.js';
import detailsRouter from './routes/details.js';
import recentChangesRouter from './routes/recentChanges.js';
import governanceRouter from './routes/governance.js';
import perfRouter from './routes/perf.js';
import riskRouter from './routes/riskScores.js';
import orgChartRouter from './routes/orgChart.js';
import identitiesRouter from './routes/identities.js';
import preferencesRouter from './routes/preferences.js';
import systemsRouter from './routes/systems.js';
import resourcesRouter from './routes/resources.js';
import accessGraphRouter from './routes/accessGraph.js';
import attributeLabelsRouter from './routes/attributeLabels.js';
import contextsRouter from './routes/contexts.js';
import contextPluginsRouter from './routes/contextPlugins.js';
import lookupsRouter from './routes/lookups.js';
import reportsRouter from './routes/reports.js';
import reportViewsRouter from './routes/reportViews.js';
import nlReportsRouter from './routes/nlReports.js';
import contextAssistantRouter from './routes/contextAssistant.js';
import adminRouter from './routes/admin.js';
import authRolesRouter from './routes/authRoles.js';
import contextOwnerAccessRouter from './routes/contextOwnerAccess.js';
import llmRouter from './routes/llm.js';
import riskProfilesRouter from './routes/riskProfiles.js';
import riskScoringRunsRouter from './routes/riskScoringRuns.js';
import accountLinkingRouter from './routes/accountLinking.js';
import { adminCrawlersRouter, selfServiceCrawlersRouter } from './routes/crawlers.js';
import { crawlerAuthMiddleware } from './middleware/crawlerAuth.js';
import ingestRouter from './routes/ingest.js';
import jobsRouter from './routes/jobs.js';
import crawlerFilesRouter from './routes/crawlerFiles.js';
import dataExportRouter from './routes/dataExport.js';
import bulkListsRouter from './routes/bulkLists.js';
import updatesRouter from './routes/updates.js';
import reviewCampaignsRouter from './routes/reviewCampaigns.js';
import { isAuthEnabled, getTenantId, getClientId } from './config/authConfig.js';
import { isSchemaReady } from './startupState.js';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';

const __dirname = dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

// Schema-migration gate (#696): while the DB schema is still migrating (see
// index.js + startupState.js), every schema-dependent /api endpoint returns 503
// Retry-After instead of a raw 500 from a not-yet-existing schema — so no crawler
// runs against a mid-migration schema AND the UI can show a "warming up" state
// and retry rather than a 500 stack. Mounted once on /api, AFTER the platform
// probe + bootstrap endpoints (health/version/features/auth-config/auth-me) which
// stay available. Inert in tests / mock mode (isSchemaReady() is true unless
// index.js armed the gate at real startup), so createApp()-built unit tests are
// unaffected.
//
// The crawler self-service endpoints stay reachable even mid-migration so a
// worker can still authenticate (whoami) and rotate its key, then back off
// cleanly on the 503s it gets from the gated data-plane.
const SCHEMA_GATE_OPEN_PATHS = ['/api/crawlers/whoami', '/api/crawlers/rotate'];
function schemaMigratingGate(req, res, next) {
  if (isSchemaReady()) return next();
  if (SCHEMA_GATE_OPEN_PATHS.includes(req.originalUrl.split('?')[0])) return next();
  res.set('Retry-After', '30');
  return res.status(503).json({ error: 'Schema migration in progress, please retry shortly' });
}

// Minimum compose file version this image expects. A deployment whose
// docker-compose.prod.yml declares a lower COMPOSE_FILE_VERSION is flagged as
// outdated on the Dashboard, prompting the operator to re-download the current
// file.
//
// Raised to 2 to reach deployments still on a version-1 compose file. Version-1
// files predate security-relevant fixes that live only in the compose file (not
// the image): the removal of the /var/run/docker.sock bind-mount + group_add:
// ["0"] from the web container (H-05 / #213 — a host-takeover primitive), and
// binding Postgres to loopback instead of all interfaces. Bumping the floor is
// what actually arms the warning for those deployments — #213 removed the mount
// but left the floor at 1, so a version-1 file was never flagged.
const MIN_COMPOSE_FILE_VERSION = 2;

// Resolve module version: env var (set on the published images) → fallback to
// the .psd1 manifest (source / dev / local builds). Shared with the auto-update
// channel logic via version.js so both always agree.
const moduleVersion = resolveModuleVersion();

// Build and return the fully-wired Express app. No port binding, no startup
// side-effects — the caller (index.js) owns those.
export function createApp() {
  const app = express();

  // ─── Proxy trust (SEC-2026-09 M-09) ──────────────────────────────
  // How many reverse-proxy hops may set X-Forwarded-For. Off unless the operator
  // declared a proxy (TRUST_PROXY_HOPS / TRUST_PROXY / BEHIND_TLS) — see
  // middleware/rateLimitKeys.js. Drives req.ip for rate limiters and audit rows.
  const trustProxy = resolveTrustProxy();
  app.set('trust proxy', trustProxy);

  // ─── Security headers ────────────────────────────────────────────
  // HSTS and CSP `upgrade-insecure-requests` are opt-in via BEHIND_TLS=true.
  // The default deployment story is plain HTTP on port 3001; sending these
  // headers over HTTP traps browsers into HTTPS-only for a year and then fails
  // because there's no TLS listener. Set BEHIND_TLS=true only when a TLS
  // terminator (Caddy, nginx, Azure Front Door) sits in front of the container.
  const behindTls = process.env.BEHIND_TLS === 'true';
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],  // Tailwind uses inline styles
        fontSrc: ["'self'"],
        // The SPA only talks to its own API and to Entra sign-in; every Graph
        // call is made server-side by the crawlers (SEC-2026-09 L-17).
        connectSrc: [
          "'self'",
          'https://login.microsoftonline.com',
        ],
        frameSrc: ["'self'", 'https://login.microsoftonline.com'],
        imgSrc: ["'self'", 'data:'],
        upgradeInsecureRequests: behindTls ? [] : null,
      },
    },
    strictTransportSecurity: behindTls,
    crossOriginEmbedderPolicy: false,  // Required for MSAL redirects
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  // ─── CORS ────────────────────────────────────────────────────────
  // ALLOWED_ORIGINS must not contain '*' — filter it out to prevent accidental
  // broad access. In development, restrict to known localhost origins instead
  // of `true` (which would allow any origin including cross-site attackers).
  const DEV_ORIGINS = [
    'http://localhost:5173', 'http://localhost:3000', 'http://localhost:3001',
    'http://127.0.0.1:5173', 'http://127.0.0.1:3000', 'http://127.0.0.1:3001',
  ];
  const corsOptions = {
    origin: process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(o => o && o !== '*')
      : isProduction
        ? false  // Disallow cross-origin in production if not explicitly configured
        : DEV_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    // X-Requested-With carries the UI's same-app marker (see requestOriginGuard).
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    exposedHeaders: ['Server-Timing'],  // Allow browser to read Server-Timing header
  };
  app.use(cors(corsOptions));

  // ─── Body parsing with size limits ───────────────────────────────
  // The ingest routes set their own, larger parser below.
  // The global parser handles all other routes with a conservative limit.
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/ingest')) {
      return next(); // Skip global parser — route-specific parsers handle these
    }
    express.json({ limit: '100kb' })(req, res, next);
  });

  // ─── Performance metrics middleware (before routes, after body parsing) ─
  app.use('/api', perfMetrics);

  // ─── Swagger / OpenAPI docs (public) ─────────────────────────────
  try {
    const openapiSpec = YAML.parse(readFileSync(join(__dirname, 'openapi.yaml'), 'utf8'));
    app.get('/api/openapi.json', (req, res) => res.json(openapiSpec));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapiSpec, {
      customSiteTitle: 'Identity Atlas Ingest API',
    }));
  } catch {
    // OpenAPI spec not available — skip Swagger UI
  }

  // ─── Rate limiting on unauthenticated endpoints ──────────────────
  // Same principle as the authenticated limiter below: bound abuse without ever
  // biting normal interactive use or CI running through one source IP.
  //
  // This was 30/min, which did bite. Every SPA page load spends four of these —
  // the index.html fallback at the bottom of this file, plus /api/auth-config,
  // /api/version and /api/features — so seven page loads a minute exhausted it,
  // and a user clicking around briskly got 429s on their own app. That stayed
  // invisible while nothing important depended on the answers; once a feature
  // flag gated UI it stopped being invisible, because a flag that fails to load
  // must fail CLOSED, so a 429 silently removed an enabled feature from the
  // screen. These four endpoints are tiny, read-only and cacheable; the cap is
  // here to bound abuse, not to ration the app's own bootstrap.
  //   600 req/min  =  10 req/sec sustained per IP
  //
  // Every limiter here uses a one-minute window, the standard RateLimit-*
  // headers, and a per-caller key (SEC-2026-09 M-09, middleware/rateLimitKeys.js).
  const perMinuteLimiter = (max, error, extra = {}) => rateLimit({
    windowMs: 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: principalRateLimitKey,
    message: { error },
    ...extra,
  });
  const publicLimiter = perMinuteLimiter(600, 'Too many requests, please try again later');

  // The SPA shell (index.html fallback) has its own bucket so loading the app
  // never spends the API's public quota (SEC-2026-09 M-09).
  const spaLimiter = perMinuteLimiter(600, 'Too many requests, please try again later');

  // Authenticated /api/* endpoints get a permissive global limit. The
  // point is just to bound DoS / credential-stuffing against the auth
  // middleware itself — which CodeQL flags as "authorization without
  // rate limiting" otherwise. The cap must NOT bite normal interactive
  // use (matrix page fires 20+ calls on load) or parallel CI tests
  // running through a single source IP, so we leave wide headroom.
  //   6000 req/min  =  100 req/sec sustained per caller
  //
  // Keyed on the verified caller (user oid / read token / else client address),
  // so an organisation behind one proxy or NAT address doesn't share a single
  // bucket (SEC-2026-09 M-09). The caller is only known after authMiddleware,
  // so this limiter is mounted with the first authenticated router below.
  const authedApiLimiter = perMinuteLimiter(6000, 'Too many requests, please slow down');

  // Before authentication nothing is verified, so the pre-auth limiter keys on
  // the client address and counts only FAILED requests: it bounds floods of bad
  // credentials without rationing an office of legitimate users behind one address.
  // Skipped for requests through a proxy that is not configured as trusted: there
  // the address is the proxy's, shared by everyone (F-35, rateLimitKeys.js).
  const preAuthFailureLimiter = perMinuteLimiter(6000, 'Too many requests, please slow down', {
    skipSuccessfulRequests: true,
    skip: createUnconfiguredProxyCheck(trustProxy),
  });
  app.use(preAuthFailureLimiter);

  // ─── Host allow-list + cross-site write guard (SEC-2026-09 H-07) ─
  // Enforced while authentication is off; see middleware/requestOriginGuard.js.
  // Mounted behind the failure limiter so rejected requests are rate-limited too.
  app.use(createRequestOriginGuard({
    extraOrigins: Array.isArray(corsOptions.origin) ? corsOptions.origin : [],
  }));

  // Unauthenticated endpoints (rate-limited)
  // Always 200 so the platform startup/health probe passes as soon as the port
  // is open — even while migrations still run in the background (see index.js).
  // A non-200 here would let App Service kill the container mid-migration and
  // recreate the crash loop this design fixes. `schemaReady` reports the real
  // migration state for observability without failing the probe.
  app.get('/api/health', publicLimiter, (req, res) => {
    res.json({ status: 'ok', schemaReady: isSchemaReady() });
  });

  app.get('/api/version', publicLimiter, (req, res) => {
    const composeFileVersion = parseInt(process.env.COMPOSE_FILE_VERSION || '0', 10);
    res.json({
      version: moduleVersion || null,
      composeFileVersion: composeFileVersion || null,
      minComposeFileVersion: MIN_COMPOSE_FILE_VERSION,
      composeFileOutdated: composeFileVersion > 0 && composeFileVersion < MIN_COMPOSE_FILE_VERSION,
    });
  });

  app.get('/api/features', publicLimiter, async (req, res) => {
    // Every flag, its storage key and its env-var default live in
    // featureFlags.js so this endpoint, the admin toggle and the server-side
    // guards can never drift apart. WorkerConfig overrides win over env vars.
    res.json(await readFeatures());
  });

  app.get('/api/auth-config', publicLimiter, (req, res) => {
    // Reads the live config from authConfig.js so a UI-driven save takes effect
    // immediately for any new browser session.
    //
    // `configured` distinguishes two enabled-but-different states for the SPA:
    //   enabled=true, configured=true   → run MSAL sign-in
    //   enabled=true, configured=false  → show the "set up Entra" page instead
    //                                     of trying to sign in (happens on Azure
    //                                     between Step 1 and Step 2 of the
    //                                     walkthrough, when the env vars are
    //                                     still empty)
    //
    // `platform` lets the setup page render Azure-specific or Docker-specific
    // instructions. Same WEBSITE_SITE_NAME check that admin.js uses.
    const enabled = isAuthEnabled();
    const tenantId = enabled ? (getTenantId() || '') : '';
    const clientId = enabled ? (getClientId() || '') : '';
    const platform = process.env.WEBSITE_SITE_NAME ? 'azure-app-service' : 'docker';
    res.json({
      enabled,
      configured: enabled && !!tenantId && !!clientId,
      tenantId,
      clientId,
      platform,
    });
  });

  // What permissions does the *current request* have? UI calls this once after
  // sign-in (and after editing the mapping) to drive feature-flag-style gating —
  // hide Admin tab, hide export buttons, etc. Server is source of truth for the
  // role→permission mapping; mirroring the resolution in the UI would drift.
  //
  // Behaviour:
  //   - Auth disabled → { enabled:false, hasWildcard:true, permissions:[] }.
  //     UI treats wildcard as "render everything."
  //   - Auth enabled but no Authorization header → 401 (caller should retry
  //     with a token).
  //   - Auth enabled + valid JWT → { roles, permissions, hasWildcard } where
  //     `permissions` excludes the '*' sentinel and `hasWildcard` is the
  //     boolean. Lets the UI distinguish "Admin (full access via *)" from
  //     "RoleMiner (these specific permissions)" for the badge display.
  //   - `me` maps the caller onto the crawled data: their Principal (account)
  //     and Identity (person). Null when auth is off, nothing matched, or the
  //     schema isn't up yet. Consumers: the header avatar today, and any
  //     first-person question ("my groups", "my employees") later — see
  //     auth/resolveMe.js.
  app.get('/api/auth-me', authMiddleware, async (req, res) => {
    if (!isAuthEnabled()) {
      return res.json({ enabled: false, hasWildcard: true, roles: [], permissions: [], me: null, contextOwner: null });
    }
    // The app asks this when it opens: that is a sign-in, for the audit log.
    noteSignIn(req);
    const perms = req.user?.permissions || new Set();
    const hasWildcard = perms.has('*');
    const owner = req.user?.contextOwner;
    res.json({
      enabled: true,
      roles: req.user?.roles || [],
      permissions: Array.from(perms).filter(p => p !== '*'),
      hasWildcard,
      me: await withMyPhoto(await resolveMe(req.user)),
      // Set only for a caller let in as a context owner (middleware/contextOwnerMode.js):
      // the contexts they answer for, which the UI opens instead of the app, and
      // contextIds — those plus their variants — the scope the API enforces, so
      // the UI only offers what will open.
      contextOwner: owner ? { contexts: owner.contexts, contextIds: [...owner.contextIds], businessRoles: owner.businessRoles || [] } : null,
    });
  });

  // MCP endpoint for AI assistants (Claude, ChatGPT, Copilot) acting for the
  // signed-in user, plus its OAuth discovery document. 404 unless sign-in and
  // the mcpServer feature are both on — see mcp/router.js and mcp/auth.js.
  app.use(createMcpRouter({ limiter: authedApiLimiter, version: moduleVersion }));

  // Everything below reads/writes the DB schema, so gate it while migrations run
  // (#696). Placed after the bootstrap endpoints above (which must stay 200) and
  // before every schema-dependent router, so a request during the migration
  // window gets a graceful 503 Retry-After instead of a raw 500 — and before the
  // ingest body parser, so a large crawler batch is rejected without being read.
  app.use('/api', schemaMigratingGate);

  // Performance metrics routes (auth-protected). This is the first
  // authenticated mount every remaining /api request passes through, so the
  // per-caller limiter runs here exactly once per request.
  // The audit log rides on the same mount, for the same reason: once per request.
  app.use('/api', authMiddleware, authedApiLimiter, auditLog, perfRouter);

  // Which tags and contexts a request filters on, for "last used" in the tag
  // overview. In front of the routers so no list route has to call it.
  app.use('/api', authMiddleware, noteContextUse);

  // Auth middleware for all other API routes
  app.use('/api', authMiddleware, permissionsRouter);
  app.use('/api', authMiddleware, matrixRouter);
  app.use('/api', authMiddleware, effectiveAccessRouter);
  app.use('/api', authMiddleware, tagsRouter);
  app.use('/api', authMiddleware, businessRoleListRouter);
  app.use('/api', authMiddleware, detailsRouter);
  app.use('/api', authMiddleware, recentChangesRouter);
  app.use('/api', authMiddleware, riskRouter);
  app.use('/api', authMiddleware, orgChartRouter);
  app.use('/api', authMiddleware, identitiesRouter);
  app.use('/api', authMiddleware, preferencesRouter);
  app.use('/api', authMiddleware, systemsRouter);
  app.use('/api', authMiddleware, resourcesRouter);
  // The access graph — behind the experimental accessGraph flag, gated per route.
  app.use('/api', authMiddleware, accessGraphRouter);
  app.use('/api', authMiddleware, attributeLabelsRouter);
  app.use('/api', authMiddleware, contextsRouter);
  // Reports — an analyst read surface (it exposes nothing the Contexts page
  // doesn't already show), so plain auth, no admin permission gate.
  app.use('/api', authMiddleware, lookupsRouter);
  app.use('/api', authMiddleware, reportsRouter);
  // Saved views of the standard reports. Reading one is plain auth; writing is
  // gated per route (data.write.reports), for the same reason as below.
  app.use('/api', authMiddleware, reportViewsRouter);
  // Custom reports + the local-model report generator (read-only queries).
  // The experimental-feature gate and the permission gate are applied PER ROUTE
  // inside the router: a requireFeature on this shared '/api' mount would answer
  // 404 for every later route while the feature is off.
  app.use('/api', authMiddleware, nlReportsRouter);
  // Context assistant — builds context trees from search terms, optionally proposed by
  // the same local model. Feature and permission gates per route, as above.
  app.use('/api', authMiddleware, contextAssistantRouter);
  // Context plugins (Admin → Contexts) — admin-only across the board.
  // Permission gates are applied PER ROUTE inside each router (not on the /api
  // mount) — a mount-level requirePermission on the shared '/api' prefix runs
  // for every admin request in mount order, so it would gate unrelated routers'
  // endpoints too. Per-route gates fire only when that router's route matches.
  app.use('/api', authMiddleware, contextPluginsRouter);
  // Role -> permission mapping (Admin → Authentication page). Gated per-route
  // by admin.auth inside the router so it's editable only by someone whose own
  // mapping already grants it.
  app.use('/api', authMiddleware, authRolesRouter);
  // The context-owner access switch on the same page — admin.auth per route.
  app.use('/api', authMiddleware, contextOwnerAccessRouter);
  // adminRouter is a grab-bag of /admin/* endpoints with mixed permission needs
  // (read dashboards, write retention config, toggle feature flags, clean the
  // database, …). Every handler in routes/admin/*.js carries its own gate — none is
  // authentication-only; auth/adminRouteGates.test.js fails on an ungated
  // /admin/* route.
  app.use('/api', authMiddleware, adminRouter);
  app.use('/api', authMiddleware, llmRouter);
  // Risk profile / classifier config is owned by the LLM admin — it drives how
  // risk-scoring prompts are built and which sources they cite. Gated per-route.
  app.use('/api', authMiddleware, riskProfilesRouter);
  // Listing existing runs is read-only; triggering one is admin. Per-handler in the router.
  app.use('/api', authMiddleware, riskScoringRunsRouter);
  app.use('/api', authMiddleware, accountLinkingRouter);
  app.use('/api', authMiddleware, crawlerFilesRouter);
  app.use('/api', authMiddleware, governanceRouter);
  // Bulk list endpoints used by Power Query / BI tools (read API keys honoured)
  app.use('/api', authMiddleware, bulkListsRouter);
  // Auto-update status/intent/log + the admin toggle (admin.systems gated writes)
  app.use('/api', authMiddleware, updatesRouter);
  // Review campaigns (experimental, compositionReview flag; the Reviews tab).
  // Managing is gated per-route on data.write.review-campaigns; what the caller is asked is their own.
  app.use('/api', authMiddleware, reviewCampaignsRouter);
  // Read API token CRUD + Excel workbook download (admin-scoped). Per-handler
  // gates in the router separate "create your own token" (data.export.apikey)
  // from "list/revoke any token in tenant" (admin.read-tokens) and the workbook
  // download (data.export.ui).
  app.use('/api', authMiddleware, dataExportRouter);

  // ─── Crawler & job routes ───────────────────────────────────────
  // Admin crawler management (Entra ID auth) — /api/admin/crawlers/* — gated per-route.
  app.use('/api', authMiddleware, adminCrawlersRouter);
  // Crawler jobs (Entra ID auth) — /api/admin/crawler-jobs/*, /api/admin/status — gated per-route.
  app.use('/api', authMiddleware, jobsRouter);
  // Crawler self-service (API key auth) — /api/crawlers/whoami, /api/crawlers/rotate.
  // The worker data-plane (job claim/complete/phases/fail, ingest) is 503'd
  // mid-migration by the global schemaMigratingGate above; whoami/rotate are
  // allow-listed there so the worker can still authenticate and back off cleanly.
  app.use('/api', crawlerAuthMiddleware, selfServiceCrawlersRouter);
  // Ingest endpoints (API key auth) — /api/ingest/*
  // Ingest body size cap. Crawler chunks at 5,000 records per batch; with
  // extendedAttributes populated (SPs in particular carry appId, tags,
  // servicePrincipalNames, publisherName, etc.) a typical batch can reach
  // 20-30 MB. 50 MB gives ~5x headroom over real-world observed sizes while
  // still keeping a sane upper bound on memory use per request.
  // Crawler authentication runs BEFORE the 50 MB parser so an unauthenticated
  // body is never read (SEC-2026-09 M-04); the second mount below is then a
  // no-op for an already-authenticated request.
  app.use('/api/ingest', crawlerAuthMiddleware, express.json({ limit: '50mb' }));
  app.use('/api', crawlerAuthMiddleware, ingestRouter);

  // In production, serve the frontend build output
  const frontendDist = process.env.FRONTEND_DIST || join(__dirname, '../../frontend/dist');
  app.use(express.static(frontendDist));
  app.get('*path', spaLimiter, (req, res, next) => {
    // Only serve index.html for non-API routes (SPA fallback)
    if (req.path.startsWith('/api')) return next();
    res.sendFile(join(frontendDist, 'index.html'));
  });

  return app;
}
