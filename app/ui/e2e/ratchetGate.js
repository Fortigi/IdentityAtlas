// @ts-check
//
// Shared helpers for the static style-gate specs: the raw-palette gate
// (palette-enforcement.spec.js, #1895) and the hand-rolled controls gate
// (handrolled-controls.spec.js, #2016).
//
// Both gates are a pinned Python ratchet plus an ESLint rule, both are run
// against the deployed checkout rather than a fixture, and both need the same
// four things: run a command, doctor a baseline, build a throwaway repo that
// carries debt (the only way to reach the "this file gained a violation" path
// once the real tree is clean), and lint a string as if it were a given file.
// Those live here once instead of in each spec.

import { spawnSync } from 'child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

export const uiRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
export const repoRoot = join(uiRoot, '..', '..');

/** Run a command to completion and return its exit code plus combined output. */
export function run(command, args, { cwd = repoRoot, input } = {}) {
  const result = spawnSync(command, args, { cwd, input, encoding: 'utf8' });
  return { status: result.status, out: `${result.stdout || ''}${result.stderr || ''}` };
}

/** Write a throwaway baseline document (the whole JSON) and return its path. */
export function tempBaseline(doc) {
  const path = join(mkdtempSync(join(tmpdir(), 'ratchet-')), 'baseline.json');
  writeFileSync(path, JSON.stringify(doc));
  return path;
}

/**
 * A throwaway repo holding copies of `tools` (file names under tools/palette/)
 * plus `files` ({ repo-relative path: source }), git-staged so `git ls-files`
 * finds them. `index.css` travels along because a gate may derive its
 * vocabulary from it, and a copy without it would measure nothing.
 *
 * @param {string[]} tools
 * @param {Record<string, string>} files
 * @returns {string} the repo's path
 */
export function repoWithDebt(tools, files) {
  const repo = mkdtempSync(join(tmpdir(), 'ratchet-repo-'));
  mkdirSync(join(repo, 'tools', 'palette'), { recursive: true });
  mkdirSync(join(repo, 'app', 'ui', 'src'), { recursive: true });
  for (const name of tools) {
    cpSync(join(repoRoot, 'tools', 'palette', name), join(repo, 'tools', 'palette', name));
  }
  cpSync(join(uiRoot, 'src', 'index.css'), join(repo, 'app', 'ui', 'src', 'index.css'));
  for (const [path, source] of Object.entries(files)) {
    mkdirSync(join(repo, dirname(path)), { recursive: true });
    writeFileSync(join(repo, path), source);
  }
  for (const args of [['init', '-q'], ['add', '-A']]) {
    const { status, out } = run('git', args, { cwd: repo });
    if (status !== 0) throw new Error(`git ${args[0]} failed in ${repo}: ${out}`);
  }
  return repo;
}

/** One of the copied tools, run inside a throwaway repo against `baseline`. */
export const gateIn = (repo, tool, baseline) =>
  run('python3', [join(repo, 'tools', 'palette', tool), '--baseline', baseline], { cwd: repo });

/** The messages ESLint reports for `code` linted as `file`, config resolved for real. */
export function lintAs(code, file) {
  const { out } = run('npx', ['eslint', '--stdin', '--stdin-filename', file, '--format', 'json'],
    { cwd: uiRoot, input: code });
  return JSON.parse(out.slice(out.indexOf('[')))[0].messages;
}

/** The rule ids ESLint reports for `code` linted as `file`. */
export const ruleIdsFor = (code, file) => lintAs(code, file).map(m => m.ruleId);

/** The in-scope files a ratchet's own scope function says it walks. */
export function scannedFiles(tool) {
  const { out } = run('python3', ['-c',
    'import importlib.util;'
    + `s=importlib.util.spec_from_file_location("r","tools/palette/${tool}");`
    + 'm=importlib.util.module_from_spec(s);s.loader.exec_module(m);'
    + 'print("\\n".join(m.tracked_source()))']);
  return out.trim().split('\n');
}
