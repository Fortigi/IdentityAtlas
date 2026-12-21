// Unit tests for the "decided by a person" rule.
//
// The SQL is a string, so its correctness against real rows is the contract
// test's job; here the assertions pin each clause of the rule, because dropping
// any one of them silently counts the platform's auto-applied decisions as
// human — the exact error the adoption reports exist to avoid.

import { describe, it, expect } from 'vitest';
import { CERTIFICATION_DECISION_OUTCOMES } from '../ingest/validation.js';
import {
  SYSTEM_REVIEWER_ID,
  approvalSql, denialSql, humanDecisionSql, reviewRoundKeySql, reviewRoundOpen,
} from './humanReview.js';

describe('humanDecisionSql', () => {
  const sql = humanDecisionSql('x');

  it('excludes the one outcome that means nobody answered, and a decision the source did not give', () => {
    expect(sql).toContain(`x.decision <> 'NotReviewed'`);
    expect(sql).toContain('x.decision IS NOT NULL');
    // The crawlers translate: no source's own word is known here.
    expect(sql).not.toMatch(/NotNotified|NoDecision|NoResponse/);
  });

  it("excludes the platform's own reviewer, by id and by name", () => {
    expect(SYSTEM_REVIEWER_ID).toBe('00000000-0000-0000-0000-000000000000');
    expect(sql).toContain(`COALESCE(x."reviewedByPrincipalId" <> '00000000-0000-0000-0000-000000000000'::uuid, TRUE)`);
    expect(sql).toContain(`COALESCE(x."reviewedByDisplayName", '') NOT ILIKE '%access reviews%'`);
  });

  it('requires a reviewer to be recorded at all — an id or a name', () => {
    expect(sql).toContain(`(x."reviewedByPrincipalId" IS NOT NULL OR COALESCE(x."reviewedByDisplayName", '') <> '')`);
  });

  it('uses the alias it is given, and d by default', () => {
    expect(humanDecisionSql()).toContain('d.decision');
    expect(sql).not.toMatch(/\bd\./);
  });
});

describe('approval and denial', () => {
  it('are one outcome each', () => {
    expect(approvalSql('y')).toBe(`y.decision = 'Approve'`);
    expect(denialSql('y')).toBe(`y.decision = 'Deny'`);
    expect(approvalSql()).toBe(`d.decision = 'Approve'`);
    expect(denialSql()).toBe(`d.decision = 'Deny'`);
  });

  it('every outcome word the SQL names is one the ingest accepts', () => {
    const named = [humanDecisionSql(), approvalSql(), denialSql()].join(' ').match(/decision (?:=|<>) '(\w+)'/g).map(m => m.match(/'(\w+)'/)[1]);
    expect(named.sort()).toEqual(['Approve', 'Deny', 'NotReviewed']);
    for (const word of named) expect(CERTIFICATION_DECISION_OUTCOMES).toContain(word);
  });
});

describe('reviewRoundKeySql', () => {
  it('is the campaign, and one round per role for decisions that name none', () => {
    expect(reviewRoundKeySql('z')).toBe(`COALESCE(z."certificationCampaignId"::text, '')`);
    expect(reviewRoundKeySql()).toBe(`COALESCE(d."certificationCampaignId"::text, '')`);
  });
});

describe('reviewRoundOpen', () => {
  const now = new Date('2026-10-22T12:00:00Z');

  it('is open while the end date is still ahead, whatever the status says', () => {
    expect(reviewRoundOpen({ endsAt: '2026-10-23T00:00:00Z', status: 'Completed' }, now)).toBe(true);
  });

  it('is closed once the end date has passed and the status does not say otherwise', () => {
    expect(reviewRoundOpen({ endsAt: '2026-10-21T00:00:00Z', status: 'Completed' }, now)).toBe(false);
    expect(reviewRoundOpen({ endsAt: '2026-10-22T12:00:00Z', status: 'Applied' }, now)).toBe(false);
  });

  it.each(['InProgress', 'notstarted', 'Initializing', 'active', 'open', 'in progress'])(
    'is open while the status is %s, even past its end date', (status) => {
      expect(reviewRoundOpen({ endsAt: '2026-01-01T00:00:00Z', status }, now)).toBe(true);
    });

  it('treats a round with no end date and no telling status as finished', () => {
    expect(reviewRoundOpen({ endsAt: null, status: null }, now)).toBe(false);
    expect(reviewRoundOpen({}, now)).toBe(false);
  });

  it('defaults the clock to now', () => {
    expect(reviewRoundOpen({ endsAt: '2999-01-01T00:00:00Z' })).toBe(true);
    expect(reviewRoundOpen({ endsAt: '2000-01-01T00:00:00Z' })).toBe(false);
  });
});
