-- An access-review decision says what came out of it in the same four words for
-- every source, and names who decided in a column that says what it holds.
--
-- Until now "decision" held whatever the source called it: Approve / Deny /
-- NotNotified from Entra ID, Certify / Revoke / Reduce / NoDecision / NoResponse
-- from midPoint, free text from a CSV. Every screen and report that asked "was
-- this reviewed?" had to know all of those words, and the ones that only knew
-- 'NotReviewed' counted a midPoint "no response" as a review.
--
--   decision        one of Approve, Deny, DontKnow, NotReviewed (the
--                   certification-decision-outcomes vocabulary), or empty when
--                   the source's word is not one we know.
--   decisionDetail  the source's own word, when it is not the same word.
--
-- The same pair as origin / originDetail on an assignment.

ALTER TABLE "CertificationDecisions" ADD COLUMN IF NOT EXISTS "decisionDetail" TEXT;

-- 1. Translate what is stored. A row whose word is already one of the four is
--    left alone. midPoint kept its own word in extendedAttributes.outcome, and
--    that is the detail; for the others the detail is the word that was stored.
--    A word nobody knows empties the decision and stays readable as the detail.
UPDATE "CertificationDecisions"
   SET "decisionDetail" = COALESCE(NULLIF("extendedAttributes"->>'outcome', ''), "decision"),
       "decision" = CASE lower("decision")
           WHEN 'approve'     THEN 'Approve'
           WHEN 'approved'    THEN 'Approve'
           WHEN 'certify'     THEN 'Approve'
           WHEN 'accept'      THEN 'Approve'
           WHEN 'deny'        THEN 'Deny'
           WHEN 'denied'      THEN 'Deny'
           WHEN 'revoke'      THEN 'Deny'
           WHEN 'reduce'      THEN 'Deny'
           WHEN 'dontknow'    THEN 'DontKnow'
           WHEN 'notreviewed' THEN 'NotReviewed'
           WHEN 'notnotified' THEN 'NotReviewed'
           WHEN 'nodecision'  THEN 'NotReviewed'
           WHEN 'notdecided'  THEN 'NotReviewed'
           WHEN 'noresponse'  THEN 'NotReviewed'
           ELSE NULL
       END
 WHERE "decision" IS NOT NULL
   AND "decision" NOT IN ('Approve', 'Deny', 'DontKnow', 'NotReviewed');

-- 2. midPoint's word now has a column: take the copy out of the attributes.
UPDATE "CertificationDecisions"
   SET "extendedAttributes" = NULLIF("extendedAttributes" - 'outcome', '{}'::jsonb)
 WHERE jsonb_typeof("extendedAttributes") = 'object'
   AND "extendedAttributes" ? 'outcome'
   AND "decisionDetail" = "extendedAttributes"->>'outcome';

-- 3. From here on only the four words (or nothing) can be stored.
ALTER TABLE "CertificationDecisions" DROP CONSTRAINT IF EXISTS "ck_CertificationDecisions_decision";
ALTER TABLE "CertificationDecisions" ADD CONSTRAINT "ck_CertificationDecisions_decision"
    CHECK ("decision" IN ('Approve', 'Deny', 'DontKnow', 'NotReviewed'));

-- 4. Who decided is an account: name the column for it. Elsewhere in the schema
--    "reviewedBy" is a signed-in user's name (BusinessRoleCompositionReviews),
--    and one column name should mean one thing.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'CertificationDecisions' AND column_name = 'reviewedBy') THEN
        ALTER TABLE "CertificationDecisions" RENAME COLUMN "reviewedBy" TO "reviewedByPrincipalId";
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS "ix_CD_reviewedByPrincipalId" ON "CertificationDecisions" ("reviewedByPrincipalId") WHERE "reviewedByPrincipalId" IS NOT NULL;

-- 5. Two columns nothing ever wrote. What is reviewed is the resource in
--    "resourceId"; whose access to it, the account in "principalId".
ALTER TABLE "CertificationDecisions"
    DROP COLUMN IF EXISTS "reviewedResourceId",
    DROP COLUMN IF EXISTS "reviewedResourceDisplayName";
