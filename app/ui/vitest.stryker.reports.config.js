// GENERATED from stryker.reports.config.json by `npm run mutation-scopes:generate`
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
//
// '@crawlers' IS carried over, because a src/ module reads the closed
// vocabularies from it (utils/principalTypeRegistry.js). Resolved by walking
// up to the checkout root rather than by counting directories: Stryker runs
// in app/ui/.stryker-tmp/sandbox-*/, where a counted ../../tools/crawlers
// lands inside the sandbox and the import fails the dry run (#1879).

import { existsSync } from 'fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const checkoutRoot = (dir) => {
  for (;;) {
    if (existsSync(path.join(dir, 'setup', 'IdentityAtlas.psd1'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('No Identity Atlas checkout at or above ' + import.meta.dirname);
    dir = parent;
  }
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@ui': path.resolve(import.meta.dirname, 'src'),
      '@crawlers': path.join(checkoutRoot(import.meta.dirname), 'tools', 'crawlers'),
    },
  },
  test: {
    include: [
      'src/components/ReportsPage.mount.test.jsx',
      'src/components/inputs/EntityLookup.mount.test.jsx',
      'src/components/reports/ListReportRenderer.mount.test.jsx',
      'src/components/reports/ReportViewPage.mount.test.jsx',
      'src/components/reports/formRenderers.test.js',
      'src/components/reports/reportExport.test.js',
      'src/utils/download.test.js',
      'src/components/reports/ask/CompareCondition.test.js',
      'src/components/reports/ask/CompareCondition.mount.test.jsx',
      'src/components/reports/ask/ConfirmChoices.mount.test.jsx',
      'src/components/reports/ask/SpecEditor.mount.test.jsx',
      'src/hooks/useCanBuildReports.test.js',
      'src/components/reports/ask/AskAssistant.mount.test.jsx',
      'src/components/reports/ask/AskAssistant.text.test.js',
      'src/components/reports/ask/useAskConversation.test.jsx',
      'src/components/reports/ask/useReportPreview.test.jsx',
      'src/components/reports/ask/useSavedReportActions.test.jsx',
      'src/components/SchemaConfigForm.mount.test.jsx',
      'src/components/UserActivitySection.mount.test.jsx',
      'src/components/reports/ReportNotices.mount.test.jsx',
      'src/components/reports/reportParams.test.js',
      'src/components/reports/ReportViewWizard.mount.test.jsx',
      'src/components/reports/reportViewSteps.test.js',
      'src/components/reports/ReportSummary.mount.test.jsx',
      'src/components/reports/summaryData.test.js',
      'src/components/ColumnField.helpers.test.js',
      'src/components/ColumnField.mount.test.jsx',
      'src/components/inputs/LookupColumnField.mount.test.jsx',
    ],
    exclude: ['**/node_modules/**'],
    // As in vite.config.js: utils/themeTokens.js reads `index.css?raw`.
    css: { include: [/\.css\?raw$/] },
  },
});
