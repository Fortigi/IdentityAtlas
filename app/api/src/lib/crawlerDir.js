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
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const CRAWLER_TREE = path.join('tools', 'crawlers');

/**
 * The checkout's crawler tree, found by walking UP from `start` — NOT by
 * counting directories (`../../../../tools/crawlers`). A counted path is only
 * right while this file sits exactly that deep: Stryker copies app/api into a
 * sandbox under app/api/.stryker-tmp and runs the tests there, where the count
 * lands on app/api/tools/crawlers, which does not exist. ingest/vocabularies.js
 * then throws at import and the whole scope's dry run aborts before a mutant
 * runs (#1879). Walking up passes through the sandbox and reaches the real
 * tree, so both read the same files. Same reasoning as lib/repoRoot.js, with
 * the tree itself as the marker — this module is imported by the server, where
 * repoRoot.js's setup/ marker does not exist.
 */
export function findCrawlerDir(start = __dirname, exists = existsSync) {
  let dir = path.resolve(start);
  for (;;) {
    const candidate = path.join(dir, CRAWLER_TREE);
    if (exists(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`No ${CRAWLER_TREE} directory at or above ${start}. Set CRAWLER_MANIFESTS_DIR or IA_APP_ROOT to say where the crawler tree lives.`);
    }
    dir = parent;
  }
}

/**
 * The crawler tree, under every layout we ship:
 *   Docker image      — /app/crawlers (COPY'd from tools/crawlers), named by CRAWLER_MANIFESTS_DIR
 *   node launcher     — bundled-scripts/tools/crawlers, via IA_APP_ROOT
 *   repo checkout     — tools/crawlers, found by walking up from this file
 */
export function resolveCrawlerDir(env = process.env) {
  return env.CRAWLER_MANIFESTS_DIR ||
    (env.IA_APP_ROOT
      ? path.join(env.IA_APP_ROOT, 'crawlers')
      : findCrawlerDir());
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
