import { defineConfig } from 'vitest/config';
import base from './vitest.config.js';

// Vitest config for the reports mutation run (stryker.reports.config.json).
//
// Explicit file list rather than a directory glob, same reason as the sibling stryker vitest
// configs: Stryker copies app/api into a temp sandbox, so a test that reads the real
// filesystem outside it resolves a path that does not exist there, fails the dry run, and
// aborts the whole run before a single mutant is evaluated. Two tests of the reports code
// do exactly that and are therefore left out — reportNames.guard.test.js (it scans app/ui
// as well as app/api) and the contract tests (they need a PostgreSQL container).
//
// Listed instead of excluded: an excluded test that happened to be some mutant's only
// killer would surface as a false survivor, which is worse than measuring less. Every test
// here is a real killer for the five mutated files.

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: [
      'src/reports/export.test.js',
      'src/reports/xlsxPivots.test.js',
      'src/reports/xlsxCharts.test.js',
      'src/reports/humanReview.test.js',
      'src/reports/templates/access-review-adoption.test.js',
      'src/reports/templates/access-reviewer-response.test.js',
      'src/reports/registry.test.js',
      'src/lookups/registry.test.js',
      'src/lookups/sources/accessReviewFields.test.js',
      'src/lookups/sources/resourceContexts.test.js',
      'src/lookups/sources/unitContexts.test.js',
      'src/reports/templates/unit-members.test.js',
      'src/reports/unitClaims.test.js',
      'src/lookups/sources/applicationPermissions.test.js',
      'src/reports/appPermissionRisk.test.js',
      'src/reports/templates/high-risk-application-permissions.test.js',
      'src/reports/appRiskPermissions.test.js',
      'src/reports/appRiskRules.test.js',
      'src/reports/appRiskData.test.js',
      'src/reports/templates/risky-applications.test.js',
      'src/reports/accessReviewFields.test.js',
      'src/reports/attributeColumns.test.js',
      'src/reports/contextDetails.test.js',
      'src/lib/resourceOwners.test.js',
      'src/lib/ownedResources.test.js',
      'src/lib/ownershipTypes.test.js',
      'src/contexts/resourceMemberFacts.test.js',
      'src/routes/lookups.test.js',
      'src/reports/templates/application-access-review.test.js',
      'src/reports/templates/orphaned-accounts.test.js',
      'src/routes/reports.test.js',
      'src/routes/reportViews.test.js',
      'src/reports/views.test.js',
      'src/accountlinking/orphanQuery.test.js',

      'src/contexts/plugins/orphaned-accounts.test.js',
      'src/lib/dateOnly.test.js',
      'src/lib/lastSignInFilter.test.js',
      'src/lib/principalActivity.test.js',
      'src/reports/activityWindow.test.js',
      'src/reports/templates/activityReports.test.js',
      'src/reports/templates/structuralReports.test.js',
      'src/routes/details/userActivity.test.js',
      'src/analytics/aggregator.test.js',
      'src/analytics/catalog.test.js',
      'src/analytics/metadata.test.js',
      'src/analytics/ontologyTerms.test.js',
      'src/analytics/profileSchema.test.js',
      'src/analytics/profileStore.test.js',
      'src/analytics/queries.test.js',
      'src/analytics/shaping.test.js',
      'src/routes/analytics.test.js',
    ],
    exclude: ['**/node_modules/**'],
    coverage: { ...base.test.coverage, thresholds: undefined },
  },
});
