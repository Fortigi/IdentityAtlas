// A person's profile photo.
//
// Photos are synced onto ACCOUNTS (Principals.photo, migration 071): the Entra
// crawler fetches each user's photo. A person (an Identities row) has no photo
// of its own, so it shows the photo of one of its accounts: the primary one,
// else any live account of theirs that has a photo (lowest id, so the choice
// is stable). Every place that shows a person's picture uses this one rule.

import { toPhotoDataUri } from '../auth/resolveMe.js';

const SAFE_ALIAS_RE = /^[a-z][a-z0-9]*$/;

/**
 * A `LEFT JOIN LATERAL … ph ON true` that adds `ph.photo` and
 * `ph."photoContentType"` for the Identities row `<alias>` (null when none of
 * the person's accounts has a photo).
 */
export function identityPhotoJoin(alias) {
  if (!SAFE_ALIAS_RE.test(alias)) throw new Error(`Invalid alias: ${alias}`);
  return `
  LEFT JOIN LATERAL (
    SELECT p.photo, p."photoContentType"
      FROM "IdentityMembers" im JOIN "Principals" p ON p.id = im."principalId"
     WHERE im."identityId" = ${alias}.id AND p.photo IS NOT NULL AND p."deletedAt" IS NULL
     ORDER BY (p.id = ${alias}."primaryPrincipalId") DESC NULLS LAST, p.id
     LIMIT 1) ph ON true`;
}

/**
 * Move a row's `photo` bytes + `photoContentType` into `photoDataUri` (null
 * when there is no photo), so the bytes never reach the JSON response.
 */
export function withPhotoDataUri(row) {
  if (!row) return row;
  const { photo, photoContentType, ...rest } = row;
  return { ...rest, photoDataUri: toPhotoDataUri({ photo, photoContentType }) };
}
