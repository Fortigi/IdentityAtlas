// The admin-feature registry itself: what it accepts, what it refuses, and what
// the shipped manifests add up to.
//
// Every derived central list (the permission catalog, the gated-endpoint map,
// the route table, the table classification, the clean-database seed) is built
// from these exports, so a validator that waves a wrong manifest through
// mis-gates the app without any single list looking wrong. The negative cases
// below are the point of the file — each one is a manifest that would otherwise
// register half a feature.
//
// Cross-package checks (the UI halves) and the "no admin.* left in a base set"
// rules need files outside app/api, so they live in features.guard.test.js.

import { describe, it, expect } from 'vitest';
import {
  validateManifest, featureKeys, MANIFEST_FIELDS, FEATURE_PERMISSION_KEY,
  FEATURE_MANIFESTS, FEATURE_PERMISSIONS, FEATURE_GATED_ENDPOINTS,
  FEATURE_ROUTE_PERMISSIONS, FEATURE_TABLES, FEATURE_SEEDS, FEATURES_DIR,
} from './index.js';

const WHERE = 'src/features/x/manifest.js';
const valid = (over = {}) => ({ key: 'x', ...over });
const reject = (over) => () => validateManifest(valid(over), 'x', WHERE);

describe('validateManifest — accepts a well-formed manifest', () => {
  it('accepts the smallest valid manifest: a key and nothing else', () => {
    expect(validateManifest({ key: 'x' }, 'x', WHERE)).toEqual({ key: 'x' });
  });

  it('accepts a tab-only half, a permission-only half and a router-only half', () => {
    expect(() => validateManifest({ key: 'x', tab: true }, 'x', WHERE)).not.toThrow();
    expect(() => validateManifest(valid({
      permissions: { 'admin.x': { label: 'X', group: 'Admin', description: 'Does x.' } },
    }), 'x', WHERE)).not.toThrow();
    expect(() => validateManifest({ key: 'x', router: true }, 'x', WHERE)).not.toThrow();
  });

  it('freezes what it returns, so a consumer cannot edit a feature declaration', () => {
    const frozen = validateManifest(valid({ tab: true }), 'x', WHERE);
    expect(Object.isFrozen(frozen)).toBe(true);
  });
});

describe('validateManifest — refuses a half-registered feature', () => {
  it('names the manifest file in every failure', () => {
    expect(reject({ key: 'wrong' })).toThrow(WHERE);
    expect(reject({ nope: 1 })).toThrow(WHERE);
  });

  it('refuses a key that does not match its directory', () => {
    // The directory name is what the UI half is matched against, so a mismatch
    // would register the tab of one feature against the permissions of another.
    expect(reject({ key: 'audit-log' })).toThrow(/must match its directory name "x"/);
  });

  it('refuses an unknown field — a typo registers nothing, silently', () => {
    expect(reject({ permission: {} })).toThrow(/unknown field\(s\) permission/);
    expect(reject({ tabs: true })).toThrow(/unknown field\(s\) tabs/);
  });

  it('refuses a non-object default export', () => {
    for (const value of [null, undefined, 'audit-log', [{ key: 'x' }], 7]) {
      expect(() => validateManifest(value, 'x', WHERE)).toThrow(/must be an object/);
    }
  });

  it('refuses anything but `true` for the tab and router markers', () => {
    // A truthy-but-not-true value (a string, an object) would make the
    // cross-package guard believe a tab exists that the UI never declares.
    for (const tab of [false, 'yes', 1, {}]) expect(reject({ tab })).toThrow(/`tab` is a marker/);
    for (const router of [false, 'router.js', 1]) expect(reject({ router })).toThrow(/`router` is a marker/);
  });

  it('refuses a permission key that is not an admin.* catalog key', () => {
    const def = { label: 'X', group: 'Admin', description: 'Does x.' };
    for (const key of ['data.read', 'admin', 'admin.', 'Admin.X', 'admin.X', '']) {
      expect(reject({ permissions: { [key]: def } }), key).toThrow(/not a well-formed admin permission key/);
    }
    expect(FEATURE_PERMISSION_KEY.test('admin.audit-log')).toBe(true);
  });

  it('refuses a permission without a label, a group or a description', () => {
    const full = { label: 'X', group: 'Admin', description: 'Does x.' };
    for (const missing of ['label', 'group', 'description']) {
      const def = { ...full, [missing]: '  ' };
      expect(reject({ permissions: { 'admin.x': def } }), missing).toThrow(/needs a label, a group and a description/);
    }
    expect(reject({ permissions: { 'admin.x': 'X' } })).toThrow(/needs a label, a group and a description/);
  });

  it('refuses a gated endpoint without a method and a path', () => {
    expect(reject({ gatedEndpoints: { 'admin.x': { path: '/api/x' } } })).toThrow(/needs a method and a path/);
    expect(reject({ gatedEndpoints: { 'admin.x': { method: 'GET' } } })).toThrow(/needs a method and a path/);
  });

  it('refuses a route key that is not "<METHOD> /<path>"', () => {
    for (const route of ['/admin/x', 'GET admin/x', 'FETCH /admin/x', 'get /admin/x']) {
      expect(reject({ routePermissions: { [route]: ['admin.x'] } }), route).toThrow(/must read "<METHOD> \/<path>"/);
    }
  });

  it('refuses a route with no permissions — an empty list opens the route to nobody, quietly', () => {
    for (const perms of [[], 'admin.x', [''], [null]]) {
      expect(reject({ routePermissions: { 'GET /admin/x': perms } })).toThrow(/needs a non-empty list of permissions/);
    }
  });

  it('refuses a table entry without a table, a label or a reason', () => {
    expect(reject({ tables: [{ table: 'X', label: 'audit' }] })).toThrow(/needs a table, a label and a reason/);
    expect(reject({ tables: [{ label: 'audit', reason: 'Because.' }] })).toThrow(/needs a table, a label and a reason/);
    expect(reject({ tables: ['X'] })).toThrow(/needs a table, a label and a reason/);
  });

  it('refuses a seed that is not a function', () => {
    expect(reject({ seed: 'INSERT INTO …' })).toThrow(/`seed` must be a function/);
  });
});

describe('featureKeys', () => {
  it('lists the feature directories, sorted, and no loose file', () => {
    const keys = featureKeys(FEATURES_DIR);
    expect(keys).toEqual([...keys].sort());
    expect(keys).toContain('audit-log');
    // index.js / routers.js / the guard tests are files, not features.
    expect(keys.some(k => k.endsWith('.js'))).toBe(false);
  });
});

describe('the shipped manifests', () => {
  it('declares a manifest for every feature directory, in directory order', () => {
    expect(FEATURE_MANIFESTS.map(m => m.key)).toEqual(featureKeys(FEATURES_DIR));
  });

  it('declares the field set this module knows about and nothing else', () => {
    const used = new Set(FEATURE_MANIFESTS.flatMap(m => Object.keys(m)));
    expect([...used].filter(f => !MANIFEST_FIELDS.includes(f))).toEqual([]);
  });

  it('owns the nine admin.* permissions, each exactly once', () => {
    const owners = FEATURE_MANIFESTS.flatMap(m => Object.keys(m.permissions || {}));
    expect(owners.sort()).toEqual([
      'admin.audit-log', 'admin.auth', 'admin.context-plugins', 'admin.crawlers',
      'admin.csv-import', 'admin.feature-flags', 'admin.llm', 'admin.read-tokens', 'admin.systems',
    ]);
    expect(Object.keys(FEATURE_PERMISSIONS).sort()).toEqual(owners.sort());
  });

  it('declares each route and each table exactly once across all features', () => {
    const routes = FEATURE_MANIFESTS.flatMap(m => Object.keys(m.routePermissions || {}));
    expect(routes.filter((r, i) => routes.indexOf(r) !== i)).toEqual([]);
    expect(Object.keys(FEATURE_ROUTE_PERMISSIONS)).toHaveLength(routes.length);
    const tables = FEATURE_TABLES.map(t => t.table);
    expect(tables.filter((t, i) => tables.indexOf(t) !== i)).toEqual([]);
  });

  it('exposes the audit-log feature end to end — the worked example of #2023', () => {
    const auditLog = FEATURE_MANIFESTS.find(m => m.key === 'audit-log');
    expect(auditLog.tab).toBe(true);
    expect(auditLog.router).toBe(true);
    expect(FEATURE_PERMISSIONS['admin.audit-log'].label).toBe('Audit log');
    expect(FEATURE_PERMISSIONS['admin.audit-log'].group).toBe('Admin');
    expect(FEATURE_GATED_ENDPOINTS['admin.audit-log']).toEqual({ method: 'GET', path: '/api/admin/audit-log' });
    expect(FEATURE_ROUTE_PERMISSIONS['GET /admin/audit-log']).toEqual(['admin.audit-log']);
    expect(FEATURE_TABLES.find(t => t.table === 'AuditLog').label).toBe('audit');
    expect(FEATURE_SEEDS.map(s => s.key)).toContain('audit-log');
  });

  it('runs each feature seed against the handed query function and collects its expectations', async () => {
    const sql = [];
    const q = async (text, params) => { sql.push([text, params]); return { rows: [{ id: 1 }] }; };
    const one = async (text, params) => (await q(text, params)).rows[0];
    const rows = [];
    for (const { seed } of FEATURE_SEEDS) rows.push(...await seed({ q, one, mark: 'probe-mark' }));

    // Every seeded row is an expectation naming a table the features own, and
    // every one of them must survive a clean (they are all kept labels).
    const owned = new Set(FEATURE_TABLES.map(t => t.table));
    expect(rows.every(r => owned.has(r.table)), rows.map(r => r.table).join(',')).toBe(true);
    expect([...new Set(rows.map(r => r.expect))]).toEqual(['kept']);
    expect(sql.some(([text]) => /INSERT INTO "AuditLog"/.test(text))).toBe(true);
    expect(sql.every(([, params]) => !params || params.every(p => p !== undefined))).toBe(true);
  });
});
