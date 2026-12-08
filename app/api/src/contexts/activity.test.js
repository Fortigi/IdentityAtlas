// contexts/activity.js — the writes behind "last used" / "last changed".

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';
import {
  recordContextUse, recordTagUseByName, recordContextChange, resetUseStamps, USE_STAMP_INTERVAL_MS,
} from './activity.js';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const T0 = 1_800_000_000_000;

let errorSpy;
beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue({ rowCount: 1 });
  resetUseStamps();
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => errorSpy.mockRestore());

describe('recordContextUse', () => {
  it('stamps each context once, with who used it', async () => {
    query.mockResolvedValueOnce({ rowCount: 2 });
    expect(await recordContextUse([A, B, A], 'ann@example.com', T0)).toBe(2);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual([[A, B], 'ann@example.com']);
    expect(sql).toContain('INSERT INTO "ContextActivity" ("contextId", "lastUsedAt", "lastUsedBy")');
    // An id that is no context is skipped, not a foreign-key error.
    expect(sql).toContain('FROM "Contexts" c WHERE c.id = ANY($1::uuid[])');
    expect(sql).toContain('SET "lastUsedAt" = EXCLUDED."lastUsedAt", "lastUsedBy" = EXCLUDED."lastUsedBy"');
    expect(sql).not.toContain('lastChanged');
  });

  it('does not stamp the same context again within the hour, and does just after it', async () => {
    await recordContextUse([A], 'ann', T0);
    expect(await recordContextUse([A], 'bob', T0 + USE_STAMP_INTERVAL_MS - 1)).toBe(0);
    expect(query).toHaveBeenCalledTimes(1);

    await recordContextUse([A], 'bob', T0 + USE_STAMP_INTERVAL_MS);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[1][1]).toEqual([[A], 'bob']);
  });

  it('still stamps a context that was not used yet when another one was', async () => {
    await recordContextUse([A], 'ann', T0);
    await recordContextUse([A, B], 'ann', T0 + 1000);
    expect(query.mock.calls[1][1]).toEqual([[B], 'ann']);
  });

  it('writes nothing for no ids', async () => {
    expect(await recordContextUse([], 'ann', T0)).toBe(0);
    expect(await recordContextUse(undefined, 'ann', T0)).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });

  it('resolves 0 and logs when the write fails — it never rejects', async () => {
    query.mockRejectedValueOnce(new Error('relation missing'));
    await expect(recordContextUse([A], 'ann', T0)).resolves.toBe(0);
    expect(errorSpy).toHaveBeenCalledWith('Context activity (use) not recorded:', 'relation missing');
  });

  it('resolves 0 when the driver returns nothing', async () => {
    query.mockResolvedValueOnce(undefined);
    await expect(recordContextUse([A], 'ann', T0)).resolves.toBe(0);
  });
});

describe('recordTagUseByName', () => {
  it('resolves the tag by name within the entity types of the list', async () => {
    await recordTagUseByName('Finance', ['resource', 'group'], 'ann', T0);
    const [sql, params] = query.mock.calls[0];
    expect(params).toEqual(['Finance', ['resource', 'group'], 'ann']);
    expect(sql).toContain('FROM "GraphTags" t');
    expect(sql).toContain('WHERE t."name" = $1 AND t."entityType" = ANY($2::text[])');
  });

  it('throttles per name and entity type: the same name on another list is another tag', async () => {
    await recordTagUseByName('Finance', ['user'], 'ann', T0);
    await recordTagUseByName('Finance', ['user'], 'ann', T0 + 5);
    expect(query).toHaveBeenCalledTimes(1);
    await recordTagUseByName('Finance', ['identity'], 'ann', T0 + 5);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('ignores an empty name', async () => {
    expect(await recordTagUseByName('', ['user'], 'ann', T0)).toBe(0);
    expect(query).not.toHaveBeenCalled();
  });
});

describe('recordContextChange', () => {
  it('stamps the change, never throttled, and leaves "last used" alone', async () => {
    await recordContextChange(A, 'ann');
    await recordContextChange(A, 'bob');
    expect(query).toHaveBeenCalledTimes(2);
    const [sql, params] = query.mock.calls[1];
    expect(params).toEqual([A, 'bob']);
    expect(sql).toContain('("contextId", "lastChangedAt", "lastChangedBy")');
    expect(sql).toContain('SET "lastChangedAt" = EXCLUDED."lastChangedAt", "lastChangedBy" = EXCLUDED."lastChangedBy"');
    expect(sql).not.toContain('lastUsed');
  });

  it('never rejects', async () => {
    query.mockRejectedValueOnce(new Error('down'));
    await expect(recordContextChange(A, 'ann')).resolves.toBe(0);
    expect(errorSpy).toHaveBeenCalledWith('Context activity (change) not recorded:', 'down');
  });
});
