// Route tests for GET /contexts/:id/grouped-units. DB mocked; the SQL runs
// against PostgreSQL in contract-tests/contextUploadLevels.contract.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../../test-utils/routeTestKit.js';

vi.mock('../../db/connection.js');
import { query } from '../../db/connection.js';
process.env.USE_SQL = 'true';

const { default: router, shapeGroupedUnits, GROUPED_UNITS_SQL, MAX_GROUPED_UNITS } = await import('./groupedUnits.js');
const app = mountRouter(router);
const ID = '11111111-2222-3333-4444-555555555555';

beforeEach(() => query.mockReset());

const row = (over = {}) => ({
  id: 'p1', displayName: 'Privileged access', members: 14,
  answers: [{ role: 'Accountable', name: 'Sara' }, { role: 'Responsible', name: 'Bas' }, { role: 'Responsible', name: 'Ines' }],
  roles: [{ name: 'Test lead', members: 2 }],
  ...over,
});

describe('GET /api/contexts/:id/grouped-units', () => {
  it('lists each unit with its members, who answers for it apart by role, and its role names', async () => {
    query.mockResolvedValue({ rows: [row()] });
    const res = await request(app).get(`/api/contexts/${ID}/grouped-units`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: [{ id: 'p1', displayName: 'Privileged access', members: 14, accountable: ['Sara'], responsible: ['Bas', 'Ines'], roles: [{ name: 'Test lead', members: 2 }] }],
      truncated: false,
    });
    expect(query.mock.calls[0]).toEqual([GROUPED_UNITS_SQL, [ID]]);
  });

  it('refuses an id that is not a uuid, and says so when the read fails', async () => {
    expect((await request(app).get('/api/contexts/nope/grouped-units')).status).toBe(400);
    expect(query).not.toHaveBeenCalled();
    query.mockRejectedValueOnce(new Error('secret table detail'));
    const res = await request(app).get(`/api/contexts/${ID}/grouped-units`);
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});

describe('shapeGroupedUnits', () => {
  it('cuts the list at the limit and says so', () => {
    const rows = Array.from({ length: MAX_GROUPED_UNITS + 1 }, (_, i) => row({ id: `p${i}` }));
    const out = shapeGroupedUnits(rows);
    expect(out.data).toHaveLength(MAX_GROUPED_UNITS);
    expect(out.truncated).toBe(true);
    expect(shapeGroupedUnits(rows.slice(0, MAX_GROUPED_UNITS)).truncated).toBe(false);
  });

  it('reads a unit nobody answers for, without roles or a count, as empty', () => {
    expect(shapeGroupedUnits([{ id: 'p', displayName: 'P', members: null, answers: null, roles: null }]).data[0])
      .toEqual({ id: 'p', displayName: 'P', members: 0, accountable: [], responsible: [], roles: [] });
  });

  it('skips groupings deeper down and the grouping itself', () => {
    expect(GROUPED_UNITS_SQL).toContain(`"extendedAttributes"->>'groupedBy' IS NULL`);
    expect(GROUPED_UNITS_SQL).toContain('c.id <> $1');
  });
});
