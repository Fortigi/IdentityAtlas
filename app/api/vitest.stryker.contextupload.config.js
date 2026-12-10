// GENERATED from stryker.contextupload.config.json by `npm run mutation-scopes:generate`
// (app/api). Do not edit: that file's `tests` list is the one declaration of what
// runs against its `mutate` list, and its `tests_comment` says why.
//
// A narrow include, not a growing exclude list: Stryker runs in a sandbox copy of
// app/api, where a test reading files outside it fails the dry run, and an
// excluded test that was some mutant's only killer would read as a false survivor.

import { defineConfig } from 'vitest/config';
import base from './vitest.config.js';

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: [
      'src/contexts/upload/*.test.js',
      'src/routes/contexts/uploads.test.js',
      'src/lib/nameMatch.test.js',
      'src/routes/contexts/roleNames.test.js',
      'src/routes/contexts/groupedUnits.test.js',
      'src/contexts/sameUnit.test.js',
      'src/contexts/unitKinds.test.js',
      'src/contexts/unitAccess.test.js',
      'src/routes/contexts/unitAccess.test.js',
    ],
    exclude: ['**/node_modules/**'],
    coverage: { ...base.test.coverage, thresholds: undefined },
  },
});
