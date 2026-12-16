import { describe, it, expect, vi } from 'vitest';
import {
  schedulePeriodMinutes, shortestPeriod, graceMinutes, minutesLate,
  crawlerItems, waitingItem, pluginItems, linkingItem, sortItems, loadAttention,
  CRAWLERS_SQL, WAITING_SQL, PLUGINS_SQL, LINKING_SQL, WAITING_MINUTES,
} from './attention.js';

const NOW = new Date('2026-12-16T12:00:00Z');
const minutesAgo = (m) => new Date(NOW.getTime() - m * 60000).toISOString();

describe('schedulePeriodMinutes', () => {
  it('reads each frequency the scheduler fires on', () => {
    expect(schedulePeriodMinutes({ frequency: 'interval', intervalMinutes: 15 })).toBe(15);
    expect(schedulePeriodMinutes({ frequency: 'hourly', minute: 5 })).toBe(60);
    expect(schedulePeriodMinutes({ frequency: 'daily', hour: 2, minute: 0 })).toBe(1440);
    expect(schedulePeriodMinutes({ frequency: 'weekly', day: 1 })).toBe(10080);
  });

  it('treats a schedule without a frequency as daily, like the scheduler does', () => {
    expect(schedulePeriodMinutes({ hour: 3, minute: 0 })).toBe(1440);
  });

  it('ignores an entry that is switched off, unknown or broken', () => {
    expect(schedulePeriodMinutes({ frequency: 'daily', enabled: false })).toBeNull();
    expect(schedulePeriodMinutes({ frequency: 'monthly' })).toBeNull();
    expect(schedulePeriodMinutes({ frequency: 'interval' })).toBeNull();
    expect(schedulePeriodMinutes({ frequency: 'interval', intervalMinutes: 0 })).toBeNull();
    expect(schedulePeriodMinutes(null)).toBeNull();
  });
});

describe('shortestPeriod', () => {
  it('takes the most frequent active entry (a 10-minute delta beside a daily full)', () => {
    expect(shortestPeriod({ schedules: [{ frequency: 'daily' }, { frequency: 'interval', intervalMinutes: 10 }] })).toBe(10);
  });

  it('skips a switched-off entry when picking the shortest', () => {
    expect(shortestPeriod({ schedules: [{ frequency: 'hourly', enabled: false }, { frequency: 'daily' }] })).toBe(1440);
  });

  it('reads the legacy single schedule object', () => {
    expect(shortestPeriod({ schedule: { frequency: 'hourly' } })).toBe(60);
  });

  it('is null for a crawler only ever run by hand', () => {
    expect(shortestPeriod({})).toBeNull();
    expect(shortestPeriod(null)).toBeNull();
    expect(shortestPeriod({ schedules: [{ frequency: 'daily', enabled: false }] })).toBeNull();
  });
});

describe('graceMinutes', () => {
  it('gives an hourly-or-slower schedule the hour the scheduler retries a busy occurrence', () => {
    expect(graceMinutes(60)).toBe(60);
    expect(graceMinutes(1440)).toBe(60);
  });

  it('gives an interval schedule one more interval (a busy occurrence is skipped)', () => {
    expect(graceMinutes(15)).toBe(15);
  });
});

describe('minutesLate', () => {
  const daily = { schedules: [{ frequency: 'daily', hour: 2, minute: 0 }] };

  it('counts a daily crawler late once a whole day plus the hour of grace has passed', () => {
    // 1440 + 60 = 1500 minutes allowed; 1530 ago → 30 late.
    expect(minutesLate({ config: daily, lastJobAt: minutesAgo(1530) }, NOW)).toBe(30);
  });

  it('is on time inside the grace', () => {
    expect(minutesLate({ config: daily, lastJobAt: minutesAgo(1490) }, NOW)).toBe(0);
  });

  it('is never late while a run is queued or running', () => {
    expect(minutesLate({ config: daily, lastJobAt: minutesAgo(5000), active: true }, NOW)).toBe(0);
  });

  it('measures a crawler that never ran from when it was created', () => {
    expect(minutesLate({ config: daily, lastJobAt: null, createdAt: minutesAgo(1600) }, NOW)).toBe(100);
  });

  it('reads a config stored as a JSON string', () => {
    expect(minutesLate({ config: JSON.stringify(daily), lastJobAt: minutesAgo(1530) }, NOW)).toBe(30);
  });

  it('is never late without an active schedule, or without any timestamp', () => {
    expect(minutesLate({ config: {}, lastJobAt: minutesAgo(99999) }, NOW)).toBe(0);
    expect(minutesLate({ config: daily, lastJobAt: null, createdAt: null }, NOW)).toBe(0);
  });
});

describe('crawlerItems', () => {
  const base = { displayName: 'Entra ID', config: {}, lastJobAt: minutesAgo(10) };

  it('reports the newest finished run that failed, with the last good run and the error for those allowed', () => {
    const rows = [{ ...base, lastFinishedStatus: 'failed', lastFinishedAt: minutesAgo(10), lastSuccessAt: minutesAgo(1500), lastError: '403 Forbidden' }];
    const [item] = crawlerItems(rows, NOW, true);
    expect(item).toMatchObject({
      severity: 'error', kind: 'crawler-failed', title: 'Entra ID failed',
      at: minutesAgo(10), since: minutesAgo(1500), detail: '403 Forbidden',
      target: { page: 'admin?sub=crawlers', permission: 'admin.crawlers' },
    });
  });

  it('leaves the error text out for a caller who may not open crawler settings', () => {
    const rows = [{ ...base, lastFinishedStatus: 'failed', lastError: 'https://secret.example' }];
    expect(crawlerItems(rows, NOW, false)[0].detail).toBeNull();
  });

  it('says nothing about a crawler whose newest run succeeded', () => {
    expect(crawlerItems([{ ...base, lastFinishedStatus: 'completed' }], NOW, true)).toEqual([]);
  });

  it('reports a late crawler as a warning with how late it is', () => {
    const rows = [{ ...base, config: { schedules: [{ frequency: 'hourly' }] }, lastJobAt: minutesAgo(200) }];
    expect(crawlerItems(rows, NOW, true)).toEqual([expect.objectContaining({
      severity: 'warning', kind: 'crawler-late', title: 'Entra ID has not run on schedule', lateMinutes: 80,
    })]);
  });

  it('reports both when a crawler failed and then stopped running', () => {
    const rows = [{ ...base, config: { schedules: [{ frequency: 'hourly' }] }, lastJobAt: minutesAgo(200), lastFinishedStatus: 'failed' }];
    expect(crawlerItems(rows, NOW, true).map(i => i.kind)).toEqual(['crawler-failed', 'crawler-late']);
  });
});

describe('waitingItem', () => {
  it('is null when nothing waits', () => {
    expect(waitingItem({ count: 0, since: null })).toBeNull();
    expect(waitingItem(undefined)).toBeNull();
  });

  it('names one job or several', () => {
    expect(waitingItem({ count: 1, since: 'x' }).title).toBe('1 crawler job is waiting to start');
    expect(waitingItem({ count: 3, since: 'x' })).toMatchObject({ title: '3 crawler jobs are waiting to start', at: 'x', kind: 'jobs-waiting' });
  });
});

describe('pluginItems / linkingItem', () => {
  it('reports only the plugins whose newest run failed', () => {
    const rows = [
      { displayName: 'Manager hierarchy', status: 'failed', finishedAt: 'f', startedAt: 's', errorMessage: 'boom' },
      { displayName: 'Departments', status: 'succeeded' },
    ];
    expect(pluginItems(rows, true)).toEqual([expect.objectContaining({
      kind: 'plugin-failed', title: 'Context plugin "Manager hierarchy" failed', at: 'f', detail: 'boom',
      target: { page: 'admin?sub=plugins', permission: 'admin.context-plugins' },
    })]);
    expect(pluginItems(rows, false)[0].detail).toBeNull();
  });

  it('falls back to the start time for a run that never finished', () => {
    expect(pluginItems([{ displayName: 'X', status: 'failed', finishedAt: null, startedAt: 's' }], true)[0].at).toBe('s');
  });

  it('reports account matching only when its newest run failed', () => {
    expect(linkingItem({ status: 'completed' }, true)).toBeNull();
    expect(linkingItem(undefined, true)).toBeNull();
    expect(linkingItem({ status: 'failed', completedAt: null, startedAt: 's', errorMessage: 'e' }, true))
      .toMatchObject({ kind: 'linking-failed', at: 's', detail: 'e', target: { page: 'admin?sub=account-linking' } });
    expect(linkingItem({ status: 'failed', errorMessage: 'e' }, false).detail).toBeNull();
  });
});

describe('sortItems', () => {
  it('puts errors first, then the newest first', () => {
    const items = [
      { severity: 'warning', at: '2026-12-16T10:00:00Z', n: 1 },
      { severity: 'error', at: '2026-12-15T10:00:00Z', n: 2 },
      { severity: 'error', at: '2026-12-16T09:00:00Z', n: 3 },
      { severity: 'warning', at: null, n: 4 },
    ];
    expect(sortItems(items).map(i => i.n)).toEqual([3, 2, 1, 4]);
  });
});

describe('loadAttention', () => {
  function fakeQuery(rowsFor) {
    return vi.fn(async (sql) => ({ rows: rowsFor(sql) }));
  }

  it('runs the four queries and merges their items, the waiting threshold bound as a parameter', async () => {
    const query = fakeQuery((sql) => {
      if (sql === CRAWLERS_SQL) return [{ displayName: 'Entra ID', config: {}, lastFinishedStatus: 'failed', lastError: 'e', lastFinishedAt: minutesAgo(5) }];
      if (sql === WAITING_SQL) return [{ count: 2, since: minutesAgo(40) }];
      if (sql === PLUGINS_SQL) return [{ displayName: 'P', status: 'failed', finishedAt: minutesAgo(1) }];
      if (sql === LINKING_SQL) return [{ status: 'failed', startedAt: minutesAgo(2) }];
      return [];
    });
    const detail = vi.fn(p => p === 'admin.crawlers');
    const items = await loadAttention(query, { now: NOW, detail });
    expect(items.map(i => i.kind)).toEqual(['plugin-failed', 'linking-failed', 'crawler-failed', 'jobs-waiting']);
    expect(query).toHaveBeenCalledWith(WAITING_SQL, [WAITING_MINUTES]);
    expect(items.find(i => i.kind === 'crawler-failed').detail).toBe('e');
    expect(detail).toHaveBeenCalledWith('admin.context-plugins');
  });

  it('answers an empty list when all is well, and shows no detail by default', async () => {
    const query = fakeQuery(sql => (sql === WAITING_SQL ? [{ count: 0 }] : []));
    expect(await loadAttention(query)).toEqual([]);
  });

  it('only checks enabled crawlers and the job statuses the worker writes', () => {
    expect(CRAWLERS_SQL).toContain('WHERE c.enabled');
    expect(CRAWLERS_SQL).toContain("status IN ('completed', 'failed')");
    expect(CRAWLERS_SQL).toContain("status IN ('queued', 'running')");
  });
});
