// @ts-check
/**
 * The raw-palette gate, proven against the deployed tree (#1895).
 *
 * Colours and sizes come from the design tokens in src/index.css. Two mechanisms
 * keep new code there, and this spec runs both the way CI runs them — against
 * the checkout the app was built from, not against a unit-test fixture:
 *
 *   - `local/no-raw-palette` (ESLint, app/ui only) for new and already-clean
 *     files, exempting the files the ratchet baseline grandfathers;
 *   - `tools/palette/ratchet.py`, a shrink-only per-file baseline covering
 *     BOTH app/ui/src/** and tools/crawlers/** — the crawler wizards sit outside
 *     app/ui's ESLint base path, so the ratchet is their only enforcement.
 *
 * The rule and the ratchet are unit-tested in isolation. What only a run against
 * the real tree can show is that the committed baseline actually matches the
 * shipped sources (a baseline measured on someone's branch is worthless), that
 * the two mechanisms do not contradict each other on real files, and that the
 * published gate commands themselves still work. Each acceptance criterion from
 * the issue is one test below.
 *
 * No browser: the gate is static, and the app that is running is the thing whose
 * sources are being checked.
 */

import { test, expect } from '@playwright/test';
import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const uiRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(uiRoot, '..', '..');
const BASELINE = join(repoRoot, '.ci', 'ui-palette-baseline.json');

const RAW_CLASS = 'bg-blue-600';
const PROBE = `export const CLS = '${RAW_CLASS}';\n`;

/** Run a command to completion and return its exit code plus combined output. */
function run(command, args, { cwd = repoRoot, input } = {}) {
  const result = spawnSync(command, args, { cwd, input, encoding: 'utf8' });
  return { status: result.status, out: `${result.stdout || ''}${result.stderr || ''}` };
}

/** The ratchet, optionally against a doctored copy of the baseline. */
const ratchet = (baseline) =>
  run('python3', ['tools/palette/ratchet.py', ...(baseline ? ['--baseline', baseline] : [])]);

/** A copy of the committed baseline with one file's count shifted by `delta`. */
function baselineWithShift(file, delta) {
  const data = JSON.parse(readFileSync(BASELINE, 'utf8'));
  data.files[file] += delta;
  const path = join(mkdtempSync(join(tmpdir(), 'palette-')), 'baseline.json');
  writeFileSync(path, JSON.stringify(data));
  return path;
}

/** The rule ids ESLint reports for `code` linted as `file`, config resolved for real. */
function lintAs(code, file) {
  const { out } = run('npx', ['eslint', '--stdin', '--stdin-filename', file, '--format', 'json'],
    { cwd: uiRoot, input: code });
  const json = out.slice(out.indexOf('['));
  return JSON.parse(json)[0].messages;
}

const baselineFiles = () => JSON.parse(readFileSync(BASELINE, 'utf8')).files;

test.describe('The raw-palette gate (#1895)', () => {
  test.setTimeout(180000);

  test('the committed baseline matches the deployed sources exactly', async () => {
    const { status, out } = ratchet();
    expect(out, 'the gate must report what it measured, not nothing').toMatch(/\[palette\]/);
    expect(out, out).toContain('Raw-palette ratchet OK');
    expect(status, out).toBe(0);
  });

  test('the scan covers the crawler wizards, which ESLint never reaches', async () => {
    const crawlerFiles = Object.keys(baselineFiles()).filter(p => p.startsWith('tools/crawlers/'));
    expect(
      crawlerFiles.length,
      'tools/crawlers/** out of the scan is the issue\'s stated disappointment',
    ).toBeGreaterThan(10);
  });

  test('a file that gains a violation fails the ratchet, naming the file', async () => {
    // Lowering a baseline entry by one is the same arithmetic as the file gaining
    // one class, without mutating the deployed tree.
    const [file] = Object.keys(baselineFiles()).filter(p => p.startsWith('tools/crawlers/'));
    const { status, out } = ratchet(baselineWithShift(file, -1));
    expect(status, out).toBe(1);
    expect(out).toContain(file);
    expect(out).toContain('grew past its baseline');
    expect(out).toMatch(/::error file=/);
  });

  test('a baseline left stale by a cleanup fails too, and says how to fix it', async () => {
    const [file] = Object.keys(baselineFiles()).filter(p => p.startsWith('app/ui/src/'));
    const { status, out } = ratchet(baselineWithShift(file, +1));
    expect(status, out).toBe(1);
    expect(out).toContain(file);
    expect(out).toContain('the baseline is stale');
    expect(out).toContain('--update');
  });

  test('a raw palette class in a new, non-allowlisted file fails lint with file and line', async () => {
    const file = 'src/components/ZzPaletteProbe.jsx';
    expect(Object.keys(baselineFiles())).not.toContain(`app/ui/${file}`);
    const [message, ...rest] = lintAs(PROBE, join(uiRoot, file));
    expect(rest).toEqual([]);
    expect(message.ruleId).toBe('local/no-raw-palette');
    expect(message.message).toContain(`"${RAW_CLASS}"`);
    expect(message.line).toBe(1);
  });

  test.describe('the allowlist holds — the files whose job is to hold colour', () => {
    for (const file of [
      'src/components/ui/ZzProbeButton.jsx',
      'src/utils/tierStyles.js',
      'src/utils/colors.js',
      'src/utils/accessPackageStyles.js',
      'src/components/reports/ask/AskAssistant.styles.js',
    ]) {
      test(file, async () => {
        const ids = lintAs(PROBE, join(uiRoot, file)).map(m => m.ruleId);
        expect(ids).not.toContain('local/no-raw-palette');
      });
    }
  });

  test('a file the ratchet already grandfathers is left to the ratchet', async () => {
    const [baselined] = Object.keys(baselineFiles()).filter(p => p.startsWith('app/ui/src/'));
    const ids = lintAs(PROBE, join(repoRoot, baselined)).map(m => m.ruleId);
    expect(
      ids,
      `${baselined} carries a non-zero baseline entry, so the ratchet owns it until it reaches 0`,
    ).not.toContain('local/no-raw-palette');
  });

  test('an arbitrary colour, font size or spacing value is caught; layout brackets are not', async () => {
    const file = join(uiRoot, 'src/components/ZzPaletteProbe.jsx');
    const flagged = lintAs("export const A = 'text-[11px] p-[3px] bg-[#333]';\n", file);
    expect(flagged.map(m => m.ruleId)).toEqual(Array(3).fill('local/no-raw-palette'));
    const allowed = lintAs("export const B = 'grid-cols-[auto_1fr] w-[320px] max-h-[40vh]';\n", file);
    expect(allowed.map(m => m.ruleId)).not.toContain('local/no-raw-palette');
  });

  test('token classes are the fix, and pass both mechanisms', async () => {
    const clean = "export const CARD = 'bg-surface border border-border text-text-muted text-2xs';\n";
    const ids = lintAs(clean, join(uiRoot, 'src/components/ZzPaletteProbe.jsx')).map(m => m.ruleId);
    expect(ids).not.toContain('local/no-raw-palette');
    const { status } = run('python3', ['-c',
      'import importlib.util,sys;'
      + 's=importlib.util.spec_from_file_location("r","tools/palette/ratchet.py");'
      + 'm=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
      + 'sys.exit(1 if m.scan_source(sys.stdin.read()) else 0)'],
    { input: clean });
    expect(status).toBe(0);
  });
});
