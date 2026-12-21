// @ts-check
/**
 * The hand-rolled controls gate, proven against the deployed tree (#2016).
 *
 * A button, a field, a checkbox or a radio comes from the shared set in
 * `src/components/ui/` — `<Button>`, `<Checkbox>`, `<Radio>`, `<Select>` /
 * `<Field>` — or from its `buttonClass()` / `inputClass()` recipe. Two
 * mechanisms keep new code there, and this spec runs both the way CI runs them,
 * against the checkout the app was built from rather than a unit-test fixture:
 *
 *   - `local/no-handrolled-controls` (ESLint, app/ui only) for new and
 *     already-clean files, exempting the files the baseline grandfathers;
 *   - `tools/palette/controls_ratchet.py`, a shrink-only per-file baseline
 *     covering BOTH app/ui/src/** and tools/crawlers/** — the crawler wizards
 *     sit outside app/ui's ESLint base path, so the ratchet is their only
 *     enforcement.
 *
 * The rule and the ratchet are unit-tested in isolation. What only a run
 * against the real tree can show is that the committed baseline matches the
 * shipped sources (a baseline measured on someone's branch is worthless), that
 * the two mechanisms agree on real files, and that the published commands still
 * work. Each acceptance criterion from the issue is one test below. The command
 * helpers are shared with the raw-palette gate in ./ratchetGate.js.
 *
 * The last test is the one that needs the browser: `<Checkbox>` and `<Radio>`
 * are new and nothing renders them yet, so only the running app can show that
 * Tailwind really generated the `accent-primary` utility they are painted with
 * — a class it never generated would leave an unpainted control on screen and a
 * green mount test behind.
 */

import { test, expect } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  gateIn,
  lintAs,
  repoRoot,
  repoWithDebt,
  ruleIdsFor,
  run,
  tempBaseline,
  uiRoot,
} from './ratchetGate.js';
import { hexToRgb, htmlThemeClass, pinTheme, resolvedTokens } from './designTokens.js';

const BASELINE = join(repoRoot, '.ci', 'ui-controls-baseline.json');
const BASE = process.env.E2E_BASE_URL || 'http://localhost:3001';
const RULE = 'local/no-handrolled-controls';
const PROBE_FILE = join(uiRoot, 'src/components/ZzControlProbe.jsx');

const HANDROLLED = 'export const B = <button className="bg-primary text-on-accent px-3 py-1 rounded">Go</button>;\n';
const REWRITTEN = "import { buttonClass } from '@ui/components/ui/buttonStyles';\n"
  + "export const B = <button className={buttonClass('primary', 'md')}>Go</button>;\n";
const LAYOUT_ONLY = 'export const R = <button className="flex w-full items-center gap-2">Row</button>;\n';

// The gate itself, optionally against a doctored copy of the baseline.
const ratchet = (baseline) =>
  run('python3', ['tools/palette/controls_ratchet.py', ...(baseline ? ['--baseline', baseline] : [])]);

/** The committed ratchet (plus the palette one it imports) in a throwaway repo. */
const controlsIn = (repo, baseline) => gateIn(repo, 'controls_ratchet.py', baseline);
const repoWithControls = (files) =>
  repoWithDebt(['ratchet.py', 'controls_ratchet.py', 'control-cases.json'], files);

const baselineFiles = () => JSON.parse(readFileSync(BASELINE, 'utf8')).files;

test.describe('The hand-rolled controls gate (#2016)', () => {
  test.setTimeout(180000);

  test('the committed baseline matches the deployed sources exactly', async () => {
    const { status, out } = ratchet();
    expect(out, 'the gate must report what it measured, not nothing').toMatch(/\[controls\]/);
    expect(out, out).toContain('Controls ratchet OK');
    expect(status, out).toBe(0);
    // The baseline RECORDS the existing controls rather than migrating them, so
    // it must be non-empty — an empty one would mean the scan found nothing.
    expect(Object.keys(baselineFiles()).length).toBeGreaterThan(10);
  });

  test('the scan covers the crawler wizards, which ESLint never reaches', async () => {
    const wizard = 'tools/crawlers/entra-id/ConfigWizard.jsx';
    expect(Object.keys(baselineFiles()).filter(p => p.startsWith('tools/crawlers/')).length)
      .toBeGreaterThan(0);
    // Asserted on the key list, not with toHaveProperty: a baseline key contains
    // dots (`ConfigWizard.jsx`), which toHaveProperty reads as a nested property
    // path, so it never matches the flat key the baseline actually holds.
    expect(Object.keys(baselineFiles())).toContain(wizard);

    // In the baseline is not the same as measured: one over its entry must be
    // reported as stale, which only a file the ratchet really opened can be.
    const recorded = baselineFiles()[wizard];
    const { status, out } = ratchet(
      tempBaseline({ files: { ...baselineFiles(), [wizard]: recorded + 1 } }));
    expect(status, out).toBe(1);
    expect(out).toContain(`${wizard}: ${recorded} hand-rolled control(s)`);
    expect(out).toContain('the baseline is stale');

    // The other half of the claim: app/ui's ESLint base path does not reach
    // here, so the ratchet is the wizards' only gate. ESLint resolves its config
    // from the linted file's own location, so there is no config — and no rule —
    // for a path under tools/crawlers/. The probe under app/ui is the positive
    // control, so a silently broken lint invocation can't make the negative pass.
    const lintWizard = run('npx',
      ['eslint', '--stdin', '--stdin-filename', join(repoRoot, wizard), '--format', 'json'],
      { cwd: uiRoot, input: HANDROLLED });
    expect(lintWizard.out).not.toContain(RULE);
    expect(ruleIdsFor(HANDROLLED, PROBE_FILE)).toContain(RULE);
  });

  test('a hand-rolled button in a new file fails lint, pointing at <Button>', async () => {
    expect(Object.keys(baselineFiles())).not.toContain('app/ui/src/components/ZzControlProbe.jsx');
    const [message] = lintAs(HANDROLLED, PROBE_FILE).filter(m => m.ruleId === RULE);
    expect(message.message).toContain('<Button>');
    expect(message.message).toContain('buttonClass()');
    expect(message.message).toContain('bg-primary text-on-accent px-3 py-1 rounded');
    expect(message.line).toBe(1);
  });

  test('its buttonClass() rewrite passes — the sanctioned route, in the real config', async () => {
    expect(ruleIdsFor(REWRITTEN, PROBE_FILE)).not.toContain(RULE);
    expect(ruleIdsFor(LAYOUT_ONLY, PROBE_FILE), 'a layout-only control is no fork')
      .not.toContain(RULE);
    expect(ruleIdsFor('export const I = <input className="w-full" />;\n', PROBE_FILE))
      .not.toContain(RULE);
  });

  test('a skinned checkbox and radio are flagged at <Checkbox> / <Radio>, range is not', async () => {
    const [box] = lintAs('export const C = <input type="checkbox" className="h-4 w-4 accent-primary" />;\n', PROBE_FILE)
      .filter(m => m.ruleId === RULE);
    expect(box.message).toContain('<Checkbox>');
    const [radio] = lintAs('export const R = <input type="radio" className="accent-primary" />;\n', PROBE_FILE)
      .filter(m => m.ruleId === RULE);
    expect(radio.message).toContain('<Radio>');
    expect(ruleIdsFor('export const S = <input type="range" className="accent-primary" />;\n', PROBE_FILE))
      .not.toContain(RULE);
    expect(ruleIdsFor('export const B = <input type="checkbox" checked={on} onChange={set} />;\n', PROBE_FILE))
      .not.toContain(RULE);
  });

  test.describe('the shared set and the shared inputs are off — they ARE the recipe', () => {
    for (const file of [
      'src/components/ui/ZzProbeButton.jsx',
      'src/components/ui/Checkbox.jsx',
      'src/components/inputs/Select.jsx',
      'src/components/inputs/Combobox.jsx',
    ]) {
      test(file, async () => {
        expect(ruleIdsFor(HANDROLLED, join(uiRoot, file))).not.toContain(RULE);
      });
    }
  });

  test('a baselined file is exempt from the rule — one list, derived', async () => {
    // The derivation the issue pins: the ratchet owns every file in the
    // baseline, so the rule is off for it and on for everything else.
    const [debt] = Object.keys(baselineFiles()).filter(p => p.startsWith('app/ui/src/'));
    expect(ruleIdsFor(HANDROLLED, join(repoRoot, debt)), debt).not.toContain(RULE);
    expect(ruleIdsFor(HANDROLLED, join(uiRoot, 'src/components/ZzBrandNew.jsx'))).toContain(RULE);
  });

  test('a file that gains a control fails the ratchet, naming the file', async () => {
    const file = 'app/ui/src/components/Gained.jsx';
    const repo = repoWithControls({ [file]: HANDROLLED });
    const { status, out } = controlsIn(repo, tempBaseline({ files: {} }));
    expect(status, out).toBe(1);
    expect(out).toContain(file);
    expect(out).toContain('is not in the baseline');
    expect(out).toContain('<button> bg-primary');
    expect(out).toMatch(/::error file=/);

    // One over its entry is the "grew past" message; at its measured count it
    // passes — the arithmetic, not just the text.
    const grew = controlsIn(repo, tempBaseline({ files: { [file]: 0 } }));
    expect(grew.status, grew.out).toBe(1);
    expect(grew.out).toContain('grew past its baseline (0)');
    const held = controlsIn(repo, tempBaseline({ files: { [file]: 1 } }));
    expect(held.status, held.out).toBe(0);
    expect(held.out).toContain('Controls ratchet OK');
  });

  test('a cleanup that does not lower its entry fails as stale, with the fix', async () => {
    const file = 'app/ui/src/components/Gained.jsx';
    const repo = repoWithControls({ [file]: REWRITTEN });
    const { status, out } = controlsIn(repo, tempBaseline({ files: { [file]: 1 } }));
    expect(status, out).toBe(1);
    expect(out).toContain('the baseline is stale');
    expect(out).toContain('controls_ratchet.py --update');
  });

  test('a crawler wizard that gains one is counted too', async () => {
    const file = 'tools/crawlers/demo/ConfigWizard.jsx';
    const { status, out } = controlsIn(repoWithControls({ [file]: HANDROLLED }),
      tempBaseline({ files: {} }));
    expect(status, out).toBe(1);
    expect(out).toContain(file);
  });

  test('the new baseline is registered with the loosening check (#2017)', async () => {
    const { status, out } = run('python3', ['-c',
      'import importlib.util;'
      + 's=importlib.util.spec_from_file_location("lo","tools/baselines/loosening.py");'
      + 'm=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
      + 'print(m.unclassified(), m.BASELINES[".ci/ui-controls-baseline.json"])']);
    expect(status, out).toBe(0);
    expect(out).toContain("('controls baseline', 'ceiling')");
    expect(out, 'every .ci baseline must be classified').toContain('[]');
  });

  test('the shared Checkbox skin really compiles in the running app', async ({ page }) => {
    // Nothing renders <Checkbox> yet (#2016 migrates no call site), so this is
    // the only thing that can show Tailwind generated `accent-primary` — the one
    // class the rule's checkbox route points people at.
    await pinTheme(page, 'light');
    await page.goto(`${BASE}/#dashboard`);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('html')).toHaveClass(htmlThemeClass('light'));

    const painted = await page.evaluate(() => {
      const probe = document.createElement('input');
      probe.type = 'checkbox';
      probe.className = 'h-4 w-4 shrink-0 accent-primary disabled:opacity-50';
      document.body.appendChild(probe);
      const style = getComputedStyle(probe);
      const value = { accent: style.accentColor, width: style.width, height: style.height };
      probe.remove();
      return value;
    });

    expect(painted.accent, 'accent-primary must resolve to the primary token')
      .toBe(hexToRgb(resolvedTokens('light').primary));
    expect(painted.width).toBe('16px');
    expect(painted.height).toBe('16px');
  });
});
