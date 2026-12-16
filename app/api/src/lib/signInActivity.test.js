// The SQL fragments every sign-in surface shares.
//
// These assert the SEMANTICS the fragments encode, not their formatting: that the
// type, the kind, the outcome and the missing target are all constrained, that the
// lateral is a LEFT JOIN (a principal with no activity must still appear in the
// list), and that more than one source's row is folded into one answer. A test
// that only matched a string would pass on a fragment that dropped one of those.

import { describe, it, expect } from 'vitest';
import {
  SIGN_IN, LAST_KNOWN, SIGN_IN_DETAIL_TIMESTAMPS,
  aggregateActivityLateral, appSignInRowWhere, lastSignInRowWhere, lastSignInSubquery, narrowSignInColumns,
} from './signInActivity.js';
import activityTypes from '../../../../tools/crawlers/shared/vocabularies/activity-types.json' with { type: 'json' };
import observationKinds from '../../../../tools/crawlers/shared/vocabularies/observation-kinds.json' with { type: 'json' };

describe('sign-in constants', () => {
  it('uses values the closed lists know', () => {
    // A typo here reads an empty table without any error.
    expect(activityTypes.values.map(v => v.value)).toContain(SIGN_IN);
    expect(observationKinds.values.map(v => v.value)).toContain(LAST_KNOWN);
  });

  it('keeps the three timestamps the risk engine and the user page read by name', () => {
    expect(SIGN_IN_DETAIL_TIMESTAMPS).toEqual(
      ['lastSignInDateTime', 'lastNonInteractiveSignInDateTime', 'lastSuccessfulSignInDateTime']);
  });
});

describe('lastSignInRowWhere', () => {
  const sql = lastSignInRowWhere('x');

  it('constrains type, kind, outcome and the missing target, each on the given alias', () => {
    expect(sql.split(' AND ')).toEqual([
      `x."activityType" = 'SignIn'`,
      `x."observationKind" = 'LastKnown'`,
      `x."outcome" = 'Success'`,
      `x."resourceId" IS NULL`,
    ]);
  });

  it('leaves failed sign-ins out: a locked-out account is not an active one', () => {
    expect(sql).not.toContain('Failure');
  });

  it('defaults to the `ao` alias the reading queries use', () => {
    expect(lastSignInRowWhere()).toContain('ao."resourceId" IS NULL');
  });
});

describe('appSignInRowWhere', () => {
  it('takes every sign-in that has a target, whatever its kind or outcome', () => {
    expect(appSignInRowWhere('x')).toBe(`x."activityType" = 'SignIn' AND x."resourceId" IS NOT NULL`);
    expect(appSignInRowWhere()).toContain('ao."resourceId" IS NOT NULL');
  });
});

describe('aggregateActivityLateral', () => {
  const sql = aggregateActivityLateral('u', 'act');

  it('LEFT JOINs on TRUE, so a principal with no activity still yields a row', () => {
    // An INNER JOIN here would silently drop every never-measured account from
    // the users list: the exact opposite of "No activity recorded".
    expect(sql).toMatch(/LEFT JOIN LATERAL/);
    expect(sql).toMatch(/\)\s+act ON TRUE/);
  });

  it('correlates on the caller-supplied principal alias', () => {
    expect(sql).toContain('ao."principalId" = u.id');
  });

  it('reads only the account\'s own latest sign-in rows', () => {
    expect(sql).toContain('FROM "ActivityObservations" ao');
    expect(sql).toContain(lastSignInRowWhere('ao'));
  });

  it('aggregates rather than picking one row: two sources may have seen the account', () => {
    expect(sql).toContain('MAX(ao."lastObservedAt") AS "lastSignIn"');
    expect(sql).not.toContain('LIMIT 1');
  });

  it('takes the measurement moment from the row, not from when it was written', () => {
    expect(sql).toMatch(/MAX\(ao\."measuredAt"\)\s+AS "measuredAt"/);
    expect(sql).not.toContain('updatedAt');
  });

  it('defaults its output alias so the common call site needs one argument', () => {
    expect(aggregateActivityLateral('p')).toMatch(/\)\s+act ON TRUE/);
  });
});

describe('lastSignInSubquery', () => {
  it('is one scalar over the same rows, correlated on the given alias', () => {
    const sql = lastSignInSubquery('t');
    expect(sql.startsWith('(SELECT MAX(ao."lastObservedAt")')).toBe(true);
    expect(sql).toContain('ao."principalId" = t."id"');
    expect(sql).toContain(lastSignInRowWhere('ao'));
    expect(sql.endsWith(')')).toBe(true);
  });
});

describe('narrowSignInColumns', () => {
  const sql = narrowSignInColumns('x');

  it('reads the interactive and the successful timestamp from the detail, by name', () => {
    expect(sql).toContain(`COALESCE(x."activityDetail"->>'lastSignInDateTime',`);
    expect(sql).toMatch(/x\."activityDetail"->>'lastSuccessfulSignInDateTime' AS "lastSuccessfulSignInDateTime"$/);
  });

  it('falls back to the row\'s moment only when the source sent none of the three', () => {
    // An account that only signs in non-interactively must stay "no interactive
    // sign-in" for the risk engine, as it was before the move.
    expect(sql).toMatch(/CASE WHEN x\."activityDetail"->>'lastNonInteractiveSignInDateTime' IS NULL AND x\."activityDetail"->>'lastSuccessfulSignInDateTime' IS NULL\s+THEN to_jsonb\(x\."lastObservedAt"\)#>>'\{\}' END\) AS "lastSignInDateTime"/);
  });

  it('defaults to the `ao` alias', () => {
    expect(narrowSignInColumns()).toContain('ao."lastObservedAt"');
  });
});
