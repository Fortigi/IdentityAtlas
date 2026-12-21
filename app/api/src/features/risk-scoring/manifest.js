// Admin → Risk Scoring: the risk profile, the classifiers and on-demand runs.
//
// Gated on admin.crawlers (running a scoring job) and admin.llm (the profile and
// classifier wizard); both permissions are owned by the Crawlers and
// Risk Scoring LLM features, so this one declares none of its own.

export default Object.freeze({
  key: 'risk-scoring',
  tab: true,
  router: true,

  routePermissions: {
    'GET /admin/risk-profile': ['admin.crawlers', 'admin.llm'],
    'GET /admin/classifiers': ['admin.crawlers', 'admin.llm'],
    'POST /risk-scoring/runs': ['admin.crawlers'],
    'POST /risk-profiles/scrape': ['admin.llm'],
    'POST /risk-profiles/generate': ['admin.llm'],
    'POST /risk-profiles/refine': ['admin.llm'],
    'POST /risk-profiles': ['admin.llm'],
    'GET /risk-profiles': ['admin.llm'],
    'GET /risk-profiles/scraper-credentials': ['admin.llm'],
    'POST /risk-profiles/scraper-credentials': ['admin.llm'],
    'DELETE /risk-profiles/scraper-credentials/:id': ['admin.llm'],
    'GET /risk-profiles/:id': ['admin.llm'],
    'POST /risk-profiles/:id/activate': ['admin.llm'],
    'DELETE /risk-profiles/:id': ['admin.llm'],
    'POST /risk-classifiers/generate': ['admin.llm'],
    'POST /risk-classifiers': ['admin.llm'],
    'GET /risk-classifiers': ['admin.llm'],
    'GET /risk-classifiers/:id': ['admin.llm'],
    'POST /risk-classifiers/:id/activate': ['admin.llm'],
    'DELETE /risk-classifiers/:id': ['admin.llm'],
  },

  // Seeded by the base clean-database seed: the derived ScoringRuns rows it owns
  // hang off the profile and classifier rows, so the base seed needs their ids.
  tables: [
    { table: 'RiskProfiles', label: 'config', group: 'riskRules', reason: 'Risk profiles.' },
    { table: 'RiskClassifiers', label: 'config', group: 'riskRules', reason: 'Risk classifiers.' },
    { table: 'GraphRiskProfiles', label: 'config', group: 'riskRules', reason: 'Legacy risk profiles.' },
    { table: 'GraphRiskClassifiers', label: 'config', group: 'riskRules', reason: 'Legacy risk classifiers.' },
  ],
});
