// Admin endpoints (barrel).
//
// This controller grew past the ~600-line "smell" threshold (audit finding C1),
// so it's split by responsibility into focused routers. Two of them serve no
// single admin sub-tab and stay here:
//
//   admin/dashboard.js   — /api/admin/dashboard-stats + /api/admin/dashboard-timeseries
//   admin/settings.js    — /api/admin/features/toggle + /api/admin/auth-settings
//
// The rest belong to one admin feature each and live in that feature's folder as
// src/features/<key>/router.js (#2023) — audit-log, data (clean database +
// history retention), risk-scoring (risk profile + classifiers) and mcp. They
// are collected from the feature manifests instead of being listed here, so a
// new admin feature mounts its router by shipping one.
//
// This file just composes them onto one router and re-exports it, so the mount
// in app.js and every public path are unchanged.

import { Router } from 'express';
import dashboardRouter from './admin/dashboard.js';
import settingsRouter from './admin/settings.js';
import { loadFeatureRouters } from '../features/routers.js';

const router = Router();
for (const featureRouter of await loadFeatureRouters()) router.use(featureRouter);
router.use(dashboardRouter);
router.use(settingsRouter);

export default router;
