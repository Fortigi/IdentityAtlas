import { describe, it, expect } from 'vitest';
import { declarations, ruleBody, themeCustomProperties } from './cssTokens.js';

const CSS = `
/* a comment with a { brace } and --viz-fake: #000; inside */
@import "tailwindcss";

:root {
  --ia-surface: #ffffff;
  --ia-primary: #2563eb;
  --ia-focus: var(--ia-primary);
  --ia-ring: var( --ia-focus );
  --viz-line: #3b82f6;  /* trailing comment */
  --viz-backdrop: radial-gradient(ellipse at 30% 20%, #fff 0%, #ecfccb 100%);
  color-scheme: light;
}

.dark {
  --ia-surface: #1f2937;
  --ia-primary: #60a5fa;
}

.dark .nested { --ia-surface: #000000; }
`;

describe('ruleBody', () => {
  it('returns the body of the first top-level rule for a selector', () => {
    expect(ruleBody(CSS, ':root')).toContain('--ia-primary: #2563eb;');
    expect(ruleBody(CSS, '.dark')).toContain('--ia-surface: #1f2937;');
    expect(ruleBody(CSS, '.dark')).not.toContain('#000000');
  });

  it('keeps a nested block inside the body instead of stopping at its brace', () => {
    const body = ruleBody('@theme {\n  @keyframes x { from { a: b; } }\n  --c: d;\n}\n', '@theme');
    expect(body).toContain('--c: d;');
    expect(body).toContain('@keyframes x');
  });

  it('matches the selector literally, not as a pattern', () => {
    expect(() => ruleBody(':root {}', '.root')).toThrow('index.css has no ".root" rule');
    expect(() => ruleBody('xdark { a: b; }', '.dark')).toThrow('no ".dark" rule');
  });

  it('names a rule that never closes', () => {
    expect(() => ruleBody(':root { --a: b;', ':root')).toThrow('":root" rule is never closed');
  });
});

describe('declarations', () => {
  it('reads every declaration in order, values trimmed and comments dropped', () => {
    const out = declarations(ruleBody(CSS, ':root'));
    expect(Object.keys(out)).toEqual([
      '--ia-surface', '--ia-primary', '--ia-focus', '--ia-ring', '--viz-line', '--viz-backdrop', 'color-scheme',
    ]);
    expect(out['--viz-line']).toBe('#3b82f6');
    expect(out['--viz-backdrop']).toBe('radial-gradient(ellipse at 30% 20%, #fff 0%, #ecfccb 100%)');
    expect(out['--ia-ring']).toBe('var( --ia-focus )');
  });

  it('ignores a declaration that only appears inside a comment', () => {
    expect(declarations('/* --gone: #000; */ --kept: #fff;')).toEqual({ '--kept': '#fff' });
  });
});

describe('themeCustomProperties', () => {
  const { light, dark } = themeCustomProperties(CSS);

  it('holds only custom properties', () => {
    expect(light).not.toHaveProperty('color-scheme');
    expect(Object.keys(light).every(name => name.startsWith('--'))).toBe(true);
  });

  it('follows var() chains to a literal, per theme', () => {
    expect(light['--ia-focus']).toBe('#2563eb');
    expect(light['--ia-ring']).toBe('#2563eb');
    // .dark re-points the root of the chain, so the derived tokens follow it.
    expect(dark['--ia-focus']).toBe('#60a5fa');
    expect(dark['--ia-ring']).toBe('#60a5fa');
  });

  it('gives dark the light value wherever .dark does not re-declare it', () => {
    expect(dark['--viz-line']).toBe('#3b82f6');
    expect(dark['--ia-surface']).toBe('#1f2937');
    expect(light['--ia-surface']).toBe('#ffffff');
    expect(Object.keys(dark)).toEqual(Object.keys(light));
  });

  it('leaves a value that only contains a var() among other text alone', () => {
    const { light: l } = themeCustomProperties(':root { --a: #111; --b: 0 0 0 2px var(--a); }\n.dark {}');
    expect(l['--b']).toBe('0 0 0 2px var(--a)');
  });

  it('refuses a reference loop instead of hanging', () => {
    expect(() => themeCustomProperties(':root { --a: var(--b); --b: var(--a); }\n.dark {}'))
      .toThrow('index.css: --a references itself through --a');
  });

  it('refuses a reference to an undeclared property instead of painting undefined', () => {
    expect(() => themeCustomProperties(':root { --a: var(--missing); }\n.dark {}'))
      .toThrow('index.css: --a references undeclared --missing');
  });
});
