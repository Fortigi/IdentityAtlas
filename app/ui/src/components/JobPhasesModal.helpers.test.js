import { describe, it, expect } from 'vitest';
import {
  fmtMs,
  statusTextClass,
  SYNC_MODE_BADGES,
  PHASE_DOTS,
  DEFAULT_DOT,
} from './JobPhasesModal.helpers.js';

describe('fmtMs', () => {
  it('renders an em-dash for null/undefined', () => {
    expect(fmtMs(null)).toBe('—');
    expect(fmtMs(undefined)).toBe('—');
  });
  it('renders sub-second durations in milliseconds', () => {
    expect(fmtMs(0)).toBe('0 ms');
    expect(fmtMs(300)).toBe('300 ms');
    expect(fmtMs(999)).toBe('999 ms');
  });
  it('renders seconds up to a minute', () => {
    expect(fmtMs(1000)).toBe('1s');
    expect(fmtMs(1200)).toBe('1.2s');
    expect(fmtMs(59000)).toBe('59s');
  });
  it('renders minutes and seconds past a minute', () => {
    expect(fmtMs(60000)).toBe('1m 0s');
    expect(fmtMs(65000)).toBe('1m 5s');
    expect(fmtMs(125000)).toBe('2m 5s');
  });
});

describe('statusTextClass', () => {
  // Each status is ONE token class: the token already carries both themes, so a
  // `dark:` counterpart here would be the sprawl coming back (#1903).
  it('gives failed the danger token', () => {
    expect(statusTextClass('failed')).toBe('text-danger');
  });
  it('gives completed the success token', () => {
    expect(statusTextClass('completed')).toBe('text-success');
  });
  it('falls back to the muted token for any other status', () => {
    expect(statusTextClass('running')).toBe('text-text-muted');
    expect(statusTextClass(undefined)).toBe('text-text-muted');
  });
});

describe('display config tables', () => {
  it('names a Badge variant per sync mode rather than a class string', () => {
    expect(SYNC_MODE_BADGES.full.label).toBe('full');
    expect(SYNC_MODE_BADGES.full.variant).toBe('warning');
    expect(SYNC_MODE_BADGES.delta.variant).toBe('neutral');
    // No table entry carries a class string any more — the shared Badge owns
    // the paint, so a mode cannot grow a private recipe.
    expect(SYNC_MODE_BADGES.full.className).toBeUndefined();
    expect(SYNC_MODE_BADGES.delta.className).toBeUndefined();
    expect(SYNC_MODE_BADGES.unknown).toBeUndefined();
  });
  it('maps phase statuses to token dot colours and falls back to a neutral dot', () => {
    expect(PHASE_DOTS.ok.cls).toBe('bg-success');
    expect(PHASE_DOTS.failed.cls).toBe('bg-danger');
    expect(PHASE_DOTS.skipped.cls).toBe('bg-text-muted');
    expect(PHASE_DOTS.pending).toBeUndefined();
    expect(DEFAULT_DOT.cls).toBe('bg-border');
    expect(DEFAULT_DOT.title).toBeUndefined();
  });
});
