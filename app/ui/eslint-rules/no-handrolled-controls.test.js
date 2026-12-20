// Unit tests for local/no-handrolled-controls (#2016) — the ESLint half of the
// hand-rolled-controls gate. Uses ESLint's Linter API so they run under vitest
// without the RuleTester test-framework coupling, the same way
// no-raw-palette.test.js does.
//
// Three blocks:
//   - the rule, over the shapes the acceptance criteria name;
//   - the message, which must point at helpers that really exist (D8′) — a
//     message naming an `inputClass()` nobody exports is worse than no rule;
//   - the cross-language parity guard: the ratchet re-implements these matchers
//     in Python because it is a pinned Python gate and cannot import JS.
//     tools/palette/control-cases.json is the shared fixture both sides run, so
//     a matcher that drifts fails here *and* in
//     tools/palette/test_controls_ratchet.py, naming that file.

import { describe, it, expect } from 'vitest';
import { Linter } from 'eslint';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import noHandrolledControls, {
  CONTROL_ELEMENTS,
  COLOUR_TOKENS,
  EXEMPT_INPUT_TYPES,
  FONT_SIZE_STEPS,
  controlRoute,
  skinClasses,
} from './no-handrolled-controls.js';
import { buttonClass, isButtonSize } from '../src/components/ui/buttonStyles.js';
import { inputClass, isInputSize } from '../src/components/ui/inputStyles.js';
import Checkbox from '../src/components/ui/Checkbox.jsx';
import Radio from '../src/components/ui/Radio.jsx';

const linter = new Linter();
const lint = (code) => linter.verify(code, {
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
  plugins: { local: { rules: { 'no-handrolled-controls': noHandrolledControls } } },
  rules: { 'local/no-handrolled-controls': 'error' },
});

const FIXTURE = path.resolve(fileURLToPath(import.meta.url), '../../../../tools/palette/control-cases.json');

// The message is machine-readable on purpose: it names the element and the
// classes that made it a skin, so the parity test below can compare the rule's
// own answer with the fixture instead of a second walk of the AST.
const REPORTED = /^Hand-rolled control: <([a-z]+)[^>]*> carries skin classes "([^"]*)"/;

/** What the rule reports for `code`, in the fixture's shape. */
const flagged = (code) => lint(code).map((message) => {
  const match = REPORTED.exec(message.message);
  expect(match, `the message must stay machine-readable: ${message.message}`).not.toBeNull();
  return { element: match[1], route: message.messageId, skin: match[2].split(' ') };
});

describe('no-handrolled-controls — the rule', () => {
  it('flags a button rebuilt from the tokens, naming <Button> and buttonClass()', () => {
    const [msg, ...rest] = lint('const b = <button className="bg-primary text-white px-3 py-1 rounded">Go</button>;');
    expect(rest).toEqual([]);
    expect(msg.ruleId).toBe('local/no-handrolled-controls');
    expect(msg.messageId).toBe('button');
    expect(msg.message).toContain('<Button>');
    expect(msg.message).toContain('buttonClass()');
    expect(msg.message).toContain('bg-primary text-white px-3 py-1 rounded');
    expect(msg.line).toBe(1);
  });

  it('reports the line the control is actually on', () => {
    const [msg] = lint('const a = 1;\nconst b = 2;\nexport const C = <button className="px-3" />;\n');
    expect(msg.line).toBe(3);
  });

  it('passes a native control whose class comes from the shared recipe', () => {
    expect(lint("const b = <button ref={r} aria-expanded={open} className={buttonClass('secondary', 'sm')}>Go</button>;"))
      .toHaveLength(0);
    expect(lint("const f = <input ref={r} className={inputClass('md', 'w-64')} />;")).toHaveLength(0);
  });

  it('leaves an unstyled or layout-only control alone', () => {
    expect(lint('const b = <button className="flex w-full items-center gap-2" onClick={pick}>Row</button>;'))
      .toHaveLength(0);
    expect(lint('const f = <input className="w-full" />;')).toHaveLength(0);
    expect(lint('const b = <button>Go</button>;')).toHaveLength(0);
    expect(lint('const b = <button className="">Go</button>;')).toHaveLength(0);
    expect(lint('const b = <button className={undefined}>Go</button>;')).toHaveLength(0);
  });

  it('flags a hand-skinned field, naming the field route', () => {
    const [msg] = lint('const f = <input className="w-full rounded border border-border px-2 py-1 text-xs" />;');
    expect(msg.messageId).toBe('field');
    expect(msg.message).toContain('inputClass()');
    expect(msg.message).toContain('<Field>');
  });

  it('flags a skinned checkbox and radio, naming <Checkbox> and <Radio>', () => {
    const [box] = lint('const c = <input type="checkbox" className="h-4 w-4 accent-primary" />;');
    expect(box.messageId).toBe('checkbox');
    expect(box.message).toContain('<Checkbox>');
    expect(box.message).toContain('<input type="checkbox">');

    const [radio] = lint('const r = <input type="radio" className="accent-primary" />;');
    expect(radio.messageId).toBe('radio');
    expect(radio.message).toContain('<Radio>');
  });

  it('leaves range, file and color inputs exempt in v1', () => {
    for (const type of EXEMPT_INPUT_TYPES) {
      expect(lint(`const i = <input type="${type}" className="accent-primary rounded p-2" />;`), type)
        .toHaveLength(0);
    }
  });

  it('never flags a component — only the native elements', () => {
    expect(lint('const b = <Button className="bg-primary px-3">Go</Button>;')).toHaveLength(0);
    expect(lint('const i = <MyInput className="rounded border px-2" />;')).toHaveLength(0);
  });

  it('reports every offending control in one file, not just the first', () => {
    expect(lint('const r = <div><button className="px-2">A</button><select className="p-1" /></div>;'))
      .toHaveLength(2);
  });

  it('is silent on a file with no JSX at all', () => {
    expect(lint('export const sum = (a, b) => a + b;\n')).toHaveLength(0);
  });
});

describe('no-handrolled-controls — the matchers', () => {
  it('derives the token vocabulary from index.css', () => {
    // Without this the token-paint matcher could silently match nothing.
    expect(COLOUR_TOKENS).toContain('primary');
    expect(COLOUR_TOKENS).toContain('text-muted');
    expect(COLOUR_TOKENS).toContain('border');
    expect(FONT_SIZE_STEPS).toContain('2xs');
    expect(FONT_SIZE_STEPS).toContain('sm');
  });

  it('counts a paint, a step, padding, a corner, a shadow, a weight and a width', () => {
    expect(skinClasses('bg-primary')).toEqual(['bg-primary']);
    expect(skinClasses('text-text-muted')).toEqual(['text-text-muted']);
    expect(skinClasses('text-2xs')).toEqual(['text-2xs']);
    expect(skinClasses('px-2 py-0.5 p-px')).toEqual(['px-2', 'py-0.5', 'p-px']);
    expect(skinClasses('rounded rounded-full')).toEqual(['rounded', 'rounded-full']);
    expect(skinClasses('shadow shadow-sm')).toEqual(['shadow', 'shadow-sm']);
    expect(skinClasses('font-medium font-mono')).toEqual(['font-medium', 'font-mono']);
    expect(skinClasses('border border-t-2 ring-2')).toEqual(['border', 'border-t-2', 'ring-2']);
  });

  it('counts a raw palette class and an arbitrary value through the shared matcher', () => {
    expect(skinClasses('bg-blue-600 text-[11px] p-[3px]'))
      .toEqual(['bg-blue-600', 'text-[11px]', 'p-[3px]']);
  });

  it('counts nothing for layout, so an unstyled control is never flagged', () => {
    expect(skinClasses('ml-2 mt-1 w-full h-8 flex items-center gap-2 text-left truncate outline-none'))
      .toEqual([]);
    expect(skinClasses('grid-cols-[auto_1fr] w-[320px] max-h-[40vh] z-[60]')).toEqual([]);
    expect(skinClasses('')).toEqual([]);
  });

  it('routes each element at the shared component that replaces it', () => {
    expect(controlRoute('button')).toBe('button');
    expect(controlRoute('select')).toBe('field');
    expect(controlRoute('textarea')).toBe('field');
    expect(controlRoute('input')).toBe('field');
    expect(controlRoute('input', 'search')).toBe('field');
    expect(controlRoute('input', 'checkbox')).toBe('checkbox');
    expect(controlRoute('input', 'radio')).toBe('radio');
    expect(controlRoute('input', 'range')).toBeNull();
    expect(controlRoute('div')).toBeNull();
    expect(CONTROL_ELEMENTS).toEqual(['button', 'input', 'select', 'textarea']);
  });
});

// ── The message points at real helpers (D8′) ─────────────────────────────────
describe('every route the message names is a real export', () => {
  const messages = noHandrolledControls.meta.messages;

  it('names <Button> / buttonClass() for a button, and both exist', () => {
    expect(messages.button).toContain('buttonClass()');
    expect(typeof buttonClass).toBe('function');
    expect(buttonClass('secondary', 'sm')).toContain('border-border');
    expect(isButtonSize('sm')).toBe(true);
  });

  it('names inputClass() for a field, and it exists', () => {
    expect(messages.field).toContain('inputClass()');
    expect(typeof inputClass).toBe('function');
    expect(inputClass('md')).toContain('border-border');
    expect(isInputSize('md')).toBe(true);
  });

  it('names <Checkbox> and <Radio>, and both are shared components', () => {
    expect(messages.checkbox).toContain('<Checkbox>');
    expect(messages.radio).toContain('<Radio>');
    expect(typeof Checkbox).toBe('function');
    expect(typeof Radio).toBe('function');
  });

  it('points every message at the style guide', () => {
    for (const [id, text] of Object.entries(messages)) {
      expect(text, id).toContain('docs/contributing/style-guide.md');
    }
  });
});

// ── Cross-language parity ────────────────────────────────────────────────────
describe('the shared control fixture', () => {
  const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8'));

  it('has cases, so the parity assertions below cannot pass vacuously', () => {
    expect(Array.isArray(fixture.cases)).toBe(true);
    expect(fixture.cases.length).toBeGreaterThan(10);
    expect(fixture.cases.some(c => c.flagged.length > 0)).toBe(true);
    expect(fixture.cases.some(c => c.flagged.length === 0)).toBe(true);
    expect(fixture.cases.flatMap(c => c.flagged).map(f => f.route).sort())
      .toEqual(expect.arrayContaining(['button', 'checkbox', 'field', 'radio']));
  });

  it.each(fixture.cases.map(c => [c.why, c]))('%s', (_why, testCase) => {
    expect(
      flagged(testCase.input),
      `tools/palette/control-cases.json and the ESLint rule disagree on "${testCase.input}"`,
    ).toEqual(testCase.flagged);
  });
});
