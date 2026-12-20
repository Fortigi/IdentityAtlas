import { describe, it, expect } from 'vitest';
import { areaLabel, describeEvent, eventsUrl, outcomeOf, validRetention } from './auditLog.helpers';

describe('areaLabel', () => {
  it('turns an area into words, with the admin part behind it', () => {
    expect(areaLabel('tags')).toBe('tags');
    expect(areaLabel('context-plugins')).toBe('context plugins');
    expect(areaLabel('admin/crawler-configs')).toBe('crawler configs (admin)');
  });
  it('has a word for an event without an area', () => {
    expect(areaLabel(null)).toBe('something');
    expect(areaLabel('')).toBe('something');
  });
});

describe('describeEvent', () => {
  it('says what kind of thing happened where', () => {
    expect(describeEvent({ kind: 'signin', method: 'GET', area: 'sign-in' })).toBe('Signed in');
    expect(describeEvent({ kind: 'read', method: 'POST', area: 'matrix' })).toBe('Viewed matrix');
    expect(describeEvent({ kind: 'write', method: 'POST', area: 'tags' })).toBe('Added or ran tags');
    expect(describeEvent({ kind: 'write', method: 'PUT', area: 'admin/audit-log' })).toBe('Changed audit log (admin)');
    expect(describeEvent({ kind: 'write', method: 'PATCH', area: 'contexts' })).toBe('Changed contexts');
    expect(describeEvent({ kind: 'write', method: 'DELETE', area: 'tags' })).toBe('Deleted tags');
    expect(describeEvent({ kind: 'write', method: 'PURGE', area: 'tags' })).toBe('Changed tags');
  });
});

describe('outcomeOf', () => {
  it('splits ok, refused and failed on the status', () => {
    expect(outcomeOf(200)).toBe('ok');
    expect(outcomeOf(399)).toBe('ok');
    expect(outcomeOf(null)).toBe('ok');
    expect(outcomeOf(401)).toBe('refused');
    expect(outcomeOf(403)).toBe('refused');
    expect(outcomeOf(400)).toBe('failed');
    expect(outcomeOf(404)).toBe('failed');
    expect(outcomeOf(500)).toBe('failed');
  });
});

describe('eventsUrl', () => {
  it('is the bare endpoint without filters', () => {
    expect(eventsUrl()).toBe('/api/admin/audit-log');
    expect(eventsUrl({ user: null, kind: '', q: '' })).toBe('/api/admin/audit-log');
  });
  it('carries every filter, encoded', () => {
    expect(eventsUrl({ user: 'jan@x.nl', kind: 'write', q: 'a b&c', before: 40, limit: 100 }))
      .toBe('/api/admin/audit-log?user=jan%40x.nl&kind=write&q=a+b%26c&before=40&limit=100');
  });
});

describe('validRetention', () => {
  it('accepts whole days from 0 to 3650', () => {
    expect(validRetention('0')).toBe(true);
    expect(validRetention('180')).toBe(true);
    expect(validRetention('3650')).toBe(true);
  });
  it('refuses empty, fractional, negative and too large', () => {
    expect(validRetention('')).toBe(false);
    expect(validRetention(' ')).toBe(false);
    expect(validRetention('1.5')).toBe(false);
    expect(validRetention('-1')).toBe(false);
    expect(validRetention('3651')).toBe(false);
    expect(validRetention('abc')).toBe(false);
  });
});
