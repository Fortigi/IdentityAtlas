// Route tests for GET /identities/:id/history. The read is mocked; its SQL runs
// against PostgreSQL in contract-tests/personHistory.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
vi.mock('../../history/personHistory.js', async (orig) => ({ ...(await orig()), loadPersonHistory: vi.fn() }));
process.env.USE_SQL = 'true';
import * as db from '../../db/connection.js';
import { loadPersonHistory } from '../../history/personHistory.js';

const { default: router } = await import('./history.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';
const PERSON = { id: ID, displayName: 'Ann Example' };
const loaded = { accounts: [], employment: [{ validFrom: '2026-01-01', department: 'Marketing' }], access: [], counts: { current: 0, ended: 0, startKnown: 0 }, sourcedSince: null, truncated: false };

beforeEach(() => { db.queryOne.mockReset(); loadPersonHistory.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('GET /api/identities/:id/history', () => {
  it('the person and their history', async () => {
    db.queryOne.mockResolvedValue(PERSON);
    loadPersonHistory.mockResolvedValue(loaded);
    const res = await request(app).get(`/api/identities/${ID}/history`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ person: PERSON, ...loaded });
    expect(db.queryOne.mock.calls[0][1]).toEqual([ID]);
    expect(loadPersonHistory.mock.calls[0][1]).toBe(ID);
  });

  it('400 for an id that is not a uuid, before anything is read', async () => {
    const res = await request(app).get('/api/identities/nope/history');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid identity ID' });
    expect(db.queryOne).not.toHaveBeenCalled();
  });

  it('404 for a person who is not there, without reading a history', async () => {
    db.queryOne.mockResolvedValue(null);
    const res = await request(app).get(`/api/identities/${ID}/history`);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Identity not found' });
    expect(loadPersonHistory).not.toHaveBeenCalled();
  });

  it('500 without the database error when the read fails', async () => {
    db.queryOne.mockResolvedValue(PERSON);
    loadPersonHistory.mockRejectedValue(new Error('relation "AssignmentEvents" does not exist'));
    const res = await request(app).get(`/api/identities/${ID}/history`);
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: 'Failed to load the history' });
  });
});
