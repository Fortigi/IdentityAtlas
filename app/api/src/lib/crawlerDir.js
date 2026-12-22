/**
 * Where the crawler tree (tools/crawlers/) lives at run time — the ONE
 * resolution, shared by the three readers:
 *   crawlerManifests.js    — the crawler.json manifest registry
 *   ingest/vocabularies.js — the closed value lists under shared/vocabularies/
 *   ingest/contextClassification.js — the classification registry under
 *                            shared/classifications/
 *
 * Deliberately dependency-free: the ingest layer must not inherit
 * crawlerManifests.js's import chain (secrets/crawlerSecrets.js → vault.js →
 * db/connection.js, i.e. `pg`). Copying the three-line resolution into the
 * second reader would be exactly the kind of hand-kept copy #1695 removes.
 */
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * The crawler tree, under every layout we ship:
 *   Docker image      — /app/crawlers (COPY'd from tools/crawlers), named by CRAWLER_MANIFESTS_DIR
 *   node launcher     — bundled-scripts/tools/crawlers, via IA_APP_ROOT
 *   repo checkout     — tools/crawlers, relative to this file
 */
export function resolveCrawlerDir(env = process.env) {
  return env.CRAWLER_MANIFESTS_DIR ||
    (env.IA_APP_ROOT
      ? path.join(env.IA_APP_ROOT, 'crawlers')
      : path.resolve(__dirname, '../../../../tools/crawlers'));
}

/** The closed-vocabulary JSON files, under whichever layout is in play. */
export function resolveVocabularyDir(env = process.env) {
  return path.join(resolveCrawlerDir(env), 'shared', 'vocabularies');
}

/**
 * The classification registries — the OPEN vocabularies' per-value knowledge.
 * A sibling of shared/vocabularies/, not a file inside it: those are all one
 * shape, validated as a set against vocabulary.schema.json, and a registry is
 * a different shape with a schema of its own (#1889).
 */
export function resolveClassificationDir(env = process.env) {
  return path.join(resolveCrawlerDir(env), 'shared', 'classifications');
}

export const CRAWLER_MANIFESTS_DIR = resolveCrawlerDir();
