/**
 * Where the model data (model/ at the repo root) lives at run time — the ONE
 * resolution, shared by its readers:
 *   ingest/vocabularies.js          — the closed value lists under vocabularies/
 *   ingest/contextClassification.js — the classification registry under
 *                                     classifications/
 *
 * Core owns this data; crawlers read it too, but it is not part of the crawler
 * tree, so a change to how crawlers are packaged cannot change how the API
 * learns its own principal types or context categories (#2039).
 *
 * Deliberately dependency-free, like lib/crawlerDir.js: the ingest layer must
 * not inherit an import chain that reaches `pg`.
 */
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const MODEL_TREE = 'model';

/**
 * The checkout's model folder, found by walking UP from `start` — NOT by
 * counting directories. Stryker copies app/api into a sandbox under
 * app/api/.stryker-tmp and runs the tests there; a counted path lands inside
 * the sandbox, the vocabulary loader throws at import and the scope's dry run
 * aborts before a mutant runs (#1879). Walking up passes through the sandbox
 * and reaches the real folder. The marker is model/vocabularies, not model/
 * alone, so an unrelated directory called model on the way up is not taken for
 * it.
 */
export function findModelDir(start = __dirname, exists = existsSync) {
  let dir = path.resolve(start);
  for (;;) {
    if (exists(path.join(dir, MODEL_TREE, 'vocabularies'))) return path.join(dir, MODEL_TREE);
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(`No ${path.join(MODEL_TREE, 'vocabularies')} directory at or above ${start}. Set IA_MODEL_DIR to say where the model folder lives.`);
    }
    dir = parent;
  }
}

/**
 * The model folder, under every layout we ship:
 *   Docker web image — /app/model, named by IA_MODEL_DIR
 *   node launcher    — bundled-scripts/model, named by IA_MODEL_DIR (the API
 *                      runs as one esbuild bundle, so there is no source tree
 *                      to walk up from)
 *   repo checkout    — model/, found by walking up from this file (also what a
 *                      Stryker sandbox reaches)
 */
export function resolveModelDir(env = process.env) {
  return env.IA_MODEL_DIR || findModelDir();
}

/** The closed-vocabulary JSON files, under whichever layout is in play. */
export function resolveVocabularyDir(env = process.env) {
  return path.join(resolveModelDir(env), 'vocabularies');
}

/**
 * The classification registries — the OPEN vocabularies' per-value knowledge.
 * A sibling of vocabularies/, not a file inside it: those are all one shape,
 * validated as a set against vocabulary.schema.json, and a registry is a
 * different shape with a schema of its own (#1889).
 */
export function resolveClassificationDir(env = process.env) {
  return path.join(resolveModelDir(env), 'classifications');
}
