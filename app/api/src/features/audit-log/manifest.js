// Admin → Audit Log: who signed in and what they did.
//
// The proving feature of the admin-feature registry (#2023): its permission, its
// four routes, its router, its sub-tab, its table and its clean-database seed row
// are all declared here (and, for the tab and page, in the matching UI half at
// app/ui/src/components/admin/features/audit-log.js) instead of in nine central
// lists.

export default Object.freeze({
  key: 'audit-log',
  tab: true,
  router: true,

  permissions: {
    'admin.audit-log': {
      label: 'Audit log',
      group: 'Admin',
      description: 'See what people did in Identity Atlas (who signed in, what they changed and, when reads are recorded, what they looked at), and choose how much is recorded and for how long.',
    },
  },

  gatedEndpoints: {
    'admin.audit-log': { method: 'GET', path: '/api/admin/audit-log' },
  },

  routePermissions: {
    'GET /admin/audit-log': ['admin.audit-log'],
    'GET /admin/audit-log/users': ['admin.audit-log'],
    'GET /admin/audit-log/settings': ['admin.audit-log'],
    'PUT /admin/audit-log/settings': ['admin.audit-log'],
  },

  tables: [
    { table: 'AuditLog', label: 'audit', group: 'audit', reason: 'What people did in Identity Atlas: sign-ins, changes and (when recorded) reads.' },
  ],

  async seed({ q, mark }) {
    await q(
      `INSERT INTO "AuditLog" ("userName","actorType",kind,method,path) VALUES ($1,'user','write','POST','/api/tags')`,
      [mark]);
    return [{ table: 'AuditLog', where: '"userName" = $1', params: [mark], expect: 'kept' }];
  },
});
