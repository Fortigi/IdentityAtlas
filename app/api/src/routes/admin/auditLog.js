// Admin → Audit log: what people did in Identity Atlas.
//
// GET /api/admin/audit-log           — the log, newest first (user, kind, q, before, limit)
// GET /api/admin/audit-log/users     — one row per user, most active first (days, limit)
// GET /api/admin/audit-log/settings  — the recording level and the retention
// PUT /api/admin/audit-log/settings  — change them
//
// All four need admin.audit-log: the log names people and, at the 'all' level,
// what they searched for.

import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.js';
import { listEvents, summarizeUsers } from '../../audit/store.js';
import { readSettings, writeSettings, settingsError, LEVELS } from '../../audit/settings.js';

const router = Router();
const gate = requirePermission('admin.audit-log');

const requireSql = (_req, res, next) => (
  process.env.USE_SQL === 'true' ? next() : res.status(503).json({ error: 'SQL not configured' })
);

const fail = (res, what, err) => {
  console.error(`${what} failed:`, err.message);
  res.status(500).json({ error: 'Failed to read the audit log' });
};

router.get('/admin/audit-log', gate, requireSql, async (req, res) => {
  try {
    const { user, kind, q, before, limit } = req.query;
    res.json(await listEvents({ user, kind, q, before, limit }));
  } catch (err) {
    fail(res, 'GET /admin/audit-log', err);
  }
});

router.get('/admin/audit-log/users', gate, requireSql, async (req, res) => {
  try {
    res.json(await summarizeUsers({ days: req.query.days, limit: req.query.limit }));
  } catch (err) {
    fail(res, 'GET /admin/audit-log/users', err);
  }
});

router.get('/admin/audit-log/settings', gate, requireSql, async (_req, res) => {
  res.json({ ...(await readSettings()), levels: LEVELS });
});

router.put('/admin/audit-log/settings', gate, requireSql, async (req, res) => {
  const settings = { level: req.body?.level, retentionDays: req.body?.retentionDays };
  const error = settingsError(settings);
  if (error) return res.status(400).json({ error });
  try {
    res.json({ ...(await writeSettings(settings)), levels: LEVELS });
  } catch (err) {
    console.error('PUT /admin/audit-log/settings failed:', err.message);
    res.status(500).json({ error: 'Failed to save the audit log settings' });
  }
});

export default router;
