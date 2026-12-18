// Unit tests for local/no-raw-palette (#1895) — the ESLint half of the
// raw-palette gate. Uses ESLint's Linter API so they run under vitest without
// the RuleTester test-framework coupling, the same way
// src/__tests__/design-system-eslint-rules.test.js does.
//
// The last block is the cross-language parity guard (P5): the ratchet
// re-implements these matchers in Python because it is a pinned Python gate and
// cannot import JS. tools/palette/matcher-cases.json is the shared fixture both
// sides run, so a matcher that drifts fails here *and* in
// tools/palette/test_ratchet.py, naming that file.

import { describe, it, expect } from 'vitest';
import { Linter } from 'eslint';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import noRawPalette, {
  baseUtility,
  findArbitraryValues,
  findRawPaletteClasses,
  findViolations,
  PALETTE_HUES,
  PALETTE_SHADES,
} from './no-raw-palette.js';

const linter = new Linter();
const lint = (code) => linter.verify(code, {
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
  plugins: { local: { rules: { 'no-raw-palette': noRawPalette } } },
  rules: { 'local/no-raw-palette': 'error' },
});

const FIXTURE = path.resolve(fileURLToPath(import.meta.url), '../../../../tools/palette/matcher-cases.json');

describe('no-raw-palette — the rule', () => {
  it('flags a raw palette class in a className, a constant and a template part', () => {
    expect(lint('const b = <button className="bg-blue-600">Go</button>;')).toHaveLength(1);
    expect(lint("const CARD = 'rounded border border-gray-200';")).toHaveLength(1);
    expect(lint('const t = `${BASE} dark:bg-gray-800`;')).toHaveLength(1);
  });

  it('names the class and points at the tokens', () => {
    const [msg] = lint('const b = <div className="bg-blue-600" />;');
    expect(msg.message).toContain('"bg-blue-600"');
    expect(msg.message).toContain('bg-primary');
    expect(msg.ruleId).toBe('local/no-raw-palette');
    // "naming file and line" — the line is what ESLint reports it on.
    expect(msg.line).toBe(1);
  });

  it('reports the line the class is actually on', () => {
    const [msg] = lint('const a = 1;\nconst b = 2;\nconst CLS = "text-gray-500";\n');
    expect(msg.line).toBe(3);
  });

  it('flags an arbitrary colour, font size or spacing value', () => {
    expect(lint('const b = <span className="text-[11px]" />;')).toHaveLength(1);
    expect(lint("const S = 'p-[3px]';")).toHaveLength(1);
    expect(lint("const C = 'bg-[#333]';")).toHaveLength(1);
    const [msg] = lint('const b = <span className="text-[11px]" />;');
    expect(msg.message).toContain('text-2xs');
  });

  it('leaves token classes, named scale steps and layout brackets alone', () => {
    expect(lint("const C = 'bg-surface border-border text-text-muted hover:bg-primary-hover';")).toHaveLength(0);
    expect(lint("const T = 'text-2xs font-semibold rounded-lg';")).toHaveLength(0);
    expect(lint("const L = 'grid-cols-[auto_1fr] w-[320px] max-h-[40vh] z-[60]';")).toHaveLength(0);
  });

  it('reports every offending class in one string, not just the first', () => {
    expect(lint("const C = 'bg-gray-800 text-gray-100 text-[11px]';")).toHaveLength(3);
  });

  it('ignores palette names that are not class tokens', () => {
    expect(lint("const doc = 'the blue 600 button';")).toHaveLength(0);
    expect(lint("const css = 'background-color: #fff';")).toHaveLength(0);
  });

  it('is silent on a file with no strings at all', () => {
    expect(lint('export const sum = (a, b) => a + b;\n')).toHaveLength(0);
  });
});

describe('no-raw-palette — the matchers', () => {
  it('strips variants, the important marker and a negative sign down to the utility', () => {
    expect(baseUtility('dark:hover:bg-blue-600')).toBe('bg-blue-600');
    expect(baseUtility('!bg-red-500')).toBe('bg-red-500');
    expect(baseUtility('-mt-[1px]')).toBe('mt-[1px]');
    expect(baseUtility('bg-blue-600')).toBe('bg-blue-600');
  });

  it('covers all 22 hues at every published tier', () => {
    expect(PALETTE_HUES).toHaveLength(22);
    for (const hue of PALETTE_HUES) {
      for (const shade of PALETTE_SHADES) {
        expect(findRawPaletteClasses(`bg-${hue}-${shade}`), `bg-${hue}-${shade}`).toHaveLength(1);
      }
    }
  });

  it('returns the classes as written, in order', () => {
    expect(findRawPaletteClasses('px-3 dark:text-gray-400 bg-surface bg-white'))
      .toEqual(['dark:text-gray-400', 'bg-white']);
    expect(findArbitraryValues('w-[320px] p-[3px] text-[11px]')).toEqual(['p-[3px]', 'text-[11px]']);
  });

  it('findViolations is the palette classes followed by the arbitrary values', () => {
    expect(findViolations('bg-gray-800 text-[11px]')).toEqual(['bg-gray-800', 'text-[11px]']);
    expect(findViolations('bg-surface')).toEqual([]);
  });
});

// ── Cross-language parity (P5) ───────────────────────────────────────────────
describe('the shared matcher fixture', () => {
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8'));

  it('has cases, so the parity assertions below cannot pass vacuously', () => {
    expect(Array.isArray(fixture.cases)).toBe(true);
    expect(fixture.cases.length).toBeGreaterThan(10);
    expect(fixture.cases.some(c => c.palette.length > 0)).toBe(true);
    expect(fixture.cases.some(c => c.arbitrary.length > 0)).toBe(true);
  });

  it.each(fixture.cases.map(c => [c.why, c]))('%s', (_why, testCase) => {
    expect(
      findRawPaletteClasses(testCase.input),
      `tools/palette/matcher-cases.json and the JS matcher disagree on the palette classes in "${testCase.input}"`,
    ).toEqual(testCase.palette);
    expect(
      findArbitraryValues(testCase.input),
      `tools/palette/matcher-cases.json and the JS matcher disagree on the arbitrary values in "${testCase.input}"`,
    ).toEqual(testCase.arbitrary);
  });
});
