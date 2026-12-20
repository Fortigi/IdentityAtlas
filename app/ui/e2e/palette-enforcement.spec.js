// @ts-check
/**
 * The raw-palette gate, proven against the deployed tree (#1895, #1906).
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
 * The ratchet counts a third thing since #1905: hex colour literals under
 * app/ui/src/**, at a baseline of ZERO. That half has no ESLint mechanism (the
 * rule is allowlisted in exactly the files whose job is to hold colour), so the
 * tests below are its only end-to-end proof.
 *
 * The rule and the ratchet are unit-tested in isolation. What only a run against
 * the real tree can show is that the committed baseline actually matches the
 * shipped sources (a baseline measured on someone's branch is worthless), that
 * the two mechanisms do not contradict each other on real files, and that the
 * published gate commands themselves still work. Each acceptance criterion from
 * the issue is one test below.
 *
 * Since #1906 the committed baseline is EMPTY, so the tests that used to sample
 * a real grandfathered entry out of it now either fabricate their own baseline
 * (`tempBaseline`) or run the committed ratchet over a throwaway repo that
 * carries debt (`repoWithDebt`) — the gate's failure paths must stay covered
 * once there is no debt left to point at.
 *
 * No browser: the gate is static, and the app that is running is the thing whose
 * sources are being checked.
 */

import { test, expect } from '@playwright/test';
import { spawnSync } from 'child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const uiRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = join(uiRoot, '..', '..');
const BASELINE = join(repoRoot, '.ci', 'ui-palette-baseline.json');

const RAW_CLASS = 'bg-blue-600';
const PROBE = `export const CLS = '${RAW_CLASS}';\n`;
const HEX_PROBE = "export const C = { color: '#123456' };\n";

/** Run a command to completion and return its exit code plus combined output. */
function run(command, args, { cwd = repoRoot, input } = {}) {
  const result = spawnSync(command, args, { cwd, input, encoding: 'utf8' });
  return { status: result.status, out: `${result.stdout || ''}${result.stderr || ''}` };
}

/** The ratchet, optionally against a doctored copy of the baseline. */
const ratchet = (baseline) =>
  run('python3', ['tools/palette/ratchet.py', ...(baseline ? ['--baseline', baseline] : [])]);

/** Write a throwaway baseline holding `files` and return its path. */
function tempBaseline(files) {
  const path = join(mkdtempSync(join(tmpdir(), 'palette-')), 'baseline.json');
  writeFileSync(path, JSON.stringify({ files }));
  return path;
}

/**
 * A throwaway repo holding a copy of the COMMITTED ratchet plus `files`
 * ({ repo-relative path: source }), git-staged so `git ls-files` finds them.
 *
 * The committed baseline is empty since #1906, so every in-scope file in the
 * real tree measures 0 — the "this file gained a violation" path can no longer
 * be reached by doctoring the baseline, because 0 is never above it. Running
 * the same tool over a tree that does carry debt is how that half of the gate
 * stays covered, and it exercises the real CLI (exit code, `::error`
 * annotation, message text) rather than a unit-level call.
 *
 * @param {Record<string, string>} files
 * @returns {string}
 */
function repoWithDebt(files) {
  const repo = mkdtempSync(join(tmpdir(), 'palette-repo-'));
  mkdirSync(join(repo, 'tools', 'palette'), { recursive: true });
  for (const name of ['ratchet.py', 'matcher-cases.json']) {
    cpSync(join(repoRoot, 'tools', 'palette', name), join(repo, 'tools', 'palette', name));
  }
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(join(repo, dirname(path)), { recursive: true });
    writeFileSync(join(repo, path), source);
  }
  expect(run('git', ['init', '-q'], { cwd: repo }).status).toBe(0);
  expect(run('git', ['add', '-A'], { cwd: repo }).status).toBe(0);
  return repo;
}

/** The copied ratchet inside a throwaway repo, against `baseline`. */
const ratchetIn = (repo, baseline) =>
  run('python3', [join(repo, 'tools', 'palette', 'ratchet.py'), '--baseline', baseline], { cwd: repo });

/** Write a throwaway baseline holding the real palette counts plus `hexFiles`. */
function hexBaseline(hexFiles) {
  const path = join(mkdtempSync(join(tmpdir(), 'palette-')), 'baseline.json');
  writeFileSync(path, JSON.stringify({ files: baselineFiles(), hexFiles }));
  return path;
}

/** The in-scope files the ratchet's own scope function says it walks. */
function scannedFiles() {
  const { out } = run('python3', ['-c',
    'import importlib.util;'
    + 's=importlib.util.spec_from_file_location("r","tools/palette/ratchet.py");'
    + 'm=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
    + 'print("\\n".join(m.tracked_source()))']);
  return out.trim().split('\n');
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

  // This used to be asserted by counting the baseline's tools/crawlers/** entries.
  // That only held while the tree still carried debt — slice 4a (#1896) cleaned the
  // last of it, so the count is legitimately zero now and the old assertion read a
  // finished migration as a broken scan. What the count stood in for is asserted
  // directly instead: the scan walks the crawler tree, it really reads those files,
  // and ESLint does not reach them.
  test('the scan covers the crawler wizards, which ESLint never reaches', async () => {
    const wizard = 'tools/crawlers/entra-id/ConfigWizard.jsx';
    const wizards = scannedFiles().filter(p => p.startsWith('tools/crawlers/'));
    expect(
      wizards.length,
      'tools/crawlers/** out of the scan is the issue\'s stated disappointment',
    ).toBeGreaterThan(10);
    expect(wizards).toContain(wizard);

    // In the scan list is not the same as measured. Grandfathering a clean wizard
    // at 1 must be reported as a stale baseline — only a file the ratchet actually
    // opened and counted can be reported as measuring 0.
    const { status, out } = ratchet(tempBaseline({ [wizard]: 1 }));
    expect(status, out).toBe(1);
    expect(out).toContain(`${wizard}: 0 raw palette`);
    expect(out).toContain('the baseline is stale');

    // The other half of the claim: app/ui's ESLint base path does not reach here.
    // ESLint resolves its config from the linted file's own location, so there is
    // no config — and so no rule — for a path under tools/crawlers/. The same
    // probe under app/ui is the positive control, so a silently broken lint
    // invocation can't make the negative pass.
    const lintWizard = run('npx',
      ['eslint', '--stdin', '--stdin-filename', join(repoRoot, wizard), '--format', 'json'],
      { cwd: uiRoot, input: PROBE });
    expect(
      lintWizard.out,
      'the crawler wizards are outside app/ui, so the rule cannot fire there',
    ).not.toContain('local/no-raw-palette');
    expect(lintAs(PROBE, join(uiRoot, 'src/components/ZzPaletteProbe.jsx')).map(m => m.ruleId))
      .toContain('local/no-raw-palette');
  });

  test('the committed baseline grandfathers nothing at all', async () => {
    // #1906's acceptance criterion, asserted against the deployed checkout:
    // the list is empty, so local/no-raw-palette (which derives its exemptions
    // from it) is switched off for no file, and the ratchet is the gate only
    // for tools/crawlers/**, which ESLint cannot reach.
    expect(baselineFiles()).toEqual({});
    expect(JSON.parse(readFileSync(BASELINE, 'utf8')).hexFiles ?? {}).toEqual({});
    expect(ratchet().out).toContain('(0 baselined)');
  });

  test('a file that gains a violation fails the ratchet, naming the file', async () => {
    const file = 'app/ui/src/components/Gained.jsx';
    const repo = repoWithDebt({ [file]: PROBE });
    const { status, out } = ratchetIn(repo, tempBaseline({}));
    expect(status, out).toBe(1);
    expect(out).toContain(file);
    expect(out).toContain('is not in the baseline');
    expect(out).toContain(RAW_CLASS);
    expect(out).toMatch(/::error file=/);

    // The same file one class over its entry is the "grew past" message.
    const grew = ratchetIn(repo, tempBaseline({ [file]: 0 }));
    expect(grew.status, grew.out).toBe(1);
    expect(grew.out).toContain('grew past its baseline (0)');

    // And at its measured count it passes — the arithmetic, not just the text.
    const held = ratchetIn(repo, tempBaseline({ [file]: 1 }));
    expect(held.status, held.out).toBe(0);
    expect(held.out).toContain('Raw-palette ratchet OK');
  });

  test('a baseline left stale by a cleanup fails too, and says how to fix it', async () => {
    // Every file in the deployed tree measures 0 now, so grandfathering any real
    // one at 1 is exactly the state a cleanup leaves behind when the baseline is
    // not lowered with it.
    const file = 'app/ui/src/components/SyncLogPage.jsx';
    expect(scannedFiles()).toContain(file);
    const { status, out } = ratchet(tempBaseline({ [file]: 1 }));
    expect(status, out).toBe(1);
    expect(out).toContain(`${file}: 0 raw palette`);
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
      'src/utils/claimKindStyles.js',
    ]) {
      test(file, async () => {
        const ids = lintAs(PROBE, join(uiRoot, file)).map(m => m.ruleId);
        expect(ids).not.toContain('local/no-raw-palette');
      });
    }
  });

  test('the files that left the baseline are linted now, not left to the ratchet', async () => {
    // The handover the empty baseline is supposed to produce: each of these
    // carried an entry before #1906, which switched the rule off for it; with
    // the entry gone the rule owns the file. Two files allowlisted for holding
    // colour (components/ui/**, *Styles.js) stay off by design — asserted here
    // too so "the rule is on everywhere" cannot pass by accident.
    for (const file of [
      'src/App.helpers.js',
      'src/components/SyncLogPage.jsx',
      'src/components/RollupMatrixView.jsx',
      'src/components/accessGraph/accessGraphPresentation.js',
    ]) {
      expect(baselineFiles()).not.toHaveProperty(`app/ui/${file}`);
      expect(lintAs(PROBE, join(uiRoot, file)).map(m => m.ruleId), file)
        .toContain('local/no-raw-palette');
    }
    for (const file of ['src/components/ui/overlayStyles.js', 'src/utils/principalTypeStyles.js']) {
      expect(lintAs(PROBE, join(uiRoot, file)).map(m => m.ruleId), file)
        .not.toContain('local/no-raw-palette');
    }
  });

  test('an arbitrary colour, font size or spacing value is caught; layout brackets are not', async () => {
    const file = join(uiRoot, 'src/components/ZzPaletteProbe.jsx');
    const flagged = lintAs("export const A = 'text-[11px] p-[3px] bg-[#333]';\n", file);
    expect(flagged.map(m => m.ruleId)).toEqual(Array(3).fill('local/no-raw-palette'));
    const allowed = lintAs("export const B = 'grid-cols-[auto_1fr] w-[320px] max-h-[40vh]';\n", file);
    expect(allowed.map(m => m.ruleId)).not.toContain('local/no-raw-palette');
  });

  test('the hex-literal baseline is at zero against the deployed sources', async () => {
    const { status, out } = ratchet();
    expect(out, 'the gate must report what it measured for hex too').toMatch(/hex colour literal/);
    expect(out, out).toMatch(/0 hex colour literal\(s\) across 0 file\(s\)/);
    expect(status, out).toBe(0);
    expect(
      JSON.parse(readFileSync(BASELINE, 'utf8')).hexFiles,
      'nothing may be grandfathered: the colours set in code live in index.css now (#1905)',
    ).toEqual({});
  });

  test('a hex colour literal in a component fails the gate, naming the file', async () => {
    // Grandfathering a clean file at 1 is the same arithmetic as the file
    // gaining a literal, without mutating the deployed tree — and it proves the
    // scan really opened and counted that file rather than skipping it.
    const file = 'app/ui/src/components/DashboardPage.jsx';
    const { status, out } = ratchet(hexBaseline({ [file]: 1 }));
    expect(status, out).toBe(1);
    expect(out).toContain(`${file}: 0 hex colour literal`);
    expect(out).toContain('the baseline is stale');
    expect(out).toMatch(/::error file=/);

    // And the other direction: a literal where the baseline says zero.
    const { status: s2, out: o2 } = ratchet(hexBaseline({}));
    expect(s2, o2).toBe(0);  // control: the tree really is clean
    const scanned = run('python3', ['-c',
      'import importlib.util,sys;'
      + 's=importlib.util.spec_from_file_location("r","tools/palette/ratchet.py");'
      + 'm=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
      + 'print(m.scan_hex_source(sys.stdin.read()))'], { input: HEX_PROBE });
    expect(scanned.out).toContain('#123456');
  });

  test('the palette reader is the one file allowed to hold the values', async () => {
    const reader = 'app/ui/src/utils/themeTokens.js';
    expect(scannedFiles(), 'the reader is a tracked source file').toContain(reader);
    // It holds index.css's committed values, so it must be out of the hex scan
    // — and the guard test is what keeps it in step instead.
    const { status, out } = ratchet(hexBaseline({ [reader]: 1 }));
    expect(status, out).toBe(1);
    expect(out).toContain(`${reader}: 0 hex colour literal`);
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
