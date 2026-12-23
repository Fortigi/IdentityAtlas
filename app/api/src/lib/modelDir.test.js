// The one resolution of the model folder (model/ at the repo root): the closed
// vocabularies and the classification registries. Core owns it, so it is found
// on its own — never through the crawler tree (#2039). Each layout we ship is
// asserted here; the loaders then only read files out of whatever this returns.

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { repoRoot } from './repoRoot.js';
import { resolveModelDir, resolveVocabularyDir, resolveClassificationDir, findModelDir, MODEL_TREE } from './modelDir.js';

describe('resolveModelDir', () => {
  it('uses IA_MODEL_DIR verbatim — the Docker images and the node launcher name it', () => {
    expect(resolveModelDir({ IA_MODEL_DIR: '/app/model' })).toBe('/app/model');
  });

  it('ignores the crawler-tree variables: moving the crawlers cannot move the model', () => {
    const dir = resolveModelDir({ CRAWLER_MANIFESTS_DIR: '/app/crawlers', IA_APP_ROOT: '/bundled' });
    expect(dir).toBe(findModelDir());
  });

  it('falls back to the repo checkout, where the files really are', () => {
    const dir = resolveModelDir({});
    expect(path.basename(dir)).toBe(MODEL_TREE);
    expect(existsSync(path.join(dir, 'vocabularies', 'principal-types.json')), dir).toBe(true);
  });
});

describe('the vocabulary and classification folders', () => {
  it('sit side by side under the model folder', () => {
    expect(resolveVocabularyDir({ IA_MODEL_DIR: '/app/model' })).toBe(path.join('/app/model', 'vocabularies'));
    expect(resolveClassificationDir({ IA_MODEL_DIR: '/app/model' })).toBe(path.join('/app/model', 'classifications'));
  });

  it('hold the committed files in the repo checkout', () => {
    expect(existsSync(path.join(resolveVocabularyDir({}), 'principal-types.json'))).toBe(true);
    expect(existsSync(path.join(resolveClassificationDir({}), 'context-types.json'))).toBe(true);
  });
});

// #1879: a counted path (../../../../model) lands inside a Stryker sandbox
// (app/api/.stryker-tmp/sandbox-*/src/lib/), the loaders throw at import and
// the scope's dry run aborts. The walk-up is asserted at that exact depth.
describe('findModelDir walks up instead of counting directories', () => {
  const root = path.join('/checkout');
  const marker = path.join(root, MODEL_TREE, 'vocabularies');
  const onlyTheRealTree = (p) => p === marker;

  it('finds the folder from a sandbox copy nested deeper than the real layout', () => {
    const sandbox = path.join(root, 'app', 'api', '.stryker-tmp', 'sandbox-1234', 'src', 'lib');
    expect(findModelDir(sandbox, onlyTheRealTree)).toBe(path.join(root, MODEL_TREE));
  });

  it('finds it from the web image layout (/app/backend/src/lib → /app/model)', () => {
    const exists = (p) => p === path.join('/app', MODEL_TREE, 'vocabularies');
    expect(findModelDir(path.join('/app', 'backend', 'src', 'lib'), exists)).toBe(path.join('/app', MODEL_TREE));
  });

  it('takes a model/ folder only when it holds vocabularies/', () => {
    const exists = (p) => p === path.join(root, 'app', MODEL_TREE) || p === marker;
    expect(findModelDir(path.join(root, 'app', 'api'), exists)).toBe(path.join(root, MODEL_TREE));
  });

  it('throws naming the folder and IA_MODEL_DIR when there is none above it', () => {
    expect(() => findModelDir(path.join(root, 'app'), () => false))
      .toThrow(/No model[\\/]vocabularies directory at or above.*IA_MODEL_DIR/s);
  });

  it('reaches the committed folder from this file, with no stub at all', () => {
    expect(existsSync(path.join(findModelDir(), 'vocabularies', 'principal-types.json'))).toBe(true);
  });
});

// Every shipped layout has to carry model/ and say where it is; a layout that
// only copies tools/crawlers (as they all did before #2039) starts an API whose
// vocabulary loader throws at import. Asserted on the build files rather than
// assumed. (The worker image is asserted in test/unit/CrawlerVocabulary.Tests.ps1,
// the launcher's environment in app/desktop/launcherConfig.test.js.)
describe('every shipped layout carries the model folder', () => {
  const read = (...p) => readFileSync(path.join(repoRoot(), ...p), 'utf8');

  it('the web image copies it for the UI build and for the API, and names it', () => {
    const dockerfile = read('app', 'api', 'Dockerfile');
    expect(dockerfile).toMatch(/^COPY model \.\/model$/m);
    expect(dockerfile).toMatch(/^COPY model \/app\/model$/m);
    expect(dockerfile).toMatch(/^ENV IA_MODEL_DIR=\/app\/model$/m);
  });

  it('the node launcher stages it for its UI build and in bundled-scripts', () => {
    const build = read('app', 'desktop', 'scripts', 'build-node-launcher.mjs');
    expect(build).toContain("cpSync(join(REPO_ROOT, 'model'), join(UI_BUILD_ROOT, 'model'), { recursive: true });");
    expect(build).toMatch(/for \(const src of \[[^\]]*join\(REPO_ROOT, 'model'\),[^\]]*\]\)/);
  });
});
