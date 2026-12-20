// Added columns on the Business roles list: GET /access-packages?columns= and
// the field list GET /access-package-columns. DB mocked; the column SQL itself
// comes from lib/listColumns.js (tested there), so these pin the wiring.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { mountRouter } from '../../test-utils/routeTestKit.js';

process.env.USE_SQL = 'true';

const getResourceColumns = vi.fn();
const businessRoleColumns = vi.fn();
vi.mock('../db/connection.js');
vi.mock('../middleware/auth.js', () => ({ requirePermission: () => (_q, _s, next) => next() }));
vi.mock('../db/columnCache.js', () => ({ getResourceColumns: (...a) => getResourceColumns(...a) }));
vi.mock('../lib/businessRoleColumns.js', () => ({ businessRoleColumns: (...a) => businessRoleColumns(...a) }));

const { query, queryOne } = await import('../db/connection.js');
const { default: router } = await import('./businessRoleList.js');
const app = mountRouter(router);

const RES = '11111111-1111-1111-1111-111111111111';
const cols = (keys) => `/api/access-packages?columns=${encodeURIComponent(JSON.stringify(keys))}`;

beforeEach(() => {
  query.mockReset();
  queryOne.mockReset().mockResolvedValue({ t: null });
  getResourceColumns.mockReset().mockResolvedValue([{ name: 'description' }, { name: 'externalId' }]);
  businessRoleColumns.mockReset();
});

describe('GET /access-packages?columns=', () => {
  it('selects each asked column under a positional alias and returns it under row.columns', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP1', _lc0: 'Grants payroll', _lc1: 'Payroll catalog', _lc2: 3 }] })
      .mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get(cols(['externalId', 'rel.catalogs.displayName', 'rel.members']));

    expect(res.status).toBe(200);
    expect(res.body.data[0].columns).toEqual({ externalId: 'Grants payroll', 'rel.catalogs.displayName': 'Payroll catalog', 'rel.members': 3 });
    expect(res.body.data[0]).not.toHaveProperty('_lc0');
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain('ap."externalId" AS "_lc0"');
    expect(sql).toMatch(/AS "_lc1"/);
    expect(sql).toMatch(/AS "_lc2"/);
    // The count query is not widened by the extra columns.
    expect(String(query.mock.calls[1][0])).not.toContain('_lc');
  });

  it('skips a name that is not a Resources column, so it never reaches the SQL', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP1' }] }).mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get(cols(['nope"; DROP TABLE x; --']));
    expect(res.status).toBe(200);
    expect(String(query.mock.calls[0][0])).not.toContain('_lc');
    expect(res.body.data[0]).not.toHaveProperty('columns');
  });

  it('without ?columns= neither looks up the Resources columns nor adds a columns property', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: RES, displayName: 'AP1' }] }).mockResolvedValueOnce({ rows: [{ total: 1 }] });
    const res = await request(app).get('/api/access-packages');
    expect(res.body.data[0]).not.toHaveProperty('columns');
    expect(getResourceColumns).not.toHaveBeenCalled();
  });
});

describe('GET /access-package-columns', () => {
  it('returns the business role field list', async () => {
    businessRoleColumns.mockResolvedValueOnce([{ column: 'description', values: ['x'] }]);
    const res = await request(app).get('/api/access-package-columns');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ column: 'description', values: ['x'] }]);
  });

  it('answers an empty list when discovery fails, so the page still loads', async () => {
    businessRoleColumns.mockRejectedValueOnce(new Error('boom'));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(app).get('/api/access-package-columns');
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    err.mockRestore();
  });
});
