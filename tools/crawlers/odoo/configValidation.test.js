/**
 * Tests for odoo's crawler.json configSchema, exercised through the
 * manifest-driven validateCrawlerConfig() engine: what a saved config must
 * carry, and which optional settings it accepts.
 */
import { describe, it, expect } from 'vitest';
import { validateCrawlerConfig } from '@api/crawlerManifests.js';

const v = (config) => validateCrawlerConfig('odoo', config);
const BASE = 'https://hr.example.com';

describe('validateCrawlerConfig (odoo)', () => {
  it('is valid with a URL and an API key', () => {
    expect(v({ baseUrl: BASE, apiToken: 'k' })).toBeNull();
  });
  it('errors when baseUrl is missing or empty', () => {
    expect(v({ apiToken: 'k' })).toMatch(/baseUrl/);
    expect(v({ baseUrl: '', apiToken: 'k' })).toMatch(/baseUrl/);
  });
  it('errors when the API key is missing or empty (the field the vault re-supplies)', () => {
    expect(v({ baseUrl: BASE })).toMatch(/apiToken/);
    expect(v({ baseUrl: BASE, apiToken: '' })).toMatch(/apiToken/);
  });
  it('accepts the optional settings the wizard writes', () => {
    expect(v({
      baseUrl: BASE, apiToken: 'k', database: 'iidemos', systemName: 'HR', employeeIdField: 'barcode',
      allowPrivateNetwork: true, allowInsecureHttp: false, pageSize: 200,
      selectedObjects: { employees: true, formerEmployees: false, departments: true },
    })).toBeNull();
  });
  it('rejects a phase toggle that is not a boolean', () => {
    expect(v({ baseUrl: BASE, apiToken: 'k', selectedObjects: { employees: 'yes' } })).toMatch(/employees/);
  });
});
