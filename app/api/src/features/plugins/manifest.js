// Admin → Plugins: the context-algorithm plugins, their configured trees and
// their ad-hoc runs. The router lives in routes/contextPlugins.js, mounted on
// /api directly.

export default Object.freeze({
  key: 'plugins',
  tab: true,

  permissions: {
    'admin.context-plugins': {
      label: 'Context plugins',
      group: 'Admin',
      description: 'Run and configure context-algorithm plugins (clustering, manager-hierarchy, etc.).',
    },
  },

  gatedEndpoints: {
    'admin.context-plugins': { method: 'GET', path: '/api/context-plugins' },
  },

  routePermissions: {
    'GET /context-plugins': ['admin.context-plugins'],
    'GET /context-plugins/principal-attributes': ['admin.context-plugins'],
    'GET /context-plugins/tree-settings/:key': ['admin.context-plugins'],
    'POST /context-plugins/:name/dry-run': ['admin.context-plugins'],
    'POST /context-plugins/:name/run': ['admin.context-plugins'],
    'GET /context-plugins/trees': ['admin.context-plugins'],
    'DELETE /context-plugins/trees': ['admin.context-plugins'],
  },

  // ContextAlgorithms is seeded by the base clean-database seed: the derived
  // ContextAlgorithmRuns and generated Contexts rows it owns hang off that row,
  // and the base seed needs its id to write them.
  tables: [
    { table: 'ContextAlgorithms', label: 'config', group: 'settings', reason: 'The context-plugin registry and whether each plugin is enabled.' },
  ],
});
