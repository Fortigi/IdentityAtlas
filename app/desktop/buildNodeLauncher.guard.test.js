// Guard: a package the API's dependencies require only optionally, and that is
// not installed, is marked --external in the portable build.
//
// esbuild (scripts/build-node-launcher.mjs) fails on any require() it cannot
// resolve, even one inside a code path we never run. unzipper 0.12 (forced by
// the GHSA-2756-j7rr-9464 override, #1793) requires @aws-sdk/client-s3 to open a
// ZIP stored in S3; the SDK is not a dependency, so every portable build failed
// until it was marked external. Docker runs the sources unbundled and never
// noticed.
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const API_MODULES = join(import.meta.dirname, '..', 'api', 'node_modules');
const BUILD_SCRIPT = readFileSync(join(import.meta.dirname, 'scripts', 'build-node-launcher.mjs'), 'utf8');

// [the dependency file that requires it, the optional package]
const OPTIONAL_REQUIRES = [
  ['unzipper/lib/Open/index.js', '@aws-sdk/client-s3'],
];

describe('portable build externals', () => {
  it.each(OPTIONAL_REQUIRES)('%s requires %s, which is not installed, so the bundle leaves it external', (file, pkg) => {
    const source = readFileSync(join(API_MODULES, file), 'utf8');
    expect(source).toContain(`require('${pkg}')`);
    expect(existsSync(join(API_MODULES, pkg))).toBe(false);
    expect(BUILD_SCRIPT).toContain(`--external:${pkg}`);
  });
});
