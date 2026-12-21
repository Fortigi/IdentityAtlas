// Admin → Experimental: the FEATURE_* switches for preview features, and the
// request-log controls that go with them. The toggle route lives in
// routes/admin/settings.js, which serves no single tab and stays in the base set.

export default Object.freeze({
  key: 'experimental',
  tab: true,

  permissions: {
    'admin.feature-flags': {
      label: 'Feature flags',
      group: 'Admin',
      description: 'Toggle FEATURE_* flags (risk scoring, account correlation, etc.).',
    },
  },

  gatedEndpoints: {
    'admin.feature-flags': { method: 'POST', path: '/api/admin/features/toggle', body: { key: 'RISK_SCORING', enabled: false } },
  },

  routePermissions: {
    'POST /admin/features/toggle': ['admin.feature-flags'],
    // NOTE: the request log (paths, timings) and its export are open to every role; only
    // clearing and switching it off need admin.feature-flags (SEC-2026-09 L-02).
    'POST /perf/clear': ['admin.feature-flags'],
    'POST /perf/toggle': ['admin.feature-flags'],
  },
});
