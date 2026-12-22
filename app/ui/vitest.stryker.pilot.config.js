// GENERATED from stryker.pilot.config.json by `npm run mutation-scopes:generate`
// (app/api). Do not edit: that file's `tests` list is the one declaration of what
// runs against its `mutate` list, and its `tests_comment` says why.
//
// A narrow include, not a growing exclude list: Stryker runs in a sandbox copy of
// app/ui, where a test reading files outside it fails the dry run, and an
// excluded test that was some mutant's only killer would read as a false survivor.
//
// Standalone rather than spreading vite.config.js: its include reaches
// ../../tools/crawlers/**, outside the sandbox, and its tailwind plugin is a
// build concern the mutation run does not need.

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync } from 'fs';
import path from 'path';

// '@crawlers' IS needed: utils/contextClassification.js imports the context
// classification registry from tools/crawlers/shared/classifications/ (#1889).
// The sandbox is a copy of app/ui alone, so a counted path lands inside it and
// resolves nothing — walk up to the real checkout instead, which is the same
// directory in a checkout and from inside .stryker-tmp/sandbox-*/.
function crawlerDir() {
  let dir = import.meta.dirname;
  for (;;) {
    const candidate = path.join(dir, 'tools', 'crawlers');
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('No tools/crawlers at or above ' + import.meta.dirname);
    dir = parent;
  }
}

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@ui': path.resolve(import.meta.dirname, 'src'), '@crawlers': crawlerDir() },
  },
  test: {
    include: [
      'src/auth/usePermissions.test.jsx',
      'src/auth/authFetchHeaders.test.js',
      'src/auth/authMeState.test.js',
      'src/utils/matrixFilter.test.js',
      'src/components/shared/sharedSnapshot.test.js',
      'src/hooks/useHashPage.test.jsx',
      'src/hooks/useFeatureToggle.test.jsx',
      'src/hooks/useCanShareMatrix.test.jsx',
      'src/components/crawler/saveCrawlerConfig.test.js',
      'src/components/crawler/crawlerWizardHooks.test.jsx',
      'src/components/crawler/wizardSteps.test.jsx',
      'src/utils/attributeLabels.test.js',
      'src/hooks/useAttributeLabels.test.jsx',
      'src/components/matrix/shareState.test.js',
      'src/components/matrix/useSavedMatrixNaming.test.js',
      'src/components/matrix/sortStepState.test.js',
      'src/components/matrix/saveStepState.test.js',
      'src/components/matrix/matrixRequests.test.js',
      'src/components/matrix/matrixHistoryText.test.js',
      'src/components/inputs/PeoplePicker.mount.test.jsx',
      'src/utils/exportRotatedToExcel.test.js',
      'src/components/admin/relativePermissionsGrid.helpers.test.js',
      'src/components/matrix/openMatrixListModel.test.js',
      'src/hooks/useRecordMatrixOpened.test.jsx',
      'src/components/matrix/matrixHealthText.test.js',
      'src/utils/cssTokens.test.js',
      'src/__tests__/themeTokens.guard.test.js',
    ],
    exclude: ['**/node_modules/**'],
    // As in vite.config.js: utils/themeTokens.js reads `index.css?raw`.
    css: { include: [/\.css\?raw$/] },
  },
});
