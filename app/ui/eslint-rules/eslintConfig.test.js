// The UI's ESLint config switches on @eslint/js recommended (review item A3): the
// package was a dependency all along, but no config used it, so a typo'd variable
// or a duplicated object key reached review. Checked against the config ESLint
// actually resolves for a source file, so a later edit that drops or overrides
// the set fails here rather than silently.
import { describe, it, expect, beforeAll } from 'vitest';
import { ESLint } from 'eslint';
import js from '@eslint/js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const uiRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(uiRoot, '..', '..');
let linter;
let resolved;

beforeAll(async () => {
  linter = new ESLint({ cwd: uiRoot });
  resolved = (await linter.calculateConfigForFile(join(uiRoot, 'src', 'main.jsx'))).rules;
});

const isError = (setting) => [2, 'error'].includes(Array.isArray(setting) ? setting[0] : setting);
const ruleIdsFor = async (code, file) =>
  (await linter.lintText(code, { filePath: join(uiRoot, file) }))[0].messages.map((m) => m.ruleId);

describe('UI ESLint config', () => {
  it('has every recommended rule at error severity for src/', () => {
    const notErrors = Object.keys(js.configs.recommended.rules).filter((rule) => !isError(resolved[rule]));
    expect(notErrors).toEqual([]);
  });

  it('lets an underscore or a rest sibling mark an unused value, nothing else', () => {
    const [, options] = resolved['no-unused-vars'];
    expect(options.argsIgnorePattern).toBe('^_');
    expect(options.varsIgnorePattern).toBe('^_');
    expect(options.ignoreRestSiblings).toBe(true);
    expect(options.caughtErrors).toBe('all');
  });

  it.each([
    ['a browser global in src/', 'export const href = window.location.href;\n', 'src/probe.js', false],
    ['a Node global in a unit test', 'export const b = Buffer.from("x");\n', 'src/probe.test.js', false],
    ['a Node global in src/', 'export const b = Buffer.from("x");\n', 'src/probe.js', true],
    ['a name defined nowhere', 'export const v = notDefinedAnywhere;\n', 'src/probe.js', true],
  ])('no-undef on %s: flagged = %s', async (_label, code, file, flagged) => {
    expect((await ruleIdsFor(code, file)).includes('no-undef')).toBe(flagged);
  });
});

// ── local/no-raw-palette: who it applies to (#1895) ──────────────────────────
// The rule itself is unit-tested in no-raw-palette.test.js. What matters here is
// the wiring: which files it is live on, which are allowlisted, and that the
// existing-debt exemption really is DERIVED from the ratchet baseline instead of
// a second hand-kept list.
describe('local/no-raw-palette wiring', () => {
  const RAW = 'export const CLS = "bg-blue-600";\n';
  const severityFor = async (file) =>
    (await linter.calculateConfigForFile(join(uiRoot, file))).rules['local/no-raw-palette']?.[0];

  const baselineFiles = () => JSON.parse(
    readFileSync(join(repoRoot, '.ci', 'ui-palette-baseline.json'), 'utf8'),
  ).files;

  it('is an error for an ordinary src/ file, naming the class and the line', async () => {
    expect(await severityFor('src/components/Spinner.jsx')).toBe(2);
    const [msg] = (await linter.lintText(RAW, { filePath: join(uiRoot, 'src/components/Probe.jsx') }))[0].messages;
    expect(msg.ruleId).toBe('local/no-raw-palette');
    expect(msg.message).toContain('"bg-blue-600"');
    expect(msg.line).toBe(1);
  });

  it.each([
    ['the shared component set', 'src/components/ui/Button.jsx'],
    ['the tag/AP colour source', 'src/utils/colors.js'],
    ['the risk-tier style map', 'src/utils/tierStyles.js'],
    ['the context style map', 'src/utils/contextStyles.js'],
    ['the access-package style map', 'src/utils/accessPackageStyles.js'],
    ['the pill style map', 'src/utils/pillStyles.js'],
    ['the claim-kind style map', 'src/utils/claimKindStyles.js'],
    ['a *.styles.js module', 'src/components/reports/ask/SomeNew.styles.js'],
    ['a *Styles.js module', 'src/utils/someNewStyles.js'],
  ])('is off for %s', async (_label, file) => {
    expect(await severityFor(file)).toBeUndefined();
    expect((await ruleIdsFor(RAW, file))).not.toContain('local/no-raw-palette');
  });

  it('grandfathers nothing any more — the baseline is empty', async () => {
    // #1906 migrated the last 316 raw palette classes onto the design tokens,
    // so the derivation that used to exempt grandfathered files now exempts
    // none: every src/ file outside the hand-written allowlist is linted. The
    // assertion is the empty-set claim AND, per file, that the rule really is on.
    expect(
      Object.keys(baselineFiles()),
      'a baseline entry silently switches local/no-raw-palette off for that file — '
      + 'fix the file instead of grandfathering it',
    ).toEqual([]);
    for (const file of [
      'src/App.helpers.js',
      'src/components/SyncLogPage.jsx',
      'src/components/RollupMatrixView.jsx',
      'src/components/RotatedMatrixView.jsx',
      'src/components/SnapshotDiffView.jsx',
      'src/components/EntityTimeline.jsx',
      'src/components/RecentChangesSection.helpers.jsx',
      'src/components/ResourceDetailPage.constants.js',
      'src/components/accessGraph/accessGraphPresentation.js',
      'src/components/accessGraph/HoldingsList.jsx',
    ]) {
      expect(await severityFor(file), `${file} must be linted now that it left the baseline`).toBe(2);
      expect(await ruleIdsFor(RAW, file)).toContain('local/no-raw-palette');
    }
  });

  it('still derives its exemptions from the baseline, so an entry would switch it off', async () => {
    // The derivation is the point, not the current emptiness: a future entry
    // must exempt its file without a second hand-kept list here. Proven against
    // a doctored baseline rather than by committing debt back.
    const config = readFileSync(join(uiRoot, 'eslint.config.js'), 'utf8');
    expect(config).toContain('ui-palette-baseline.json');
    expect(config).toMatch(/\.filter\(p => p\.startsWith\(UI_PREFIX\)\)/);
    // A file that is neither allowlisted nor baselined is enforced.
    expect(Object.keys(baselineFiles())).not.toContain('app/ui/src/components/BrandNew.jsx');
    expect(await severityFor('src/components/BrandNew.jsx')).toBe(2);
  });

  it('no longer registers the retired no-off-palette-action rule', () => {
    expect(resolved['local/no-off-palette-action']).toBeUndefined();
  });
});

// ── local/no-handrolled-controls: who it applies to (#2016) ──────────────────
// The rule itself is unit-tested in no-handrolled-controls.test.js. What matters
// here is the wiring: which files it is live on, which are allowlisted because
// they ARE the shared recipe, and that the existing-debt exemption is DERIVED
// from the controls ratchet's baseline rather than hand-kept beside it.
describe('local/no-handrolled-controls wiring', () => {
  const HANDROLLED = 'export const B = <button className="bg-primary px-3 py-1 rounded">Go</button>;\n';
  const RULE = 'local/no-handrolled-controls';
  const severityFor = async (file) =>
    (await linter.calculateConfigForFile(join(uiRoot, file))).rules[RULE]?.[0];

  const baselineFiles = () => JSON.parse(
    readFileSync(join(repoRoot, '.ci', 'ui-controls-baseline.json'), 'utf8'),
  ).files;

  it('is an error for an ordinary src/ file, naming the shared route and the line', async () => {
    expect(await severityFor('src/components/Spinner.jsx')).toBe(2);
    const messages = (await linter.lintText(HANDROLLED, {
      filePath: join(uiRoot, 'src/components/ZzControlProbe.jsx'),
    }))[0].messages;
    const [msg] = messages.filter(m => m.ruleId === RULE);
    expect(msg.message).toContain('<Button>');
    expect(msg.message).toContain('buttonClass()');
    expect(msg.message).toContain('bg-primary px-3 py-1 rounded');
    expect(msg.line).toBe(1);
  });

  it.each([
    ['the shared component set, which renders the native elements itself', 'src/components/ui/Button.jsx'],
    ['a new shared component', 'src/components/ui/Checkbox.jsx'],
    ['the shared native select', 'src/components/inputs/Select.jsx'],
    ['the shared combobox', 'src/components/inputs/Combobox.jsx'],
  ])('is off for %s', async (_label, file) => {
    expect(await severityFor(file)).toBeUndefined();
    expect(await ruleIdsFor(HANDROLLED, file)).not.toContain(RULE);
  });

  it('is off for every file the controls baseline grandfathers, and on for the rest', async () => {
    const baselined = Object.keys(baselineFiles()).filter(p => p.startsWith('app/ui/src/'));
    expect(baselined.length, 'the baseline records the existing controls — it is not empty')
      .toBeGreaterThan(10);
    for (const file of baselined.slice(0, 5).map(p => p.replace('app/ui/', ''))) {
      expect(await severityFor(file), `${file} is baselined, so the ratchet owns it`).toBeUndefined();
    }
    expect(Object.keys(baselineFiles())).not.toContain('app/ui/src/components/BrandNew.jsx');
    expect(await severityFor('src/components/BrandNew.jsx')).toBe(2);
  });

  it('derives that exemption from the baseline, and tolerates the file being absent', () => {
    // One helper, two baselines: the palette debt and the controls debt come
    // from the same derivation, so there is no second hand-kept list. The
    // existsSync guard matters because the complexity ratchet loads this config
    // through `--rule` injection, where a throw would break an unrelated gate.
    const config = readFileSync(join(uiRoot, 'eslint.config.js'), 'utf8');
    expect(config).toContain('ui-controls-baseline.json');
    expect(config).toMatch(/function ratchetDebt\(baseline\)/);
    expect(config).toMatch(/if \(!existsSync\(path\)\) return \[\];/);
    expect(config).toContain("ratchetDebt('ui-palette-baseline.json')");
  });

  it('leaves a layout-only control and the sanctioned recipe route alone', async () => {
    const file = 'src/components/ZzControlProbe.jsx';
    expect(await ruleIdsFor('export const A = <button className="flex w-full items-center gap-2">Row</button>;\n', file))
      .not.toContain(RULE);
    expect(await ruleIdsFor("export const B = <button className={buttonClass('secondary', 'sm')}>Go</button>;\n", file))
      .not.toContain(RULE);
  });
});
