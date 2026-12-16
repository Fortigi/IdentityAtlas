// The Activity tab's own endpoints (docs/architecture/usage-evidence.md):
//
//   GET /api/user/:id/activity/resources  what this account did on resources
//   GET /api/resources/:id/activity       who was active on this resource, and
//                                         what the source could see there
//
// The account's sign-ins stay on GET /api/user/:id/activity (./user.js).
//
// Deliberately NOT in auth/ownerAccess/endpoints.js: a context owner gets a 403
// here. Activity is the behaviour of named people over time; an owner sees whether
// a grant is used, never a colleague's activity. Nothing an owner may read links
// to these paths.

import { Router } from 'express';
import { isMissingSchema } from '../../db/schemaErrors.js';
import { useSql, UUID_RE } from './shared.js';
import { fetchAccountActivity, fetchResourceActivity } from './activityQueries.js';

const router = Router();

const NO_ACCOUNT_ACTIVITY = { resources: [], truncated: false };
const NO_RESOURCE_ACTIVITY = { actors: [], coverage: [], truncated: false };

// One handler shape for every read about usage (also ./holderUsage.js): validate the
// id, answer "nothing recorded" without a database or without the tables, and never
// leak a database message. `what` names the thing in the log line and the error.
export function usageReadRoute(fetch, empty, what) {
  return async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid ID format' });
    if (!useSql) return res.json(empty);
    try {
      return res.json(await fetch(req.params.id));
    } catch (err) {
      if (isMissingSchema(err)) return res.json(empty);
      console.error(`Error fetching ${what}:`, err.message);
      return res.status(500).json({ error: `Failed to fetch ${what}` });
    }
  };
}

router.get('/user/:id/activity/resources', usageReadRoute(fetchAccountActivity, NO_ACCOUNT_ACTIVITY, 'user activity'));
router.get('/resources/:id/activity', usageReadRoute(fetchResourceActivity, NO_RESOURCE_ACTIVITY, 'resource activity'));

export default router;
