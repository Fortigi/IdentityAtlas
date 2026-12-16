// Admin endpoints (barrel).
//
// This controller grew past the ~600-line "smell" threshold (audit finding C1),
// so it's split by responsibility into focused routers under ./admin/:
//
//   admin/riskConfig.js  — /api/admin/risk-profile + /api/admin/classifiers
//   admin/maintenance.js — /api/admin/clean-database (+ /plan) + /api/admin/history-retention (read/write/prune)
//   admin/dashboard.js   — /api/admin/dashboard-stats + /api/admin/dashboard-timeseries
//   admin/settings.js    — /api/admin/features/toggle + /api/admin/auth-settings
//   admin/mcp.js         — /api/admin/mcp (endpoint URL + MCP audit log)
//   admin/auditLog.js    — /api/admin/audit-log (what people did, per-user summary, settings)
//
// This file just composes them onto one router and re-exports it, so the mount
// in app.js and every public path are unchanged.

import { Router } from 'express';
import riskConfigRouter from './admin/riskConfig.js';
import maintenanceRouter from './admin/maintenance.js';
import dashboardRouter from './admin/dashboard.js';
import settingsRouter from './admin/settings.js';
import mcpRouter from './admin/mcp.js';
import auditLogRouter from './admin/auditLog.js';

const router = Router();
router.use(mcpRouter);
router.use(auditLogRouter);
router.use(riskConfigRouter);
router.use(maintenanceRouter);
router.use(dashboardRouter);
router.use(settingsRouter);

export default router;
