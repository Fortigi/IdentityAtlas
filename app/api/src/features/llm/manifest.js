// Admin → Risk Scoring LLM: the model provider risk scoring uses.
//
// The routers live in routes/llm.js and routes/nlReports.js, mounted on /api
// directly, so this feature declares no router of its own.

export default Object.freeze({
  key: 'llm',
  tab: true,

  permissions: {
    'admin.llm': {
      label: 'LLM configuration',
      group: 'Admin',
      description: 'Configure the LLM provider and model used for risk scoring.',
    },
  },

  gatedEndpoints: {
    'admin.llm': { method: 'GET', path: '/api/admin/llm/config' },
  },

  routePermissions: {
    'GET /admin/llm/config': ['admin.llm'],
    'PUT /admin/llm/config': ['admin.llm'],
    'DELETE /admin/llm/config': ['admin.llm'],
    'POST /admin/llm/test': ['admin.llm'],
    'POST /admin/llm/models': ['admin.llm'],
    'GET /admin/llm/status': ['admin.llm'],
    'GET /admin/nl-reports/config': ['admin.llm'],
    'PUT /admin/nl-reports/config': ['admin.llm'],
  },
});
