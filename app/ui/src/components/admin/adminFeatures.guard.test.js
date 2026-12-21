// Guard: the Admin sub-tab list is COLLECTED from the per-feature UI halves and
// from nowhere else.
//
// Before #2023 a tab was registered in two central lists (adminTabs.js for the
// key/label/permission, AdminPage.jsx for the component and its props), and the
// same tab key was written in both. The halves under ./features/ are now the one
// declaration; this file fails when one is malformed, when the visual order
// changes by accident, and when a tab literal creeps back into adminTabs.js or
// AdminPage.jsx.
//
// The API half of each feature (its permission, routes, router and tables) is
// checked — and matched against these halves — by
// app/api/src/features/features.guard.test.js.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import { ADMIN_FEATURES, ADMIN_TABS, adminTabPage } from './adminTabs.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');

// The visual order of the Admin sub-tab bar, pinned. `order` on each half is
// what produces it; a new feature picks a number, it does not reshuffle these.
const TAB_ORDER = [
  'crawlers', 'plugins', 'account-linking', 'risk-scoring', 'llm', 'performance',
  'auth', 'roles', 'data', 'shares', 'audit-log', 'experimental', 'updates', 'about',
];

const halfFiles = readdirSync(join(here, 'features')).sort();

describe('admin feature UI halves', () => {
  it('finds the halves at all', () => {
    // A glob that resolved to nothing would make every assertion below vacuous
    // and silently empty the Admin page.
    expect(halfFiles.length).toBeGreaterThan(10);
    expect(ADMIN_FEATURES).toHaveLength(halfFiles.length);
  });

  it('collects one half per file, keyed by its file name', () => {
    expect(ADMIN_FEATURES.map(f => `${f.key}.js`).sort()).toEqual(halfFiles);
  });

  it('gives every half a unique order and a renderable page', () => {
    const orders = ADMIN_FEATURES.map(f => f.order);
    expect(orders.filter(o => !Number.isInteger(o))).toEqual([]);
    expect(new Set(orders).size).toBe(orders.length);
    // A page is a function component or a lazy() wrapper (an object exotic
    // component) — both render through the one createElement in AdminPage.
    const unrenderable = ADMIN_FEATURES.filter(f => !['function', 'object'].includes(typeof f.page) || !f.page);
    expect(unrenderable.map(f => f.key)).toEqual([]);
  });

  it('gives every tab a label and a description, and no key of its own', () => {
    // The key comes from the half, once: a `key` inside `tab` would be a second
    // copy of it, which is what this whole change removes.
    const bad = ADMIN_FEATURES.filter(f => f.tab
      && (!f.tab.label?.trim() || !f.tab.description?.trim() || 'key' in f.tab));
    expect(bad.map(f => f.key)).toEqual([]);
  });

  it('declares requires as a non-empty list of permission strings, where present', () => {
    const bad = ADMIN_TABS.filter(t => 'requires' in t
      && !(Array.isArray(t.requires) && t.requires.length > 0 && t.requires.every(p => /^[a-z]+(\.[a-z0-9-]+)+$/.test(p))));
    expect(bad.map(t => t.key)).toEqual([]);
  });

  it('keeps the Admin sub-tab bar in its established order', () => {
    expect(ADMIN_TABS.map(t => t.key)).toEqual(TAB_ORDER);
  });

  it('resolves a page for every tab, and nothing for an unknown key', () => {
    for (const tab of ADMIN_TABS) expect(adminTabPage(tab.key), tab.key).toBeTruthy();
    expect(adminTabPage('not-a-tab')).toBeNull();
  });

  it('mounts the three eager pages synchronously, and code-splits the rest', () => {
    // D3: Data / Risk Scoring / Risk Scoring LLM render their sections without a
    // loading line. A lazy() wrapper is an object with a $$typeof; a static
    // import is a plain function.
    const eager = ADMIN_FEATURES.filter(f => typeof f.page === 'function').map(f => f.key).sort();
    expect(eager).toEqual(['data', 'llm', 'risk-scoring']);
  });
});

describe('no tab is registered outside features/', () => {
  it('leaves adminTabs.js with no tab literal of its own', () => {
    const src = read('adminTabs.js');
    expect(src).toContain("import.meta.glob('./features/*.js'");
    // A hand-added entry would need one of these next to a key.
    expect(src).not.toMatch(/requires:\s*\[/);
    expect(src).not.toMatch(/label:\s*'/);
  });

  it('leaves AdminPage.jsx with no per-tab component or prop map', () => {
    const src = read('../AdminPage.jsx');
    expect(src).toContain('adminTabPage(shown)');
    expect(src).not.toMatch(/lazyTabComponent|lazyTabProps/);
    // One lazy() per tab used to live here; the halves own that now.
    expect(src).not.toMatch(/lazy\(\(\) => import\(/);
    // The sub-tab strip keeps scrolling sideways rather than wrapping (#1988).
    expect(src).toContain('overflow-x-auto');
    expect(src).toContain('shrink-0 whitespace-nowrap');
  });
});
