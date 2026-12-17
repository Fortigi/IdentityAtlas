// Palette-baseline reason requirement (#1906, AC8).
//
// The palette baseline (.ci/palette-baseline.json) lists the hard-coded colour
// values that are still allowed to live outside the design-token layer. It is
// shrink-only, so the list can never grow — but a shrink-only list of bare values
// says nothing about WHY each survivor is still there, and an unexplained
// survivor is indistinguishable from one nobody got round to fixing.
//
// So every remaining entry has to carry a `reason`. A reason-less entry fails CI
// (app/ui/src/__tests__/paletteBaselineReasons.guard.test.js runs this over the
// committed baseline), which means the baseline doubles as the written answer to
// "what is still off-token, and why".
//
// The baseline file is produced by the palette checker (design-tokens slice 3);
// when that checker lands it should call validateBaselineReasons() rather than
// re-implementing the rule. Until the file exists, readPaletteBaseline() reports
// it absent and the guard passes — there is nothing yet to annotate.

import { readFileSync, existsSync } from 'fs';
import path from 'path';

/** Where the palette checker writes its shrink-only baseline. */
export const PALETTE_BASELINE_PATH = '.ci/palette-baseline.json';

/**
 * Read the committed baseline.
 * @returns {{present: boolean, baseline: unknown}}
 */
export function readPaletteBaseline(repoRoot) {
  const file = path.join(repoRoot, PALETTE_BASELINE_PATH);
  if (!existsSync(file)) return { present: false, baseline: null };
  return { present: true, baseline: JSON.parse(readFileSync(file, 'utf8')) };
}

const isEntry = (value) => value !== null && typeof value === 'object';

/**
 * The baseline's allowlist entries, each with the label to report it under.
 *
 * Accepts the shapes a per-file baseline is written in: a flat array of entries,
 * or an object keyed by file whose value is one entry or a list of them. Metadata
 * keys (a `_comment`, a version string) are not objects and are skipped.
 *
 * @returns {Array<{label: string, entry: object}>}
 */
export function paletteBaselineEntries(baseline) {
  if (Array.isArray(baseline)) {
    return baseline.filter(isEntry).map((entry, i) => ({ label: `[${i}]`, entry }));
  }
  if (!isEntry(baseline)) return [];
  const entries = [];
  for (const [key, value] of Object.entries(baseline)) {
    if (Array.isArray(value)) {
      value.filter(isEntry).forEach((entry, i) => entries.push({ label: `${key}[${i}]`, entry }));
    } else if (isEntry(value)) {
      entries.push({ label: key, entry: value });
    }
  }
  return entries;
}

/**
 * Every baseline entry that does not say why it is still off-token, as
 * human-readable problems. Empty array = every survivor carries its reason.
 */
export function validateBaselineReasons(baseline) {
  return paletteBaselineEntries(baseline)
    .filter(({ entry }) => typeof entry.reason !== 'string' || entry.reason.trim() === '')
    .map(({ label }) => `${PALETTE_BASELINE_PATH} ${label}: no reason — say why this value is still outside the token layer`);
}
