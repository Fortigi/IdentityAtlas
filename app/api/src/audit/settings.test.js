import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';
import {
  readSettings, writeSettings, settingsError, levelRecords, parseLevel, parseRetentionDays,
  resetSettingsCache, CACHE_TTL_MS, LEVEL_KEY, RETENTION_KEY,
} from './settings.js';

beforeEach(() => { query.mockReset(); resetSettingsCache(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

const stored = (level, days) => ({ rows: [
  { configKey: LEVEL_KEY, configValue: level },
  { configKey: RETENTION_KEY, configValue: days },
] });

describe('readSettings', () => {
  it('defaults to changes only, kept 180 days, when nothing is stored', async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await readSettings()).toEqual({ level: 'writes', retentionDays: 180 });
    expect(query.mock.calls[0][1]).toEqual([[LEVEL_KEY, RETENTION_KEY]]);
  });

  it('reads what is stored, whichever row comes first', async () => {
    query.mockResolvedValue(stored('all', '30'));
    expect(await readSettings()).toEqual({ level: 'all', retentionDays: 30 });
    resetSettingsCache();
    query.mockResolvedValue({ rows: [...stored('off', '7').rows].reverse() });
    expect(await readSettings()).toEqual({ level: 'off', retentionDays: 7 });
  });

  it('falls back per setting when a stored value is not valid', async () => {
    query.mockResolvedValue(stored('everything', '-5'));
    expect(await readSettings()).toEqual({ level: 'writes', retentionDays: 180 });
  });

  it('asks the database once within the cache window and again after it', async () => {
    query.mockResolvedValue(stored('off', '0'));
    await readSettings(1000);
    await readSettings(1000 + CACHE_TTL_MS - 1);
    expect(query).toHaveBeenCalledTimes(1);
    await readSettings(1000 + CACHE_TTL_MS);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('gives the defaults when the table cannot be read, and asks again next time', async () => {
    query.mockRejectedValueOnce(new Error('boom'));
    expect(await readSettings(1000)).toEqual({ level: 'writes', retentionDays: 180 });
    expect(console.error).toHaveBeenCalledWith('Audit log settings not read, using the defaults:', 'boom');
    query.mockResolvedValue(stored('all', '7'));
    expect(await readSettings(1001)).toEqual({ level: 'all', retentionDays: 7 });
  });
});

describe('writeSettings', () => {
  it('stores both values and is what the next read returns, without a query', async () => {
    query.mockResolvedValue({ rowCount: 2 });
    expect(await writeSettings({ level: 'off', retentionDays: 14 }, 5000)).toEqual({ level: 'off', retentionDays: 14 });
    expect(query.mock.calls[0][1]).toEqual(['AUDIT_LOG_LEVEL', 'off', 'AUDIT_LOG_RETENTION_DAYS', '14']);
    expect(await readSettings(5001)).toEqual({ level: 'off', retentionDays: 14 });
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('settingsError', () => {
  it('accepts the three levels and 0–3650 days', () => {
    expect(settingsError({ level: 'off', retentionDays: 0 })).toBeNull();
    expect(settingsError({ level: 'writes', retentionDays: 3650 })).toBeNull();
    expect(settingsError({ level: 'all', retentionDays: 1 })).toBeNull();
  });
  it('names what is wrong', () => {
    expect(settingsError({ level: 'reads', retentionDays: 1 })).toBe('level must be one of: off, writes, all');
    expect(settingsError({ level: 'all', retentionDays: 3651 })).toBe('retentionDays must be a whole number from 0 to 3650');
    expect(settingsError({ level: 'all', retentionDays: -1 })).toMatch(/retentionDays/);
    expect(settingsError({ level: 'all', retentionDays: 1.5 })).toMatch(/retentionDays/);
    expect(settingsError({ level: 'all', retentionDays: '30' })).toMatch(/retentionDays/);
    expect(settingsError()).toMatch(/level/);
  });
});

describe('levelRecords', () => {
  it('off keeps nothing', () => {
    expect(['signin', 'read', 'write'].map(k => levelRecords('off', k))).toEqual([false, false, false]);
  });
  it('writes keeps sign-ins and changes, not reads', () => {
    expect(['signin', 'read', 'write'].map(k => levelRecords('writes', k))).toEqual([true, false, true]);
  });
  it('all keeps everything', () => {
    expect(['signin', 'read', 'write'].map(k => levelRecords('all', k))).toEqual([true, true, true]);
  });
});

describe('parsers', () => {
  it('parseLevel keeps a known level and replaces anything else', () => {
    expect(parseLevel('all')).toBe('all');
    expect(parseLevel('ALL')).toBe('writes');
    expect(parseLevel(undefined)).toBe('writes');
  });
  it('parseRetentionDays keeps 0 and the maximum, and replaces what is out of range', () => {
    expect(parseRetentionDays('0')).toBe(0);
    expect(parseRetentionDays('3650')).toBe(3650);
    expect(parseRetentionDays('3651')).toBe(180);
    expect(parseRetentionDays('abc')).toBe(180);
  });
});
