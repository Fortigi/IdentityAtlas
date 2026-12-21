// Admin → Crawlers: crawler registrations, configurations, jobs and CSV uploads.
//
// The routers live in routes/jobs.js, routes/crawlers.js and
// routes/crawlerFiles.js — they are mounted on /api directly (not under the
// /api/admin barrel), so this feature declares no router of its own.

export default Object.freeze({
  key: 'crawlers',
  tab: true,

  permissions: {
    'admin.crawlers': {
      label: 'Crawler configuration',
      group: 'Admin',
      description: 'Create / edit / run crawlers, manage crawler API keys and schedules.',
    },
    'admin.csv-import': {
      label: 'CSV import',
      group: 'Admin',
      description: 'Upload CSV files and run custom-connector ingest jobs.',
    },
  },

  gatedEndpoints: {
    'admin.crawlers': { method: 'GET', path: '/api/admin/crawlers' },
    'admin.csv-import': { method: 'GET', path: '/api/admin/crawler-configs/1/files' },
  },

  routePermissions: {
    'GET /admin/crawlers': ['admin.crawlers'],
    'POST /admin/crawlers': ['admin.crawlers'],
    'PATCH /admin/crawlers/:id': ['admin.crawlers'],
    'DELETE /admin/crawlers/:id': ['admin.crawlers'],
    'GET /admin/crawlers/:id/audit': ['admin.crawlers'],
    'POST /admin/crawlers/:id/reset': ['admin.crawlers'],
    'GET /admin/crawler-configs': ['admin.crawlers'],
    'POST /admin/crawler-configs': ['admin.crawlers'],
    'GET /admin/crawler-configs/:id': ['admin.crawlers'],
    'PATCH /admin/crawler-configs/:id': ['admin.crawlers'],
    'DELETE /admin/crawler-configs/:id': ['admin.crawlers'],
    'POST /admin/crawler-jobs': ['admin.crawlers'],
    'GET /admin/crawler-jobs': ['admin.crawlers'],
    'GET /admin/crawler-jobs/:id': ['admin.crawlers'],
    'GET /admin/crawler-jobs/:id/log': ['admin.crawlers'],
    'DELETE /admin/crawler-jobs/:id': ['admin.crawlers'],
    'POST /admin/crawler-jobs/:id/force-stop': ['admin.crawlers'],
    'GET /admin/status': ['admin.crawlers'],
    'POST /admin/crawlers/:type/discover': ['admin.crawlers'],
    'GET /admin/crawler-uploads/limits': ['admin.csv-import'],
    'GET /admin/crawler-configs/:configId/files': ['admin.csv-import'],
    'POST /admin/crawler-configs/:configId/files': ['admin.csv-import'],
    'GET /admin/crawler-configs/:configId/files/:filename/header': ['admin.csv-import'],
    'DELETE /admin/crawler-configs/:configId/files/:filename': ['admin.csv-import'],
    'GET /admin/crawlers/:type/upload-schema': ['admin.csv-import'],
    'GET /admin/crawlers/:type/upload-schema/:filename': ['admin.csv-import'],
  },

  tables: [
    { table: 'CrawlerConfigs', label: 'config', group: 'settings', reason: 'Crawler configurations. Kept, with lastRunAt / lastRunStatus reset to "never run".' },
    { table: 'Crawlers', label: 'config', group: 'settings', reason: 'Registered crawlers and their hashed API keys.' },
    { table: 'CrawlerAuditLog', label: 'audit', group: 'audit', reason: 'What registered crawlers did.' },
  ],

  async seed({ q, one, mark }) {
    // The crawler type is the test mark, not a real type: a clean resets every
    // CrawlerConfigs row whatever its type, so naming one proves nothing extra —
    // and a crawler-type literal in the API core fails the crawler-manifest gate
    // (crawler-specific behaviour is manifest-driven, never a type string).
    const cfg = await one(
      `INSERT INTO "CrawlerConfigs" ("crawlerType","displayName",config,"lastRunAt","lastRunStatus")
       VALUES ($1,$1,'{}'::jsonb,now(),'completed') RETURNING id`, [mark]);
    const crawler = await one(
      `INSERT INTO "Crawlers" ("displayName","apiKeyHash","apiKeySalt","apiKeyPrefix")
       VALUES ($1,'\\x01','\\x02','fgc_test') RETURNING id`, [mark]);
    await q(`INSERT INTO "CrawlerAuditLog" ("crawlerId",action) VALUES ($1,$2)`, [crawler.id, mark]);
    return [
      { table: 'CrawlerConfigs', where: 'id = $1 AND "lastRunAt" IS NULL AND "lastRunStatus" IS NULL', params: [cfg.id], expect: 'kept' },
      { table: 'Crawlers', where: 'id = $1', params: [crawler.id], expect: 'kept' },
      { table: 'CrawlerAuditLog', where: 'action = $1', params: [mark], expect: 'kept' },
    ];
  },
});
