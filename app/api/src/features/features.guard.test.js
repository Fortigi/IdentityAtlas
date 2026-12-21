// Guard: an admin feature is registered WHOLE, in its own two halves, or not at
// all.
//
// Adding one admin feature used to mean editing nine central lists — the
// permission catalog, the gated-endpoint map, the UI permission list, the route
// table, the admin barrel router, the admin tab list, the page map, the table
// classification and the clean-database seed (#2023). Each of those is now a
// base set merged with what the features declare, which only helps if the
// declarations cannot be bypassed. This file is what makes that true:
//
//   * nothing admin-owned may be hand-added back to a base set;
//   * the API half (src/features/<key>/manifest.js) and the UI half
//     (app/ui/src/components/admin/features/<key>.js) must agree — read
//     statically, the assignmentTypes.guard.test.js precedent, because the two
//     packages cannot import each other (the frontend build stages only app/ui/
//     and tools/crawlers, so one shared file would need staging into three
//     pipelines);
//   * a feature may not declare a gated endpoint for a permission it does not
//     own, nor a table a clean would delete.

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';

import { FEATURE_MANIFESTS, FEATURES_DIR, featureKeys } from './index.js';
import { BASE_PERMISSIONS, PERMISSIONS } from '../auth/permissions.js';
import { BASE_GATED_ENDPOINTS, GATED_ENDPOINTS } from '../auth/permissionManifest.js';
import { BASE_TABLE_CLASSIFICATION, TABLE_CLASSIFICATION, isRemovedLabel } from '../db/tableClassification.js';
import { BASE_ROUTE_PERMISSIONS, ROUTE_PERMISSIONS } from '../../test-utils/routePermissions.js';
import { repoRoot } from '../lib/repoRoot.js';

const UI_HALVES_DIR = join(repoRoot(), 'app', 'ui', 'src', 'components', 'admin', 'features');
const UI_SRC = join(repoRoot(), 'app', 'ui', 'src');

const manifestOf = (key) => FEATURE_MANIFESTS.find(m => m.key === key);
const ownedPermissions = (m) => Object.keys(m.permissions || {});

// ── The UI halves, read as text ──────────────────────────────────────────────
// Deliberately a static read, not an import: these modules import React and the
// '@ui/' alias, neither of which resolves from this package.
function readUiHalves() {
  return readdirSync(UI_HALVES_DIR).filter(f => f.endsWith('.js')).sort().map((file) => {
    const src = readFileSync(join(UI_HALVES_DIR, file), 'utf8');
    return {
      file,
      key: file.replace(/\.js$/, ''),
      declaredKey: src.match(/key:\s*'([^']+)'/)?.[1],
      hasTab: /\btab:\s*\{/.test(src),
      requires: [...(src.match(/requires:\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map(m => m[1]),
      lazyImports: [...src.matchAll(/lazy\(\(\) => import\('([^']+)'\)\)/g)].map(m => m[1]),
    };
  });
}
const uiHalves = readUiHalves();

describe('the two halves of a feature agree', () => {
  it('finds both halves at all', () => {
    // A wrong directory would make every cross-package assertion vacuous.
    expect(uiHalves.length).toBeGreaterThan(10);
    expect(FEATURE_MANIFESTS.length).toBeGreaterThan(10);
    expect(uiHalves.map(h => h.key)).toContain('audit-log');
  });

  it('names every UI half after its own key', () => {
    const wrong = uiHalves.filter(h => h.declaredKey !== h.key);
    expect(wrong.map(h => `${h.file} declares key "${h.declaredKey}"`)).toEqual([]);
  });

  it('pairs every UI half with an API manifest of the same key', () => {
    const orphans = uiHalves.filter(h => !manifestOf(h.key));
    expect(orphans.map(h => h.file),
      'a tab with no API half registers no permission, route or table — add app/api/src/features/<key>/manifest.js',
    ).toEqual([]);
  });

  it('pairs every API manifest that claims a tab with a UI half that declares one', () => {
    const missing = FEATURE_MANIFESTS.filter(m => m.tab && !uiHalves.find(h => h.key === m.key && h.hasTab));
    expect(missing.map(m => m.key),
      'manifest says `tab: true` but app/ui/src/components/admin/features/<key>.js declares no tab',
    ).toEqual([]);
    // …and the other way round: a UI half with a tab needs the marker, which is
    // what makes the check above able to fail.
    const unmarked = uiHalves.filter(h => h.hasTab && !manifestOf(h.key)?.tab);
    expect(unmarked.map(h => h.file), 'add `tab: true` to this feature\'s API manifest').toEqual([]);
  });

  it('requires only permissions the catalog knows', () => {
    const unknown = uiHalves.flatMap(h => h.requires.filter(p => !(p in PERMISSIONS)).map(p => `${h.file}: ${p}`));
    expect(unknown).toEqual([]);
  });

  it('points every lazy page at a module that exists on disk', () => {
    const broken = uiHalves.flatMap(h => h.lazyImports
      .filter(spec => !['.js', '.jsx'].some(ext => existsSync(join(UI_SRC, `${spec.replace(/^@ui\//, '')}${ext}`))))
      .map(spec => `${h.file}: ${spec}`));
    expect(broken, 'the page module named here does not exist').toEqual([]);
  });

  it('ships a router.js for every manifest that claims one, and claims one for every router.js', () => {
    const claimedButMissing = FEATURE_MANIFESTS
      .filter(m => m.router && !existsSync(join(FEATURES_DIR, m.key, 'router.js')))
      .map(m => m.key);
    expect(claimedButMissing, 'manifest says `router: true` but the feature ships no router.js').toEqual([]);

    const presentButUnclaimed = featureKeys(FEATURES_DIR)
      .filter(key => existsSync(join(FEATURES_DIR, key, 'router.js')) && !manifestOf(key)?.router);
    expect(presentButUnclaimed, 'this feature has a router.js that routes/admin.js never mounts').toEqual([]);
  });
});

describe('a feature declares only what it owns', () => {
  it('gates only its own permissions', () => {
    const stolen = FEATURE_MANIFESTS.flatMap(m => Object.keys(m.gatedEndpoints || {})
      .filter(p => !ownedPermissions(m).includes(p))
      .map(p => `${m.key} declares a gated endpoint for ${p}, which it does not own`));
    expect(stolen).toEqual([]);
  });

  it('declares each permission, route and table exactly once across all features', () => {
    const dupes = (xs) => xs.filter((x, i) => xs.indexOf(x) !== i);
    expect(dupes(FEATURE_MANIFESTS.flatMap(ownedPermissions))).toEqual([]);
    expect(dupes(FEATURE_MANIFESTS.flatMap(m => Object.keys(m.routePermissions || {})))).toEqual([]);
    expect(dupes(FEATURE_MANIFESTS.flatMap(m => (m.tables || []).map(t => t.table)))).toEqual([]);
  });

  it('declares no table a clean would delete', () => {
    // tableClassification.js deletes removed tables in LISTED order, children
    // before parents — a global order per-feature manifests cannot express. So a
    // crawler/derived table belongs to the data model's base list, not a feature.
    const removed = FEATURE_MANIFESTS.flatMap(m => (m.tables || [])
      .filter(t => isRemovedLabel(t.label))
      .map(t => `${m.key}: ${t.table} is labelled ${t.label}`));
    expect(removed,
      'a feature manifest may declare KEPT tables only (curated / config / audit / secret); '
      + 'a crawler or derived table stays in BASE_TABLE_CLASSIFICATION, where the removal order lives',
    ).toEqual([]);
  });

  it('names a route expectation only in terms of catalog permissions', () => {
    const unknown = FEATURE_MANIFESTS.flatMap(m => Object.entries(m.routePermissions || {})
      .flatMap(([route, perms]) => perms.filter(p => !(p in PERMISSIONS)).map(p => `${m.key} ${route}: ${p}`)));
    expect(unknown).toEqual([]);
  });
});

describe('nothing admin-owned is left in a base set', () => {
  it('leaves no admin.* permission in BASE_PERMISSIONS', () => {
    const strays = Object.keys(BASE_PERMISSIONS).filter(p => p.startsWith('admin.'));
    expect(strays,
      'declare this permission in its feature\'s src/features/<key>/manifest.js, not in src/auth/permissions.js',
    ).toEqual([]);
  });

  it('leaves no admin.* gated endpoint in BASE_GATED_ENDPOINTS', () => {
    const strays = Object.keys(BASE_GATED_ENDPOINTS).filter(p => p.startsWith('admin.'));
    expect(strays, 'declare it in src/features/<key>/manifest.js, not in src/auth/permissionManifest.js').toEqual([]);
  });

  it('leaves no /api/admin route gated on an admin.* permission in the base route table', () => {
    // The exceptions are the two routers that serve no single sub-tab:
    // admin/dashboard.js (open to every role) and admin/settings.js, whose
    // toggle route the Experimental feature declares.
    const strays = Object.entries(BASE_ROUTE_PERMISSIONS)
      .filter(([route, perms]) => / \/admin\//.test(route) && Array.isArray(perms) && perms.some(p => p.startsWith('admin.')))
      .map(([route]) => route);
    expect(strays, 'move this line into the owning feature\'s manifest').toEqual([]);
  });

  it('merges the base sets and the features without either side losing an entry', () => {
    const merged = (base, feature) => Object.keys(base).length + feature;
    expect(Object.keys(PERMISSIONS)).toHaveLength(
      merged(BASE_PERMISSIONS, FEATURE_MANIFESTS.flatMap(ownedPermissions).length));
    expect(Object.keys(GATED_ENDPOINTS)).toHaveLength(
      merged(BASE_GATED_ENDPOINTS, FEATURE_MANIFESTS.flatMap(m => Object.keys(m.gatedEndpoints || {})).length));
    expect(Object.keys(ROUTE_PERMISSIONS)).toHaveLength(
      merged(BASE_ROUTE_PERMISSIONS, FEATURE_MANIFESTS.flatMap(m => Object.keys(m.routePermissions || {})).length));
    expect(TABLE_CLASSIFICATION).toHaveLength(
      BASE_TABLE_CLASSIFICATION.length + FEATURE_MANIFESTS.flatMap(m => m.tables || []).length);
  });

  it('keeps the audit log registered end to end, with nothing left behind (AC 1)', () => {
    expect(PERMISSIONS['admin.audit-log']).toEqual({
      label: 'Audit log',
      group: 'Admin',
      description: expect.stringContaining('See what people did in Identity Atlas'),
    });
    expect(BASE_PERMISSIONS['admin.audit-log']).toBeUndefined();
    expect(GATED_ENDPOINTS['admin.audit-log'].path).toBe('/api/admin/audit-log');
    expect(ROUTE_PERMISSIONS['PUT /admin/audit-log/settings']).toEqual(['admin.audit-log']);
    expect(BASE_ROUTE_PERMISSIONS['GET /admin/audit-log']).toBeUndefined();
    expect(TABLE_CLASSIFICATION.find(t => t.table === 'AuditLog').label).toBe('audit');
    expect(BASE_TABLE_CLASSIFICATION.find(t => t.table === 'AuditLog')).toBeUndefined();
    expect(existsSync(join(FEATURES_DIR, 'audit-log', 'router.js'))).toBe(true);
    expect(uiHalves.find(h => h.key === 'audit-log').requires).toEqual(['admin.audit-log']);
  });
});
