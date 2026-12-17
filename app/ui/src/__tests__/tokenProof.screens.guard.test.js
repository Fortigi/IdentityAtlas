// Guard for the design-token proof's screen registry (#1906, AC6).
//
// The Playwright proof (e2e/design-token-proof.spec.js) only asserts on the
// screens the registry names. Without this guard, adding a page to the app would
// silently leave it unproven — the proof would still be green while covering less
// and less, which is exactly how a "standing" check decays into a one-off.
//
// So: the registry must classify EXACTLY the pages the app can route to. A new
// PAGE_ROUTES key fails this test until someone gives it locators or an exempt
// reason; a removed page fails until its stale entry goes.
//
// It also reconciles the token names: the proof flips the source custom
// properties src/index.css declares, and CSS cannot be imported into JS, so the
// two copies of those names are kept honest here rather than by hand.
//
// Lives under src/__tests__ (not e2e/) deliberately: Vitest can import the JSX
// page registry where the Playwright runner can't, and the unit suite runs on
// every PR without a path filter, so the guard can't be skipped.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PAGE_ROUTES } from '@ui/pageRegistry';
import {
  TOKEN_PROOF_SCREENS,
  TOKEN_SOURCE_VARS,
  DYNAMIC_SCREEN_KEYS,
  D9_SCREEN_KEYS,
  expectedScreenKeys,
  validateScreenRegistry,
} from '../../e2e/tokenProof.screens.js';

const uiRoot = path.resolve(fileURLToPath(import.meta.url), '../../..'); // app/ui/
const routeKeys = [...PAGE_ROUTES.keys()];

/**
 * A registry that passes, as the starting point for the error-path cases. The
 * dynamic surfaces are always expected, so a fixture has to classify them too.
 */
function validRegistry() {
  return {
    one: {
      label: 'One', hash: 'one', bodyText: 'p',
      primaryButton: { name: 'Go' }, table: { selector: 'table' },
    },
    two: { exempt: 'outside the pinned D9 set' },
    'matrix': { exempt: 'fixture' },
    'user-detail': { exempt: 'fixture' },
  };
}

describe('tokenProof screen registry', () => {
  it('classifies exactly the pages the app can route to', () => {
    expect(validateScreenRegistry(TOKEN_PROOF_SCREENS, routeKeys)).toEqual([]);
  });

  it('covers the pinned D9 screens and nothing it cannot open', () => {
    // Dashboard · Matrix · Users list · one entity detail page · Contexts ·
    // Reports · Admin → Crawlers (issue #1906).
    expect(D9_SCREEN_KEYS.sort()).toEqual(
      ['contexts', 'crawlers', 'dashboard', 'matrix', 'principals', 'reports', 'user-detail'],
    );
    for (const key of D9_SCREEN_KEYS) {
      const entry = TOKEN_PROOF_SCREENS[key];
      expect(Boolean(entry.hash || entry.open), `${key} must say how to open it`).toBe(true);
    }
  });

  it('expects the routable pages plus the dynamic D9 surfaces', () => {
    const expected = expectedScreenKeys(routeKeys);
    for (const key of [...routeKeys, ...DYNAMIC_SCREEN_KEYS]) expect(expected).toContain(key);
    // matrix and the user detail page live in App.jsx, not in pageRegistry.
    expect(routeKeys).not.toContain('matrix');
    expect(routeKeys).not.toContain('user-detail');
  });

  it('fails when a routable page is missing from the registry', () => {
    const problems = validateScreenRegistry(validRegistry(), ['one', 'two', 'three']);
    expect(problems).toEqual(['three: routable but missing from the registry — add locators or an exempt reason']);
  });

  it('fails when the registry names a page that no longer exists', () => {
    const problems = validateScreenRegistry(validRegistry(), ['one']);
    expect(problems).toEqual(['two: in the registry but not a routable page — remove it']);
  });

  it('fails an exemption with no reason', () => {
    for (const exempt of ['', '   ', true]) {
      const registry = { ...validRegistry(), two: { exempt } };
      expect(validateScreenRegistry(registry, ['one', 'two'])).toEqual(['two: exempt without a reason']);
    }
  });

  it('fails a covered screen with no way to open it and no body text', () => {
    const registry = validRegistry();
    delete registry.one.hash;
    delete registry.one.bodyText;
    expect(validateScreenRegistry(registry, ['one', 'two'])).toEqual([
      'one: needs a bodyText locator for the base-font-size check',
      'one: needs a hash route or a named open step',
    ]);
  });

  it('accepts a named open step instead of a hash route', () => {
    const registry = validRegistry();
    delete registry.one.hash;
    registry.one.open = 'first-user-from-principals';
    expect(validateScreenRegistry(registry, ['one', 'two'])).toEqual([]);
  });

  it('fails a criterion that names neither a locator nor a reason', () => {
    const missing = validRegistry();
    delete missing.one.primaryButton;
    expect(validateScreenRegistry(missing, ['one', 'two']))
      .toEqual(['one.primaryButton: missing — give it a name or an exempt reason']);

    const blank = validRegistry();
    blank.one.table = { exempt: '' };
    expect(validateScreenRegistry(blank, ['one', 'two']))
      .toEqual(['one.table: neither a selector nor a non-empty exempt reason']);
  });

  it('accepts a criterion exempted with a reason', () => {
    const registry = validRegistry();
    registry.one.table = { exempt: 'this screen has no table' };
    expect(validateScreenRegistry(registry, ['one', 'two'])).toEqual([]);
  });
});

describe('design token source variables', () => {
  const css = readFileSync(path.join(uiRoot, 'src/index.css'), 'utf8');
  /** Custom properties index.css declares per theme (`:root` / `.dark` blocks). */
  const declared = [...css.matchAll(/^\s*(--[\w-]+)\s*:/gm)].map(m => m[1]);

  it('names a distinct source variable per token', () => {
    const names = Object.values(TOKEN_SOURCE_VARS);
    expect(names).toHaveLength(new Set(names).size);
    for (const name of names) expect(name).toMatch(/^--[\w-]+$/);
  });

  it('matches the token names src/index.css declares', () => {
    // Vacuously true until the token layer lands (design-tokens slice 1):
    // index.css declares no custom properties yet. The moment it declares any,
    // the proof's three source variables must be among them — otherwise the
    // Playwright proof would quietly report "token not declared" and assert
    // nothing, forever.
    if (declared.length === 0) {
      expect(declared).toEqual([]);
      return;
    }
    for (const [token, name] of Object.entries(TOKEN_SOURCE_VARS)) {
      expect(declared, `src/index.css declares no ${name} for the ${token} token — reconcile it with e2e/tokenProof.screens.js`)
        .toContain(name);
    }
  });
});
