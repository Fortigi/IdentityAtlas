// Reading sign-ins out of `ActivityObservations`: one definition, every consumer.
//
// Sign-ins are activity like any other (docs/architecture/usage-evidence.md): any
// crawler that posts `SignIn` rows to `ingest/activity-observations` fills these
// answers, and nothing here knows which one did. The list column, the detail
// endpoint, the reports and the risk engine all read through these helpers, so
// "when did this account last sign in" means the same thing on every surface.
//
// Two shapes of sign-in row exist:
//   - the account's own latest sign-in: no target ("resourceId" IS NULL), kind
//     `LastKnown`, outcome `Success`. "lastObservedAt" is the newest moment the
//     source reports, whichever way the account signed in; the source's separate
//     timestamps (interactive, non-interactive, …) stay in "activityDetail".
//   - a sign-in TO something: "resourceId" is the application's service principal.
//
// (Until migration 133 this was the `PrincipalActivity` table, with a sentinel
// resourceId for the first shape and a `SignInPerApp` type for the second.)

import { DEFAULT_OUTCOME } from '../ingest/activityKeys.js';

/** The activity type of every sign-in row. */
export const SIGN_IN = 'SignIn';

/** The observation kind of an account's own latest sign-in. */
export const LAST_KNOWN = 'LastKnown';

/**
 * The keys of "activityDetail" that hold a source's separate sign-in timestamps,
 * in the order an auditor reads them. The risk engine reads the first and third:
 * its narrower "last sign-in" must not move with the wider one.
 */
export const SIGN_IN_DETAIL_TIMESTAMPS = [
  'lastSignInDateTime', 'lastNonInteractiveSignInDateTime', 'lastSuccessfulSignInDateTime',
];

/**
 * The predicate for "an account's own latest sign-in" on a row aliased `alias`.
 *
 * `Success` only: a failed sign-in is not a sign-in, and counting it would make a
 * locked-out account look active.
 */
export function lastSignInRowWhere(alias = 'ao') {
  return `${alias}."activityType" = '${SIGN_IN}' AND ${alias}."observationKind" = '${LAST_KNOWN}'`
    + ` AND ${alias}."outcome" = '${DEFAULT_OUTCOME}' AND ${alias}."resourceId" IS NULL`;
}

/** The predicate for "a sign-in to an application" on a row aliased `alias`. */
export function appSignInRowWhere(alias = 'ao') {
  return `${alias}."activityType" = '${SIGN_IN}' AND ${alias}."resourceId" IS NOT NULL`;
}

/**
 * A `LEFT JOIN LATERAL` yielding one row per principal, `"lastSignIn"` and
 * `"measuredAt"`, whether or not it has any activity at all (both NULL then,
 * which is "no activity recorded", not "excluded").
 *
 * Aggregated rather than picked with LIMIT 1 because more than one source may
 * have seen the same account sign in, and the newest of them is the answer.
 *
 * Binds nothing: every value is an engine constant, so callers keep their own
 * `$n` numbering.
 *
 * @param {string} principalAlias  alias of the `Principals` row to correlate to
 * @param {string} outAlias        alias the lateral is exposed under
 */
export function aggregateActivityLateral(principalAlias, outAlias = 'act') {
  return `LEFT JOIN LATERAL (
      SELECT MAX(ao."lastObservedAt") AS "lastSignIn",
             MAX(ao."measuredAt")     AS "measuredAt"
        FROM "ActivityObservations" ao
       WHERE ao."principalId" = ${principalAlias}.id
         AND ${lastSignInRowWhere('ao')}
    ) ${outAlias} ON TRUE`;
}

/**
 * A scalar subquery: the last sign-in of the principal row aliased `principalAlias`,
 * NULL when none was recorded.
 */
export function lastSignInSubquery(principalAlias) {
  return `(SELECT MAX(ao."lastObservedAt") FROM "ActivityObservations" ao
          WHERE ao."principalId" = ${principalAlias}."id" AND ${lastSignInRowWhere('ao')})`;
}

/**
 * Select-list SQL giving the two timestamps the risk engine's `resolveLastSignIn`
 * reads, under the names it reads them by: `"lastSignInDateTime"` and
 * `"lastSuccessfulSignInDateTime"`, both as ISO text.
 *
 * Deliberately NOT "lastObservedAt": that is the newest of every way to sign in,
 * and the engine's reading is narrower (it leaves non-interactive sign-ins out).
 * Widening it would silently move risk scores that are already stored. Only a row
 * whose source sent no separate timestamps at all falls back to the row's moment.
 */
export function narrowSignInColumns(alias = 'ao') {
  const detail = (key) => `${alias}."activityDetail"->>'${key}'`;
  const [interactive, nonInteractive, successful] = SIGN_IN_DETAIL_TIMESTAMPS.map(detail);
  return `COALESCE(${interactive},
              CASE WHEN ${nonInteractive} IS NULL AND ${successful} IS NULL
                   THEN to_jsonb(${alias}."lastObservedAt")#>>'{}' END) AS "lastSignInDateTime",
         ${successful} AS "lastSuccessfulSignInDateTime"`;
}
