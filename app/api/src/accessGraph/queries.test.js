// The SQL loaders are SQL-blind here (src/db/__mocks__/connection.js); whether
// the SQL itself is right is the contract test's job
// (contract-tests/accessGraph.contract.test.js, real Postgres). These tests pin
// what the JS around the SQL decides: when no query is run at all, and what is
// handed to it and back.
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../db/connection.js');
import { query } from '../db/connection.js';
import { loadSynced } from './queries.js';

beforeEach(() => { query.mockReset(); });

describe('loadSynced — the synced pairs around the frontier', () => {
  it('asks nothing of the database when there are no accounts on the frontier', async () => {
    expect(await loadSynced([])).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('reads SyncedFrom links with either half among the ids, and returns the rows as they come', async () => {
    const rows = [{ principalId: 'entra-mia', relatedPrincipalId: 'ad-mia' }];
    query.mockResolvedValueOnce({ rows });
    expect(await loadSynced(['ad-mia', 'x'])).toBe(rows);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain(`"relationshipType" = 'SyncedFrom'`);
    expect(sql).toMatch(/"principalId" = ANY\(\$1::uuid\[\]\) OR pr\."relatedPrincipalId" = ANY\(\$1::uuid\[\]\)/);
    expect(params).toEqual([['ad-mia', 'x']]);
  });
});
