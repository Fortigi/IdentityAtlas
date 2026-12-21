// Admin → Data: Power Query export, read API keys, history retention and
// cleaning the database. Its router (features/data/router.js) serves
// /api/admin/clean-database and /api/admin/history-retention; the read-token and
// workbook endpoints live in routes/readTokens.js and routes/dataExport.js.

export default Object.freeze({
  key: 'data',
  tab: true,
  router: true,

  permissions: {
    'admin.systems': {
      label: 'Systems configuration',
      group: 'Admin',
      description: 'Add, edit, remove connected systems and assign owners.',
    },
    'admin.read-tokens': {
      label: 'Manage read API keys',
      group: 'Admin',
      description: 'List and revoke existing fgr_ read tokens that other people minted.',
    },
  },

  gatedEndpoints: {
    'admin.systems': { method: 'PUT', path: '/api/systems/1', body: {} },
    'admin.read-tokens': { method: 'GET', path: '/api/admin/read-tokens' },
  },

  routePermissions: {
    // Reads only the dialog text (what a clean removes and keeps); same gate as the clean.
    'GET /admin/clean-database/plan': ['admin.systems'],
    // NOTE: wiping all identity data needs only Systems configuration.
    'POST /admin/clean-database': ['admin.systems'],
    'GET /admin/history-retention': ['admin.systems'],
    'PUT /admin/history-retention': ['admin.systems'],
    'POST /admin/history-retention/prune': ['admin.systems'],
    'GET /admin/read-tokens': ['admin.read-tokens'],
    'POST /admin/read-tokens': ['data.export.apikey'],
    'DELETE /admin/read-tokens/:id': ['admin.read-tokens'],
    'POST /admin/data-export/workbook': ['data.export.ui'],
  },
});
