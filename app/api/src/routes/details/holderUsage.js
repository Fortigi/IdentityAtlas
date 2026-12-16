// GET /api/resources/:id/holder-usage — who holds access at this resource and
// whether they use it (docs/architecture/usage-evidence.md, "Who holds it and does
// not use it"; the query is ../../usage/holderUsage.js).
//
// Unlike the Activity tab's endpoints (./activity.js) this one IS in
// auth/ownerAccess/endpoints.js: it says per holder whether the access is used,
// which is what an owner decides from, and lists nothing of what a person did where.

import { Router } from 'express';
import { fetchHolderUsage, NO_HOLDER_USAGE } from '../../usage/holderUsage.js';
import { usageReadRoute } from './activity.js';

const router = Router();

router.get('/resources/:id/holder-usage', usageReadRoute(fetchHolderUsage, NO_HOLDER_USAGE, 'holder usage'));

export default router;
