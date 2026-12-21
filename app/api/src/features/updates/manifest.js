// Admin → Updates: automatic updates and the version history. Gated on
// admin.systems (owned by the Data feature); the router lives in
// routes/updates.js, mounted on /api directly.

export default Object.freeze({
  key: 'updates',
  tab: true,

  routePermissions: {
    'GET /admin/updates/status': ['admin.systems'],
    'PUT /admin/updates/auto': ['admin.systems'],
    'GET /admin/updates/log': ['admin.systems'],
    'POST /admin/updates/check': ['admin.systems'],
    'POST /admin/updates/record': ['admin.systems'],
  },

  tables: [
    { table: 'UpdateLog', label: 'audit', group: 'audit', reason: 'Update checks and applied updates.' },
    { table: 'ComponentVersions', label: 'audit', group: 'audit', reason: 'Last-seen version of each component.' },
  ],

  async seed({ q, mark }) {
    await q(`INSERT INTO "UpdateLog" (channel,status) VALUES ($1,'checked')`, [mark]);
    await q(`INSERT INTO "ComponentVersions" (component) VALUES ($1) ON CONFLICT DO NOTHING`, [mark]);
    return [
      { table: 'UpdateLog', where: 'channel = $1', params: [mark], expect: 'kept' },
      { table: 'ComponentVersions', where: 'component = $1', params: [mark], expect: 'kept' },
    ];
  },
});
