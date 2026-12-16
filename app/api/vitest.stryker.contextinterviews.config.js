// GENERATED from stryker.contextinterviews.config.json by `npm run mutation-scopes:generate`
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
      'src/contexts/interviews/*.test.js',
      'src/routes/contexts/interviews.test.js',
      'src/lib/contextNameMatch.test.js',
      'src/contexts/changeRequests.test.js',
      'src/routes/contexts/changeRequests.test.js',
      'src/lib/orgKnowledge.test.js',
      'src/contexts/orgKnowledge/*.test.js',
      'src/contexts/workbench/*.test.js',
      'src/routes/contexts/workbench.test.js',
      'src/routes/contexts/workbenchInvestigations.test.js',
      'src/contexts/timeline/*.test.js',
      'src/contexts/employmentHistory.test.js',
      'src/contexts/resourceLinks.test.js',
      'src/contexts/contextLinks.test.js',
      'src/contexts/moverSignals.test.js',
      'src/contexts/movers.test.js',
      'src/contexts/reevaluation.test.js',
      'src/history/accessPeriods.test.js',
      'src/history/personHistory.test.js',
    ],
    exclude: ['**/node_modules/**'],
    coverage: { ...base.test.coverage, thresholds: undefined },
  },
});
