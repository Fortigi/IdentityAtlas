// GET /api/resources/:id/holder-usage — who holds access at this resource and what
// was seen of them (docs/architecture/usage-evidence.md, "Who holds access here";
// the query is ../../usage/holderUsage.js).
//
// Unlike the Activity tab's endpoints (./activity.js) this one IS in
// auth/ownerAccess/endpoints.js: it says per holder what was seen of the grant,
// which an owner needs to review it, and lists nothing of what a person did where.

import { Router } from 'express';
import { fetchHolderUsage, NO_HOLDER_USAGE } from '../../usage/holderUsage.js';
import { usageReadRoute } from './activity.js';

const router = Router();

router.get('/resources/:id/holder-usage', usageReadRoute(fetchHolderUsage, NO_HOLDER_USAGE, 'holder usage'));

export default router;
