// `npm run mutation-scopes:check` / `npm run mutation-scopes:generate` (app/api).
//
//   check     exit 1 when a stryker.<scope>.config.json is malformed, so its
//             vitest.stryker.<scope>.config.js could not be generated. It does NOT
//             look at the generated files: they are git-ignored and produced just
//             before a run (#1883), so there is no committed copy to be stale.
//   generate  write the missing and changed vitest.stryker.<scope>.config.js files
//             from the declarations. Every `test:mutation:<scope>` script and the
//             weekly js-mutation.yml run it before Stryker.

import { writeFileSync } from 'fs';
import { join } from 'path';
import { pathToFileURL } from 'url';
import { plan } from './scopes.js';
import { repoRoot } from '../lib/repoRoot.js';

const USAGE = 'usage: node src/mutationScopes/cli.js <check|generate>';

function writeStale(root, stale, io) {
  for (const { path, text } of stale) {
    writeFileSync(join(root, path), text);
    io.log(`updated ${path}`);
  }
}

/** CLI entry point; returns the process exit code. */
export function main(argv, io = console, root = repoRoot()) {
  const cmd = argv[0];
  if (cmd !== 'check' && cmd !== 'generate') {
    io.error(USAGE);
    return 2;
  }
  const { scopes, errors, stale } = plan(root);
  if (cmd === 'generate') writeStale(root, stale, io);
  if (errors.length) {
    io.error(`Mutation scope check failed — ${errors.length} finding(s):\n${errors.map(p => `  ${p}`).join('\n')}`);
    return 1;
  }
  if (cmd === 'check') io.log(`All ${scopes.length} mutation scope declarations are valid.`);
  else io.log(stale.length ? `Generated ${stale.length} file(s) for ${scopes.length} scope(s).` : `All ${scopes.length} mutation scopes are up to date.`);
  return 0;
}

/* v8 ignore next 3 -- the process entry point; main() itself is tested */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
