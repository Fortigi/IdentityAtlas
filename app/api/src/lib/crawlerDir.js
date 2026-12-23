/**
 * Where the crawler tree (tools/crawlers/) lives at run time — the ONE
 * resolution, read by crawlerManifests.js (the crawler.json manifest registry).
 *
 * The model data core reads — the closed vocabularies and the classification
 * registries — is NOT in the crawler tree; lib/modelDir.js resolves it (#2039).
 *
 * Deliberately dependency-free, so a reader never inherits crawlerManifests.js's
 * import chain (secrets/crawlerSecrets.js → vault.js → db/connection.js, i.e. `pg`).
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
 * lands on app/api/tools/crawlers, which does not exist, so the manifest
 * registry finds nothing (#1879; lib/modelDir.js walks up for the same
 * reason). Walking up passes through the sandbox and reaches the real tree.
 * Same reasoning as lib/repoRoot.js, with the tree itself as the marker — this
 * module is imported by the server, where repoRoot.js's setup/ marker does not
 * exist.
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

export const CRAWLER_MANIFESTS_DIR = resolveCrawlerDir();
