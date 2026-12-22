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
