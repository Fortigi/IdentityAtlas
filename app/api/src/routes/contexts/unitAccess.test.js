// Route tests for GET /contexts/:id/unit-access; the loader is mocked here and
// tested in contexts/unitAccess.test.js.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
vi.mock('../../contexts/unitAccess.js', () => ({ loadUnitAccess: vi.fn() }));
import { loadUnitAccess } from '../../contexts/unitAccess.js';
process.env.USE_SQL = 'true';

const { default: router } = await import('./unitAccess.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';

beforeEach(() => loadUnitAccess.mockReset());

describe('GET /api/contexts/:id/unit-access', () => {
  it('answers with what the loader reads for that context', async () => {
    loadUnitAccess.mockResolvedValue({ resourceContexts: [], people: [], resources: [], holdings: {}, others: {}, truncated: false });
    const res = await request(app).get(`/api/contexts/${ID}/unit-access`);
    expect(res.status).toBe(200);
    expect(res.body.resourceContexts).toEqual([]);
    expect(loadUnitAccess.mock.calls[0][1]).toBe(ID);
  });
  it('refuses an id that is not a uuid, and says so when the read fails', async () => {
    expect((await request(app).get('/api/contexts/nope/unit-access')).status).toBe(400);
    expect(loadUnitAccess).not.toHaveBeenCalled();
    loadUnitAccess.mockRejectedValueOnce(new Error('secret table detail'));
    const res = await request(app).get(`/api/contexts/${ID}/unit-access`);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});
