// Optional-feature flags — one definition shared by every consumer:
//   • GET  /api/features            (app.js)            — what the SPA reads
//   • POST /api/admin/features/toggle (routes/admin/settings.js) — the toggle
//   • server-side guards (e.g. routes/jobs/configs.js)  — enforcement
//
// A flag resolves in two steps: a WorkerConfig row `FEATURE_<KEY>` written by
// the admin toggle wins; otherwise the matching env var is the default. That
// makes an admin's choice survive container restarts while still letting a
// deployment ship a different default via compose.
//
// Adding a flag here is all that's needed — the /api/features payload and the
// set of toggleable feature names are both derived from this table.

export const FEATURE_FLAGS = {
  // Risk scoring is experimental (frozen until it joins the Org Info building
  // blocks) and opt-in on a fresh install: it needs an LLM provider and a risk
  // profile before it produces anything, so default OFF. While off, every
  // risk-scoring and risk-LLM endpoint answers 404 (/risk-scores, /risk-profiles,
  // /risk-classifiers, /risk-scoring, /admin/llm, /admin/risk-profile,
  // /admin/classifiers), the post-crawl run does not start, and entity details
  // and the dashboard carry no risk data. Stored scores are kept, not deleted.
  riskScoring: {
    key: 'RISK_SCORING',
    envDefault: env => env.FEATURE_RISK_SCORING === 'true',
  },
  // Account linking (formerly "account correlation") is on unless explicitly
  // disabled. The legacy key/env var are honoured so upgrades keep their setting.
  accountLinking: {
    key: 'ACCOUNT_LINKING',
    legacyKeys: ['ACCOUNT_CORRELATION'],
    envDefault: env => (env.FEATURE_ACCOUNT_LINKING ?? env.FEATURE_ACCOUNT_CORRELATION) !== 'false',
  },
  // Experimental crawlers: connectors that are built and tested but have had
  // only limited exposure to real-world endpoints. Default OFF — an operator
  // opts in from Admin → Experimental. See docs/reference/experimental-features.md.
  experimentalCrawlers: {
    key: 'EXPERIMENTAL_CRAWLERS',
    envDefault: env => env.FEATURE_EXPERIMENTAL_CRAWLERS === 'true',
  },
  // Matrix sharing (#1166): share a configured matrix with named colleagues who
  // have no Identity Atlas role. New and outward-facing, so it ships switched
  // OFF — an operator opts in from Admin → Experimental. While off, every share
  // endpoint answers 404 (routes/matrix/shares.js), including resolve, so links
  // that were already sent stop opening too.
  matrixSharing: {
    key: 'MATRIX_SHARING',
    envDefault: env => env.FEATURE_MATRIX_SHARING === 'true',
  },
  // Custom reports: analysts build, save and run their own reports, optionally
  // describing them in plain language to a local model. New, and it needs an extra
  // container for the model, so it ships switched OFF — an operator opts in from
  // Admin → Experimental. While off, every /api/nl-reports endpoint answers 404 and
  // saved reports are not listed (they are kept, not deleted).
  customReports: {
    key: 'CUSTOM_REPORTS',
    envDefault: env => env.FEATURE_CUSTOM_REPORTS === 'true',
  },
  // Context assistant: analysts build a context tree from search terms, optionally
  // proposed by the local model that custom reports use. Off by default; while off,
  // every /api/context-assistant endpoint answers 404. Trees already built keep
  // refreshing after each crawl — they are ordinary generated contexts.
  contextAssistant: {
    key: 'CONTEXT_ASSISTANT',
    envDefault: env => env.FEATURE_CONTEXT_ASSISTANT === 'true',
  },
  // MCP server: AI assistants (Claude, ChatGPT, Copilot) read data on behalf of
  // the signed-in user at /mcp. Data leaves for the assistant's vendor, so it is
  // off until an operator switches it on — and it only works while sign-in is
  // on: with auth off there is no user to act for (mcp/auth.js answers 404, and
  // the admin toggle refuses to switch it on).
  mcpServer: {
    key: 'MCP_SERVER',
    envDefault: env => env.FEATURE_MCP_SERVER === 'true',
    requiresAuth: true,
  },
  // Accountables from source owners: the owner a source names for a synced
  // context (by account key or employee number) becomes its Accountable on every
  // sync (ingest/contextOwners.js). On unless explicitly disabled; while off, a
  // sync leaves every Accountable as it is — nothing is set, replaced or removed.
  sourceOwnerAccountables: {
    key: 'SOURCE_OWNER_ACCOUNTABLES',
    envDefault: env => env.FEATURE_SOURCE_OWNER_ACCOUNTABLES !== 'false',
  },
  // …also match by name: an owner the source names only by display name (no
  // account key, employee number or e-mail) is matched to the account with that
  // name. A name is a guess, so OFF unless an operator opts in. The context
  // upload matches its own owners by name regardless — in a preview the analyst
  // sees before anything is written.
  sourceOwnerNameMatch: {
    key: 'SOURCE_OWNER_NAME_MATCH',
    envDefault: env => env.FEATURE_SOURCE_OWNER_NAME_MATCH === 'true',
  },
  // Organisation knowledge: what people say about a unit or an application —
  // interviews and other sources, the claims read from them, contradictions and
  // the decisions on them (docs/architecture/context-interviews.md). New, and it
  // sends text to a model when one is configured, so OFF by default. While off,
  // every claims / interviews endpoint answers 404, member lists carry no claim
  // facts and ignore "marked former" decisions, and the unit page is a plain unit
  // page. Nothing is deleted: switching it back on restores all of it.
  orgKnowledge: {
    key: 'ORG_KNOWLEDGE',
    envDefault: env => env.FEATURE_ORG_KNOWLEDGE === 'true',
  },
  // Analytics profiles + the /api/analytics/v1 aggregate API for Power BI
  // (docs/architecture/analytics-profiles.md). New and outward-facing (read
  // tokens can pull aggregates), so it ships switched OFF; while off every
  // /api/analytics endpoint answers 404. Profiles already saved are kept.
  analytics: {
    key: 'ANALYTICS',
    envDefault: env => env.FEATURE_ANALYTICS === 'true',
  },
  // Composition review: whoever answers for a business role (or holds the
  // certification permission) reviews the role step by step and signs, and the
  // review keeps a snapshot of the role as it was (migrations 116, 120). New, so OFF by
  // default. While off, the role page has no Composition review tab and both
  // /api/access-package/{id}/composition-reviews endpoints answer 404. Reviews
  // already saved are kept, not deleted.
  // The access graph: a detail page's Relationships tab draws the real nodes and
  // typed relationships around the entity (who ends up with it, what it gives)
  // instead of the radial category graph. New and still being shaped, so OFF by
  // default; while off GET /api/access-graph answers 404 and the old graph shows.
  accessGraph: {
    key: 'ACCESS_GRAPH',
    envDefault: env => env.FEATURE_ACCESS_GRAPH === 'true',
  },
  compositionReview: {
    key: 'COMPOSITION_REVIEW',
    envDefault: env => env.FEATURE_COMPOSITION_REVIEW === 'true',
  },
};

// Is organisation knowledge on? One name for the many places that ask.
export const orgKnowledgeEnabled = () => isFeatureEnabled('orgKnowledge');

// Is risk scoring on? One name for the places outside its own routes that ask.
export const riskScoringEnabled = () => isFeatureEnabled('riskScoring');

// WorkerConfig key for a flag name, e.g. 'riskScoring' → 'FEATURE_RISK_SCORING'.
export function workerConfigKey(name) {
  const def = Object.hasOwn(FEATURE_FLAGS, name) ? FEATURE_FLAGS[name] : null;
  return def ? `FEATURE_${def.key}` : null;
}

// Read a stored override. Returns true/false, or null when there is no row
// (or no SQL) and the env-var default should be used instead.
export async function getFeatureOverride(key) {
  if (process.env.USE_SQL !== 'true') return null;
  try {
    const db = await import('./db/connection.js');
    const r = await db.queryOne(
      `SELECT "configValue" FROM "WorkerConfig" WHERE "configKey" = $1`,
      [`FEATURE_${key}`]
    );
    if (!r) return null;
    const v = r.configValue;
    return v === 'true' ? true : v === 'false' ? false : null;
  } catch (err) {
    console.warn(`getFeatureOverride(${key}) failed: ${err.message}`);
    return null;
  }
}

// Resolve one flag to a boolean: stored override (incl. legacy keys) → env default.
export async function isFeatureEnabled(name) {
  const def = Object.hasOwn(FEATURE_FLAGS, name) ? FEATURE_FLAGS[name] : null;
  if (!def) return false;
  let override = await getFeatureOverride(def.key);
  for (const legacy of def.legacyKeys || []) {
    if (override === null) override = await getFeatureOverride(legacy);
  }
  return override !== null ? override : def.envDefault(process.env);
}

// Express middleware: answer 404 unless the flag is on. 404 rather than 403 —
// a switched-off feature does not exist on this install, whoever is asking.
export function requireFeature(name) {
  return async (_req, res, next) => {
    if (await isFeatureEnabled(name)) return next();
    res.status(404).json({ error: 'This feature is not enabled' });
  };
}

// The whole /api/features payload.
export async function readFeatures() {
  const out = {};
  for (const name of Object.keys(FEATURE_FLAGS)) out[name] = await isFeatureEnabled(name);
  return out;
}
