// Admin → Authentication: single sign-on configuration and the role → permission
// mapping behind it (the Roles & Permissions sub-tab is its own feature).
//
// The routers live in routes/authRoles.js and routes/admin/settings.js, so this
// feature declares no router of its own.

export default Object.freeze({
  key: 'auth',
  tab: true,

  permissions: {
    'admin.auth': {
      label: 'Authentication & roles',
      group: 'Admin',
      description: 'Edit role → permission mapping (this very page). Required to avoid locking yourself out.',
    },
  },

  gatedEndpoints: {
    'admin.auth': { method: 'GET', path: '/api/admin/roles' },
  },

  routePermissions: {
    'GET /admin/roles': ['admin.auth'],
    'GET /admin/roles/audit': ['admin.auth'],
    'PUT /admin/roles': ['admin.auth'],
    'DELETE /admin/roles': ['admin.auth'],
    'GET /admin/context-owner-access': ['admin.auth'],
    'PUT /admin/context-owner-access': ['admin.auth'],
    'GET /admin/auth-settings': ['admin.auth'],
  },

  tables: [
    { table: 'AuthRoleChangeLog', label: 'audit', group: 'audit', reason: 'Role-mapping changes.' },
  ],

  async seed({ q, mark }) {
    await q(`INSERT INTO "AuthRoleChangeLog" (action) VALUES ($1)`, [mark]);
    return [{ table: 'AuthRoleChangeLog', where: 'action = $1', params: [mark], expect: 'kept' }];
  },
});
