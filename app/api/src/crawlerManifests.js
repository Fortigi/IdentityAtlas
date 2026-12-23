/**
 * Crawler manifest registry — scans each tools/crawlers/<type>/crawler.json
 * once at startup. Shared by routes/jobs.js (job dispatch, discover.js
 * loading) and routes/crawlerFiles.js (file-upload support, schema
 * templates), which would otherwise need to import from each other
 * circularly to share this.
 */
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import Ajv from 'ajv';
import { vaultedConfigFields, CONFIG_SECRET_FIELDS } from './secrets/crawlerSecrets.js';
import { vocabulary } from './ingest/vocabularies.js';
import { CRAWLER_MANIFESTS_DIR } from './lib/crawlerDir.js';

// Where the manifests live (Docker /app/crawlers, node launcher, repo checkout)
// is resolved by lib/crawlerDir.js. The vocabularies the markers below expand
// are not in that tree: ingest/vocabularies.js reads them from model/ (#2039).
// Re-exported for routes/jobs.js and routes/crawlerFiles.js.
export { CRAWLER_MANIFESTS_DIR };

const _ajv = new Ajv({ allErrors: true });
// Null-prototype maps: lookups are keyed by request-supplied type names, and an
// inherited name such as `constructor` must not resolve (SEC-2026-09 L-15).
export const _crawlerManifests = Object.create(null);   // type → manifest object
const _configValidators = Object.create(null);          // type → compiled ajv validator (or null)

// A `{"$vocab": "<list>"}` marker stands for the whole of a closed vocabulary
// (model/vocabularies/), so a crawler's configSchema references
// a list instead of carrying a hand-kept copy of it. Expanded HERE and nowhere
// else (#1695 D1/D6), before ajv compiles the schema, in canonical list order.
// A marker naming no list throws, which the per-manifest catch below turns into
// a skipped manifest and a warning — the existing path for a broken manifest.
export function expandVocabularyMarkers(node) {
  if (Array.isArray(node)) return node.map(expandVocabularyMarkers);
  if (!node || typeof node !== 'object') return node;
  if ('$vocab' in node) {
    const keys = Object.keys(node);
    if (keys.length !== 1 || typeof node.$vocab !== 'string') {
      throw new Error(`a $vocab marker must be exactly {"$vocab": "<list>"}, got ${JSON.stringify(node)}`);
    }
    return [...vocabulary(node.$vocab)];
  }
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, expandVocabularyMarkers(v)]));
}

try {
  for (const dir of readdirSync(CRAWLER_MANIFESTS_DIR, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const mPath = path.join(CRAWLER_MANIFESTS_DIR, dir.name, 'crawler.json');
    try {
      const manifest = expandVocabularyMarkers(JSON.parse(readFileSync(mPath, 'utf8')));
      _crawlerManifests[manifest.type] = manifest;
      _configValidators[manifest.type] = manifest.configSchema
        ? _ajv.compile(manifest.configSchema) : null;
    } catch (e) { console.warn(`Crawler manifest skipped (${mPath}): ${e.message}`); }
  }
} catch (e) { console.error(`Crawler manifests directory not accessible (${CRAWLER_MANIFESTS_DIR}): ${e.message}`); }

export const VALID_JOB_TYPES = Object.keys(_crawlerManifests);

// ── Manifest-driven type behaviours ─────────────────────────────────────────
// Core code (routes/jobs.js, routes/crawlers.js) must never branch on a
// hardcoded crawler-type string — a crawler stays fully described by its own
// tools/crawlers/<type>/crawler.json. These helpers read capability flags from
// the manifest so the core carries no per-type knowledge. (See issue #368.)

// A "singleton job" type may have at most one queued/running job at a time —
// a second concurrent run is meaningless (the demo data generator sets this).
// Manifest: `"singletonJob": true`.
export function isSingletonJob(type) {
  return !!_crawlerManifests[type]?.singletonJob;
}

// A "push-mode" type receives data via the Ingest API instead of a scheduled
// pull job. It is registered by issuing a Crawlers API-key row paired with a
// CrawlerConfigs card; either delete path unwinds the other row. Manifest:
// `"pushMode": true`. See tools/crawlers/CLAUDE.md → "Push-mode crawler types".
export function isPushModeType(type) {
  return !!_crawlerManifests[type]?.pushMode;
}

// An "experimental" crawler type is built and tested (unit + CI, against a mock
// endpoint) but has had only limited exposure to real-world service providers.
// It stays hidden from the Add-Crawler picker, and creating a config for it is
// refused, unless the `experimentalCrawlers` feature flag is on. An already
// configured experimental crawler keeps running either way — turning the flag
// off stops new ones being added, it does not disable what exists. Manifest:
// `"experimental": true`. See docs/reference/experimental-features.md.
export function isExperimentalType(type) {
  return !!_crawlerManifests[type]?.experimental;
}

// The crawler type that backs API-key registrations (POST /admin/crawlers).
// Resolved from the manifest flag so the endpoint carries no hardcoded type.
// Returns null if no push-mode crawler is installed.
export function getPushModeType() {
  return Object.keys(_crawlerManifests).find(t => _crawlerManifests[t].pushMode) ?? null;
}

// Config fields that hold a URL the crawler (or its discover handler) will send
// credentials to. The API runs the SSRF guard over each of them before a config
// is saved or a job is queued (SEC-2026-09 M-03); the worker checks them again at
// connect time. Manifest: `"urlFields": ["baseUrl", "tokenEndpoint"]`.
export function getUrlFields(type) {
  const fields = _crawlerManifests[type]?.urlFields;
  return Array.isArray(fields) ? fields.filter(f => typeof f === 'string') : [];
}

export function validateCrawlerConfig(type, config) {
  const validate = _configValidators[type];
  if (!validate) return null;
  if (validate(config ?? {})) return null;
  return _ajv.errorsText(validate.errors, { separator: '; ' });
}

// Some crawler types declare credential fields as schema-required (directly,
// like entra-id's clientSecret, or conditionally via an authMethod
// allOf/if-then — omada, midPoint, OData and SCIM require clientSecret /
// password / apiToken / cookieString depending on the auth method). But every
// credential field is deliberately stripped out of CrawlerConfigs.config once
// saved — it lives only in the secrets vault (see secrets/crawlerSecrets.js) —
// so a config freshly loaded from storage (an edit, a "Run Now", a scheduled
// run) never has it, and a plain validateCrawlerConfig() call on that config
// fails the `required` check even though credentials are genuinely present.
// Any caller validating a config that came from storage rather than a fresh
// wizard submission must call this instead, passing the configId so the vault
// can be checked. No crawler-type branching here.
const VAULTED_SECRET_PLACEHOLDER = '__vaulted-secret-present__';

// The credential fields the validation error names that the config lacks.
function missingCredentialFields(config, err) {
  return CONFIG_SECRET_FIELDS.filter(f => !config[f] && err.includes(f));
}

export async function validateStoredCrawlerConfig(type, config, configId) {
  const err = validateCrawlerConfig(type, config);
  if (!err || !configId || !config) return err;
  // Only worth a vault round-trip if a credential field is plausibly the
  // reason this failed — every other failure keeps the cheap synchronous path.
  const missing = missingCredentialFields(config, err);
  if (missing.length === 0) return err;
  const vaulted = await vaultedConfigFields(configId);
  const fill = missing.filter(f => vaulted.includes(f));
  if (fill.length === 0) return err;
  const withPlaceholders = { ...config };
  for (const f of fill) withPlaceholders[f] = VAULTED_SECRET_PLACEHOLDER;
  return validateCrawlerConfig(type, withPlaceholders);
}
