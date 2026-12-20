// Guard for the design-token proof's screen registry (#1906).
//
// The proof itself (`e2e/design-token-proof.spec.js`) shows that flipping a
// token in `index.css` reaches the D9 screens. What keeps it from expiring is
// this: the registry must classify EVERY static page route, so adding a screen
// to `src/pageRegistry.jsx` fails CI until someone either covers it in the
// proof or exempts it with a reason. A proof over a hand-kept screen list goes
// quietly stale the first time the app grows a page — which is exactly the
// "one-off manual check" the issue names as its disappointment.
//
// It is a Vitest unit test, not a Playwright one, for two reasons: Vitest can
// import the JSX registry where the Playwright runner cannot, and the unit
// suites run on every PR un-path-filtered, so the guard cannot be skipped by a
// change that touches no UI file.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PAGE_ROUTES } from '@ui/pageRegistry';
import { CRITERIA, DYNAMIC_KEYS, SCREENS, d9Screens, isExempt } from '../../e2e/tokenProof.screens.js';

/** Every key the registry must classify: the static routes plus D9's two dynamic screens. */
const expectedKeys = () => [...PAGE_ROUTES.keys(), ...DYNAMIC_KEYS].sort();

const CRITERION_KEYS = CRITERIA.map(c => c.key);

/** The D9 screens the requestor pinned, by registry key. */
const PINNED_D9 = ['dashboard', 'matrix', 'principals', 'user-detail', 'contexts', 'reports', 'crawlers'];

/**
 * What is wrong with one covered screen's entry for one criterion: [] when it
 * is a non-empty selector or an exemption with a reason.
 *
 * @param {string} key
 * @param {string} criterion
 * @param {unknown} measured
 * @returns {string[]}
 */
function criterionProblems(key, criterion, measured) {
  if (measured === undefined) return [`${key}.${criterion}: not classified`];
  if (isExempt(measured)) {
    return String(measured.exempt).trim() ? [] : [`${key}.${criterion}: exempt with no reason`];
  }
  return String(measured).trim() ? [] : [`${key}.${criterion}: empty selector`];
}

describe('the token-proof screen registry classifies every page', () => {
  it('reads a non-empty route table and registry', () => {
    // Without this, every set comparison below could pass on two empty sets.
    expect(PAGE_ROUTES.size).toBeGreaterThan(10);
    expect(Object.keys(SCREENS).length).toBe(PAGE_ROUTES.size + DYNAMIC_KEYS.length);
  });

  it('holds exactly the PAGE_ROUTES keys plus the dynamic D9 screens', () => {
    // Set equality in both directions: a page added to PAGE_ROUTES and not
    // classified here fails, and so does a registry key for a page that no
    // longer exists (which a reviewer would otherwise read as covered).
    expect(Object.keys(SCREENS).sort()).toEqual(expectedKeys());
  });

  it('names a missing page and a stale key, so the failure says what to do', () => {
    // The guard's own error paths, on fabricated input — the committed registry
    // is correct, so nothing here would otherwise exercise them.
    const keys = Object.keys(SCREENS);
    const missing = expectedKeys().filter(k => !keys.filter(x => x !== 'reports').includes(k));
    expect(missing).toEqual(['reports']);
    const stale = [...keys, 'brand-new-page'].filter(k => !expectedKeys().includes(k));
    expect(stale).toEqual(['brand-new-page']);
  });

  it('gives every screen either locators or a non-empty reason', () => {
    const unclassified = [];
    for (const [key, screen] of Object.entries(SCREENS)) {
      expect(screen.label, `${key} must say what a reader calls it`).toBeTruthy();
      expect(typeof screen.d9, `${key}.d9`).toBe('boolean');
      if (screen.d9) {
        // A covered screen classifies all four criteria, each as a selector or
        // as its own reason.
        unclassified.push(...CRITERION_KEYS.flatMap(c => criterionProblems(key, c, screen[c])));
        expect(screen.exempt, `${key} is in D9, so it is covered rather than exempt`).toBeUndefined();
      } else {
        if (!String(screen.exempt ?? '').trim()) unclassified.push(`${key}: exempt with no reason`);
        for (const criterion of CRITERION_KEYS) {
          expect(screen[criterion], `${key} is exempt, so it names no ${criterion} locator`).toBeUndefined();
        }
      }
    }
    expect(
      unclassified,
      'every screen must name an element to measure or say why it has none — '
      + 'see e2e/tokenProof.screens.js',
    ).toEqual([]);
  });

  it('names each way a covered screen can leave a criterion unclassified', () => {
    // The committed registry is complete, so these paths would otherwise go unexercised.
    expect(criterionProblems('x', 'primary', undefined)).toEqual(['x.primary: not classified']);
    expect(criterionProblems('x', 'primary', { exempt: '  ' })).toEqual(['x.primary: exempt with no reason']);
    expect(criterionProblems('x', 'primary', ' ')).toEqual(['x.primary: empty selector']);
    expect(criterionProblems('x', 'primary', { exempt: 'no button on this page' })).toEqual([]);
    expect(criterionProblems('x', 'primary', 'button.bg-primary')).toEqual([]);
  });

  it('covers exactly the pinned D9 set', () => {
    expect(d9Screens().map(([key]) => key).sort()).toEqual([...PINNED_D9].sort());
  });

  it('opens every covered screen by a hash or by clicking a row, never by a hard-coded id', () => {
    for (const [key, screen] of d9Screens()) {
      if (screen.openBy) {
        expect(screen.openBy, key).toBe('firstRow');
        expect(SCREENS[screen.from], `${key}.from must name a screen in this registry`).toBeDefined();
        expect(SCREENS[screen.from].hash, `${key}.from must itself be reachable by hash`).toBeTruthy();
      } else {
        expect(screen.hash, `${key} must name its hash route`).toBeTruthy();
        expect(PAGE_ROUTES.has(screen.hash) || DYNAMIC_KEYS.includes(screen.hash), `${key}.hash`).toBe(true);
      }
      // No demo-data id may appear in a locator or a route (D4).
      const text = JSON.stringify(screen);
      expect(text, `${key} must not hard-code a dataset id`).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
      expect(text, `${key} must not hard-code a demo id`).not.toMatch(/\b[ugri]-\d{4}\b/);
    }
  });

  it('keeps at least one screen covered per criterion, so no AC is exempt everywhere', () => {
    // An exemption is a legitimate answer per screen; "exempt on all of them"
    // would be a criterion that proves nothing, and that must be a decision in
    // review rather than something this registry can drift into.
    for (const { key, ac, label } of CRITERIA) {
      const covered = d9Screens().filter(([, s]) => !isExempt(s[key])).map(([k]) => k);
      expect(covered.length, `${ac} (${label}) is exempt on every D9 screen`).toBeGreaterThan(0);
    }
  });

  it('is a plain module, so the Playwright runner never collects it as a suite', () => {
    const file = path.resolve(fileURLToPath(import.meta.url), '../../..', 'e2e/tokenProof.screens.js');
    expect(file.endsWith('/e2e/tokenProof.screens.js')).toBe(true);
    const source = readFileSync(file, 'utf8');
    expect(source).not.toMatch(/@playwright\/test/);
  });
});
