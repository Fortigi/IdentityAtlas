-- Sign-ins move into "ActivityObservations"; "PrincipalActivity" goes.
-- Design: docs/architecture/usage-evidence.md (issues #1870 and #1876).
--
-- A sign-in is activity like a read or a write: who, on what, when, seen by which
-- source. Until now it lived in its own table (migration 017) with its own shape,
-- so every surface that shows usage would have had to read two tables. From here
-- on there is one.
--
-- How a row of the old table reads in the new one:
--
--   * The account's own row (sentinel resourceId, type SignIn or
--     ServicePrincipalSignIn) becomes ONE row: type SignIn, kind LastKnown, outcome
--     Success, no target. "lastObservedAt" is the newest of every timestamp the row
--     held; the separate timestamps stay in "activityDetail" under their old names,
--     because the risk engine reads a narrower "last sign-in" than the newest one.
--   * A sign-in to an application (type SignInPerApp) becomes a row whose target is
--     the application's service principal: one for the last successful sign-in, one
--     for the last failed one. The old row's count is not carried: it was a total
--     over a moving window, and nothing read it.
--
-- "measuredAt" is the old row's "updatedAt", which was the measurement moment.
-- "systemId" is the account's system: the old table had none, and the crawler that
-- wrote the row was the one that owns the account.
--
-- The id is the one the ingest derives (app/api/src/ingest/activityKeys.js):
-- md5 of 'activity-observations:' plus the key columns joined with '|'. So the next
-- crawl lands on the rows copied here instead of adding its own beside them.
-- ON CONFLICT DO NOTHING: a row a crawler already wrote to the new table is newer.
--
-- Not carried: rows of an account that no longer exists (no system to give them),
-- rows without any timestamp, and activity types other than the three above (no
-- crawler ever wrote one).

-- A timestamp kept as text in "extendedAttributes" that is no timestamp must not
-- stop the migration: it becomes "no moment".
CREATE FUNCTION pg_temp.activity_moment(value text) RETURNS timestamptz
LANGUAGE plpgsql AS $$
BEGIN
    RETURN value::timestamptz;
EXCEPTION WHEN others THEN
    RETURN NULL;
END;
$$;

INSERT INTO "ActivityObservations"
    ("id", "systemId", "principalId", "activityType", "activityDetail", "outcome",
     "observationKind", "lastObservedAt", "measuredAt")
SELECT md5('activity-observations:' || own."systemId" || '|' || own."principalId" || '|||SignIn|Success|LastKnown|')::uuid,
       own."systemId", own."principalId", 'SignIn', own."detail", 'Success',
       'LastKnown', own."lastObservedAt", own."measuredAt"
  FROM (
        -- One row per account: an account that had both a user and a
        -- service-principal row keeps the one with the newest sign-in.
        SELECT DISTINCT ON (pa."principalId")
               p."systemId", pa."principalId", pa."updatedAt" AS "measuredAt", t."lastObservedAt",
               jsonb_strip_nulls(jsonb_build_object(
                   'source', CASE pa."activityType" WHEN 'ServicePrincipalSignIn'
                                  THEN 'servicePrincipalSignInActivities' ELSE 'signInActivity' END,
                   'lastSignInDateTime', pa."lastSignInDateTime",
                   'lastNonInteractiveSignInDateTime', pa."lastNonInteractiveSignInDateTime",
                   'lastSuccessfulSignInDateTime', pa."lastSuccessfulSignInDateTime"))
               || CASE WHEN jsonb_typeof(pa."extendedAttributes") = 'object'
                       THEN pa."extendedAttributes" ELSE '{}'::jsonb END AS "detail"
          FROM "PrincipalActivity" pa
          JOIN "Principals" p ON p."id" = pa."principalId" AND p."systemId" IS NOT NULL
         CROSS JOIN LATERAL (
               SELECT GREATEST(pa."lastSignInDateTime", pa."lastNonInteractiveSignInDateTime",
                               pa."lastSuccessfulSignInDateTime",
                               pg_temp.activity_moment(pa."extendedAttributes"->>'lastApplicationAuthSignInDateTime'),
                               pg_temp.activity_moment(pa."extendedAttributes"->>'lastDelegatedClientSignInDateTime')
                      ) AS "lastObservedAt") t
         WHERE pa."resourceId" = '00000000-0000-0000-0000-000000000000'
           AND pa."activityType" IN ('SignIn', 'ServicePrincipalSignIn')
           AND t."lastObservedAt" IS NOT NULL
         ORDER BY pa."principalId", t."lastObservedAt" DESC, pa."activityType"
       ) own
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "ActivityObservations"
    ("id", "systemId", "principalId", "resourceId", "activityType", "activityDetail", "outcome",
     "observationKind", "lastObservedAt", "measuredAt")
SELECT md5('activity-observations:' || p."systemId" || '|' || pa."principalId" || '||' || pa."resourceId"
           || '|SignIn|' || o."outcome" || '|LastKnown|')::uuid,
       p."systemId", pa."principalId", pa."resourceId", 'SignIn', '{"source": "signInLogs"}'::jsonb, o."outcome",
       'LastKnown', o."lastObservedAt", pa."updatedAt"
  FROM "PrincipalActivity" pa
  JOIN "Principals" p ON p."id" = pa."principalId" AND p."systemId" IS NOT NULL
 CROSS JOIN LATERAL (
       -- A row that knows neither outcome still says the account signed in.
       VALUES ('Success', COALESCE(pa."lastSuccessfulSignInDateTime",
                                   CASE WHEN pa."lastFailedSignInDateTime" IS NULL THEN pa."lastSignInDateTime" END)),
              ('Failure', pa."lastFailedSignInDateTime")
       ) o("outcome", "lastObservedAt")
 WHERE pa."activityType" = 'SignInPerApp'
   AND pa."resourceId" <> '00000000-0000-0000-0000-000000000000'
   AND o."lastObservedAt" IS NOT NULL
ON CONFLICT ("id") DO NOTHING;

DROP TABLE "PrincipalActivity";
