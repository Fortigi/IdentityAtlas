// Single source of truth that maps every catalog permission (see permissions.js)
// to HOW it is enforced and a representative protected endpoint.
//
// Consumed by:
//   - auth/permissionMatrix.test.js  — drives the allow/deny enforcement matrix
//     and the catalog-completeness guard.
//   - docs/reference/permissions.md  — kept in sync by docsCoverage.test.js.
//
// THE GUARD: every key in PERMISSIONS must appear in exactly ONE of the three
// maps below, or permissionMatrix.test.js fails. That is what makes it
// impossible to add a new "permission checkbox" without consciously deciding
// (and testing) how it is enforced.

// ── Gated permissions ───────────────────────────────────────────────────────
// Enforced by requirePermission() on one or more routes. For each we record ONE
// representative endpoint the matrix test exercises with an ALLOW token (has the
// permission → not 403) and a DENY token (has every OTHER permission → 403).
// The gate runs before the handler, so the request body only needs to exist for
// body-parsing — a denied request never reaches validation, and an allowed one
// only needs to get PAST the gate (any non-403 status counts).
export const GATED_ENDPOINTS = {
  'data.export.ui':        { method: 'POST', path: '/api/admin/data-export/workbook', body: { name: 'matrix-test' } },
  'data.export.apikey':    { method: 'POST', path: '/api/admin/read-tokens', body: { name: 'matrix-test' } },
  'data.share':            { method: 'POST', path: '/api/matrix/shares', body: { name: 'matrix-test', filter: {} } },
  'data.write.tags':       { method: 'POST', path: '/api/tags', body: { name: 'matrix-test' } },
  'data.write.categories': { method: 'POST', path: '/api/categories', body: { name: 'matrix-test' } },
  // A business role's composition review; the ingested certification decisions stay crawler-auth.
  'data.write.certifications': { method: 'POST', path: '/api/access-package/00000000-0000-0000-0000-000000000000/composition-reviews', body: { steps: [{ step: 'contents', verdict: 'good' }] } },
  'data.write.risk':       { method: 'PUT',  path: '/api/risk-scores/identity/1/override', body: { decision: 'accept' } },
  'data.write.identity':   { method: 'PUT',  path: '/api/identities/00000000-0000-0000-0000-000000000000/members/00000000-0000-0000-0000-000000000000/override', body: { action: 'confirmed' } },
  'admin.crawlers':        { method: 'GET',  path: '/api/admin/crawlers' },
  'admin.systems':         { method: 'PUT',  path: '/api/systems/1', body: {} },
  'data.write.reports':    { method: 'POST', path: '/api/nl-reports/saved' },
  // Asking, as opposed to building. It gates every route that only asks —
  // /api/nl-reports/interpret, run, resolve, status, catalog, lookup and the
  // caller's own conversations. The representative is the conversations list
  // because it answers from the database alone: /status and /interpret reach
  // for the model server, which in a unit test means waiting for a name that
  // does not resolve. That the split between asking and building holds across
  // all of them, in both directions, is asserted separately in
  // permissionMatrix.test.js.
  'data.read.reports':     { method: 'GET',  path: '/api/nl-reports/conversations' },
  'data.write.contexts':   { method: 'POST', path: '/api/context-assistant/evaluate', body: { recipe: {} } },
  // Checked before the analytics feature flag, so an allowed caller gets past
  // the gate (404 while the feature is off) and a denied one gets 403.
  'admin.analytics':       { method: 'POST', path: '/api/analytics/v1/profiles/validate', body: {} },
  'admin.llm':             { method: 'GET',  path: '/api/admin/llm/config' },
  'admin.context-plugins': { method: 'GET',  path: '/api/context-plugins' },
  'admin.csv-import':      { method: 'GET',  path: '/api/admin/crawler-configs/1/files' },
  'admin.read-tokens':     { method: 'GET',  path: '/api/admin/read-tokens' },
  'data.write.review-campaigns': { method: 'GET', path: '/api/review-campaigns' },
  'admin.feature-flags':   { method: 'POST', path: '/api/admin/features/toggle', body: { key: 'RISK_SCORING', enabled: false } },
  'admin.auth':            { method: 'GET',  path: '/api/admin/roles' },
  // The MCP endpoint lives outside /api and checks the token itself
  // (mcp/auth.js): it also needs the Mcp.Read scope and the mcpServer feature,
  // both of which permissionMatrix.test.js provides.
  'mcp.use':               {
    method: 'POST', path: '/mcp',
    body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'matrix-test', version: '1' } } },
  },
};

// ── Implicit permissions ────────────────────────────────────────────────────
// Not enforced by a requirePermission() gate but by a different mechanism.
// `data.read` is the "can sign in at all" permission: enforced as
// implicit: any caller who holds at least one permission can read (a caller
// with none is refused by authMiddleware — F-01), and read-only API
// tokens (fgr_) are granted it implicitly in middleware/auth.js. The matrix
// test verifies it by confirming an UNauthenticated request is rejected (401).
export const IMPLICIT_PERMISSIONS = {
  'data.read': {
    reason: 'Implicit: any caller holding at least one permission can read (a caller with none is refused outright), and fgr_ read tokens are granted it implicitly. No requirePermission gate.',
    probe: { method: 'GET', path: '/api/permissions' },
  },
};

// ── Reserved permissions ────────────────────────────────────────────────────
// In the catalog (and shown as a checkbox in the Admin → Roles matrix) but not
// yet wired to any endpoint. If you add an endpoint that should enforce one of
// these, MOVE it to GATED_ENDPOINTS with a representative route so the matrix
// test starts covering it.
export const RESERVED_PERMISSIONS = {};
