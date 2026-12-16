// Usage events on the timeline. The wording is the point: counted and "latest
// moment only" must read differently, and so must done and refused. Each fixture
// differs from its neighbour in exactly the field under test.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/connection.js');
import { query } from '../../db/connection.js';
import {
  ACTIVITY_PAST, USAGE_EVENT_LIMIT, USAGE_TIMELINE_KINDS,
  accountUsageSql, resourceUsageSql, usageEvent, loadUsageEvents,
} from './usageEvents.js';
import activityTypes from '../../../../../tools/crawlers/shared/vocabularies/activity-types.json' with { type: 'json' };

const AT = '2026-12-14T10:15:00.000Z';
const row = (over = {}) => ({
  principalId: 'p1', principalName: 'Tessa Jacobs', actorRef: null,
  resourceId: 'r1', resourceName: 'Invoices', resourceType: 'Folder',
  activityType: 'Read', outcome: 'Success', observationKind: 'Events',
  lastObservedAt: AT, eventCount: 3, below: false,
  ...over,
});

beforeEach(() => { query.mockReset(); });

describe('ACTIVITY_PAST', () => {
  it('has wording for every activity type of the model, and for nothing else', () => {
    expect(Object.keys(ACTIVITY_PAST).sort()).toEqual(activityTypes.values.map(v => v.value).sort());
  });
});

describe('usageEvent on an account\'s timeline', () => {
  it('names the resource and links to it', () => {
    expect(usageEvent('user', row())).toEqual({
      at: AT, operation: 'used', eventKind: 'usage',
      summary: 'Read: Invoices',
      counterpartyKind: 'resource', counterpartyId: 'r1', counterpartyLabel: 'Invoices',
      detail: '3 times in this period.',
    });
  });

  it('reads each activity type in its own words', () => {
    expect(usageEvent('user', row({ activityType: 'Write' })).summary).toBe('Changed: Invoices');
    expect(usageEvent('user', row({ activityType: 'Administer' })).summary).toBe('Managed access: Invoices');
  });

  it('shows the account\'s own sign-in without a resource or a link', () => {
    const ev = usageEvent('user', row({ activityType: 'SignIn', resourceId: null, resourceName: null, resourceType: null, observationKind: 'LastKnown', eventCount: null }));
    expect(ev).toMatchObject({ summary: 'Signed in', counterpartyKind: null, counterpartyId: null, counterpartyLabel: null });
  });

  it('marks a refused attempt as refused, not as use', () => {
    const ev = usageEvent('user', row({ outcome: 'Failure' }));
    expect(ev.operation).toBe('refused');
    expect(ev.summary).toBe('Refused (read): Invoices');
  });

  it('falls back to the id for a resource that is no longer loaded', () => {
    const ev = usageEvent('user', row({ resourceName: null, resourceType: null }));
    expect(ev).toMatchObject({ summary: 'Read: r1', counterpartyLabel: 'r1', counterpartyKind: 'resource' });
  });

  it('opens a business role as a business role', () => {
    expect(usageEvent('user', row({ resourceType: 'BusinessRole' })).counterpartyKind).toBe('access-package');
  });

  it('reads an activity type it does not know as that word', () => {
    expect(usageEvent('user', row({ activityType: 'Teleport' })).summary).toBe('Teleport: Invoices');
    expect(usageEvent('user', row({ activityType: null })).summary).toBe('Was active: Invoices');
  });
});

describe('usageEvent on a resource\'s timeline', () => {
  it('names the account and links to it', () => {
    expect(usageEvent('resource', row({ activityType: 'Write' }))).toMatchObject({
      operation: 'used', summary: 'Tessa Jacobs changed',
      counterpartyKind: 'user', counterpartyId: 'p1', counterpartyLabel: 'Tessa Jacobs',
    });
  });

  it('says when it happened further down', () => {
    expect(usageEvent('resource', row({ below: true })).summary).toBe('Tessa Jacobs read further down');
    expect(usageEvent('resource', row({ below: true, outcome: 'Failure' })).summary).toBe('Tessa Jacobs was refused further down (read)');
  });

  it('shows a logged name without an account as text, without a link', () => {
    const ev = usageEvent('resource', row({ principalId: null, principalName: null, actorRef: 'LAB\\ghost' }));
    expect(ev).toMatchObject({ summary: 'LAB\\ghost read', counterpartyKind: null, counterpartyId: null, counterpartyLabel: null });
  });

  it('says unknown account when the source does not say who', () => {
    expect(usageEvent('resource', row({ principalId: null, principalName: null, actorRef: null })).summary).toBe('Unknown account read');
  });

  it('falls back to the id for an account without a name', () => {
    expect(usageEvent('resource', row({ principalName: null }))).toMatchObject({ summary: 'p1 read', counterpartyLabel: 'p1' });
  });

  it('marks a refused attempt as refused', () => {
    expect(usageEvent('resource', row({ outcome: 'Failure' }))).toMatchObject({ operation: 'refused', summary: 'Tessa Jacobs was refused (read)' });
  });
});

describe('how much an event says', () => {
  it('gives the count where the source counted', () => {
    expect(usageEvent('user', row({ eventCount: 1 })).detail).toBe('Once in this period.');
    expect(usageEvent('user', row({ eventCount: '12' })).detail).toBe('12 times in this period.');
    expect(usageEvent('user', row({ eventCount: 0 })).detail).toBe('0 times in this period.');
  });

  it('warns that a latest-moment row says nothing about earlier use, whatever count it carries', () => {
    expect(usageEvent('user', row({ observationKind: 'LastKnown', eventCount: 9 })).detail)
      .toBe('The latest moment the source knows; earlier use is not recorded.');
  });

  it('says nothing when a counted row has no usable count', () => {
    expect(usageEvent('user', row({ eventCount: null })).detail).toBeNull();
    expect(usageEvent('user', row({ eventCount: undefined })).detail).toBeNull();
    expect(usageEvent('user', row({ eventCount: 'many' })).detail).toBeNull();
  });
});

describe('the two statements', () => {
  it('an account\'s statement reads by principal and marks nothing as below', () => {
    const sql = accountUsageSql();
    expect(sql).toMatch(/ao\."principalId" = \$1::uuid/);
    expect(sql).toMatch(/false AS "below"/);
    expect(sql).not.toMatch(/RECURSIVE/);
  });

  it('a resource\'s statement walks Contains edges down and marks what is deeper', () => {
    const sql = resourceUsageSql();
    expect(sql).toMatch(/WITH RECURSIVE/);
    expect(sql).toMatch(/"relationshipType" = 'Contains'/);
    expect(sql).toMatch(/\(sc\.depth > 0\) AS "below"/);
  });

  it('both keep to the window, newest first, under the row limit', () => {
    for (const sql of [accountUsageSql(), resourceUsageSql()]) {
      expect(sql).toMatch(/ao\."lastObservedAt" > now\(\) - \(\$2::int \|\| ' days'\)::interval/);
      expect(sql).toMatch(/ORDER BY ao\."lastObservedAt" DESC\s+LIMIT \$3/);
    }
  });
});

describe('loadUsageEvents', () => {
  it('runs the account statement with the id, the window and the limit', async () => {
    query.mockResolvedValue({ rows: [row()] });
    const events = await loadUsageEvents('user', 'p1', 45);
    expect(query).toHaveBeenCalledWith(accountUsageSql(), ['p1', 45, USAGE_EVENT_LIMIT]);
    expect(events.map(e => e.summary)).toEqual(['Read: Invoices']);
  });

  it('runs the resource statement for a resource', async () => {
    query.mockResolvedValue({ rows: [row({ below: true })] });
    const events = await loadUsageEvents('resource', 'r1', 90);
    expect(query).toHaveBeenCalledWith(resourceUsageSql(), ['r1', 90, USAGE_EVENT_LIMIT]);
    expect(events[0].summary).toBe('Tessa Jacobs read further down');
  });

  it('asks nothing for a timeline that carries no usage', async () => {
    expect(await loadUsageEvents('identity', 'i1', 90)).toEqual([]);
    expect(query).not.toHaveBeenCalled();
    expect([...USAGE_TIMELINE_KINDS].sort()).toEqual(['resource', 'user']);
  });
});
