// Tags + entity-list endpoints (barrel).
//
// This controller grew past the ~600-line "smell" threshold (audit finding C1),
// so it's split by responsibility into focused routers under ./tags/:
//
//   tags/crud.js     — GET/POST/PATCH/DELETE /api/tags + /api/tags/:id/{assign,unassign,assign-by-filter}
//   tags/entities.js — /api/users, /api/groups, /api/entity-tags + the *-columns-page discovery routes
//   tags/shared.js   — useSql / db + the shared helpers (ensureTagTables, buildFilterWhere, parseTags, …)
//
// This file composes them onto one router and re-exports it, plus the
// helpers that resources.js and permissions/grid.js import from ./tags.js —
// so those consumers, the mount in app.js and every public path are unchanged.

import { Router } from 'express';
import crudRouter from './tags/crud.js';
import entitiesRouter from './tags/entities.js';
import convertRouter from './tags/convert.js';

const router = Router();
router.use(crudRouter);
router.use(entitiesRouter);
router.use(convertRouter);

export { ensureTagTables, buildFilterWhere, parseTags } from './tags/shared.js';
export default router;
