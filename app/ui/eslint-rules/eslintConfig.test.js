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

  it('is off for exactly the app/ui files the ratchet baseline grandfathers', async () => {
    const baselined = Object.keys(baselineFiles()).filter(p => p.startsWith('app/ui/src/'));
    // Guard against a vacuous pass if the baseline is ever emptied. Any count
    // will do: the slices shrink it on purpose, and at 0 this test has nothing
    // left to check and should be retired with the baseline.
    expect(baselined.length).toBeGreaterThan(0);
    const stillEnforced = [];
    for (const path of baselined) {
      if (await severityFor(path.slice('app/ui/'.length)) !== undefined) stillEnforced.push(path);
    }
    expect(
      stillEnforced,
      'a file the ratchet already grandfathers must not also be linted — the baseline is the one '
      + 'source of truth for existing palette debt',
    ).toEqual([]);
  });

  it('takes over a file the moment the baseline stops listing it', async () => {
    // Allowlisted AND carrying no palette class of its own, so not a fair probe:
    // Button.jsx holds the component, buttonStyles.js holds the recipe (#1896),
    // which is why the baseline grandfathers the latter and not this one.
    const clean = 'src/components/ui/Button.jsx';
    expect(Object.keys(baselineFiles())).not.toContain(`app/ui/${clean}`);
    // A file that is neither allowlisted nor baselined is enforced.
    expect(Object.keys(baselineFiles())).not.toContain('app/ui/src/components/BrandNew.jsx');
    expect(await severityFor('src/components/BrandNew.jsx')).toBe(2);
  });

  it('no longer registers the retired no-off-palette-action rule', () => {
    expect(resolved['local/no-off-palette-action']).toBeUndefined();
  });
});
