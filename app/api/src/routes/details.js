// Entity-detail endpoints (barrel).
//
// This controller grew past the ~600-line "smell" threshold (audit finding C1),
// so it's split by entity into focused per-router modules under ./details/:
//
//   details/user.js          — /api/user/:id + sub-resources
//   details/activity.js      — the Activity tab of an account and of a resource
//   details/holderUsage.js   — who holds access at a resource and whether they use it
//   details/group.js         — /api/group/:id + sub-resources
//   details/accessPackage.js — /api/access-package/:id + sub-resources
//   details/shared.js        — cleanRow / getPermissionTable / fetchHistory /
//                              countHistory + the useSql / UUID_RE constants
//
// This file just composes them onto one router and re-exports it, so the mount
// in app.js (`app.use('/api', authMiddleware, detailsRouter)`) and every public
// path are unchanged.

import { Router } from 'express';
import userRouter from './details/user.js';
import activityRouter from './details/activity.js';
import holderUsageRouter from './details/holderUsage.js';
import groupRouter from './details/group.js';
import accessPackageRouter from './details/accessPackage.js';
import businessRoleOwnersRouter from './details/businessRoleOwners.js';
import businessRoleOwnerImportRouter from './details/businessRoleOwnerImport.js';
import businessRoleCompositionReviewRouter from './details/businessRoleCompositionReview.js';

const router = Router();
router.use(userRouter);
router.use(activityRouter);
router.use(holderUsageRouter);
router.use(groupRouter);
router.use(accessPackageRouter);
router.use(businessRoleOwnersRouter);
router.use(businessRoleOwnerImportRouter);
router.use(businessRoleCompositionReviewRouter);

export default router;
