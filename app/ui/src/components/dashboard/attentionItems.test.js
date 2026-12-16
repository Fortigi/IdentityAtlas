import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { composeItem, attentionItems, overdueText, itemSubline, itemAction, markerLabel, COMPOSE_COMMAND } from './attentionItems';

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-16T12:00:00Z')); });
afterAll(() => vi.useRealTimers());
const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();

describe('composeItem / attentionItems', () => {
  it('adds the outdated compose file to the server items', () => {
    const version = { composeFileOutdated: true, minComposeFileVersion: 4, composeFileVersion: 3 };
    const items = attentionItems([{ kind: 'crawler-failed' }], version);
    expect(items.map(i => i.kind)).toEqual(['crawler-failed', 'compose-outdated']);
    expect(items[1]).toMatchObject({ severity: 'warning', command: COMPOSE_COMMAND });
    expect(items[1].body).toContain('expects compose file version 4, yours is 3');
  });

  it('says "unknown" for a compose file without a version', () => {
    expect(composeItem({ composeFileOutdated: true, minComposeFileVersion: 4 }).body).toContain('yours is unknown');
  });

  it('adds nothing for an up-to-date compose file or no version answer', () => {
    expect(composeItem({ composeFileOutdated: false })).toBeNull();
    expect(attentionItems(undefined, null)).toEqual([]);
  });
});

describe('overdueText', () => {
  it('reads minutes, hours or days', () => {
    expect(overdueText(30)).toBe('30 minutes');
    expect(overdueText(89)).toBe('89 minutes');
    expect(overdueText(90)).toBe('about 2 hours');
    expect(overdueText(35 * 60)).toBe('about 35 hours');
    expect(overdueText(36 * 60)).toBe('2 days');
    expect(overdueText(3 * 24 * 60)).toBe('3 days');
  });
});

describe('itemSubline', () => {
  it('names when a crawler failed and its last good run', () => {
    expect(itemSubline({ kind: 'crawler-failed', at: hoursAgo(10), since: hoursAgo(34) }))
      .toBe('Failed 10h ago. Last good run 1d ago.');
    expect(itemSubline({ kind: 'crawler-failed', at: hoursAgo(1), since: null }))
      .toBe('Failed 1h ago. It has not run successfully yet.');
  });

  it('says how late a crawler is, and when it last started', () => {
    expect(itemSubline({ kind: 'crawler-late', at: hoursAgo(50), lateMinutes: 25 * 60 }))
      .toBe('about 25 hours overdue. Last started 2d ago.');
    expect(itemSubline({ kind: 'crawler-late', at: null, lateMinutes: 45 })).toBe('45 minutes overdue. It has never started.');
  });

  it('asks about the worker when jobs wait', () => {
    expect(itemSubline({ kind: 'jobs-waiting', at: hoursAgo(1) })).toBe('Waiting since 1h ago. Is the worker running?');
  });

  it('dates a failed plugin or account-matching run', () => {
    expect(itemSubline({ kind: 'plugin-failed', at: hoursAgo(2) })).toBe('Failed 2h ago.');
    expect(itemSubline({ kind: 'linking-failed', at: hoursAgo(3) })).toBe('Failed 3h ago.');
  });

  it('uses the body of any other item, or nothing', () => {
    expect(itemSubline({ kind: 'compose-outdated', body: 'b' })).toBe('b');
    expect(itemSubline({ kind: 'other' })).toBeNull();
  });
});

describe('itemAction', () => {
  const allow = () => true;
  it('labels the link after where it opens', () => {
    expect(itemAction({ target: { page: 'admin?sub=crawlers', permission: 'admin.crawlers' } }, allow))
      .toEqual({ label: 'Open crawlers', page: 'admin?sub=crawlers' });
    expect(itemAction({ target: { page: 'admin?sub=plugins' } }, allow).label).toBe('Open context plugins');
    expect(itemAction({ target: { page: 'admin?sub=account-linking' } }, allow).label).toBe('Open account linking');
    expect(itemAction({ target: { page: 'elsewhere' } }, allow).label).toBe('Open');
  });

  it('offers no link to someone who may not open the settings, nor for an item without one', () => {
    const canOpen = vi.fn(() => false);
    expect(itemAction({ target: { page: 'admin?sub=crawlers', permission: 'admin.crawlers' } }, canOpen)).toBeNull();
    expect(canOpen).toHaveBeenCalledWith('admin.crawlers');
    expect(itemAction({ kind: 'compose-outdated' }, allow)).toBeNull();
  });
});

describe('markerLabel', () => {
  it('agrees with the number', () => {
    expect(markerLabel(1)).toBe('1 needs attention');
    expect(markerLabel(3)).toBe('3 need attention');
  });
});
