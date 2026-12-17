// Guard: every entry left in the palette baseline says why it is still
// off-token (#1906, AC8).
//
// Runs the reason requirement over the committed .ci/palette-baseline.json, so a
// reason-less survivor fails CI rather than sitting in the file unexplained. The
// error paths are covered with fixtures — the committed baseline is (and should
// stay) clean, so it can only ever exercise the happy path.

import { describe, it, expect } from 'vitest';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  PALETTE_BASELINE_PATH,
  readPaletteBaseline,
  paletteBaselineEntries,
  validateBaselineReasons,
} from '../../../../tools/palette/baselineReasons.js';

const repoRoot = path.resolve(fileURLToPath(import.meta.url), '../../../../..');

describe('palette baseline reasons', () => {
  it('every committed baseline entry carries a reason', () => {
    const { present, baseline } = readPaletteBaseline(repoRoot);
    if (!present) {
      // The palette checker (design-tokens slice 3) owns the file; nothing to
      // annotate until it writes one.
      expect(baseline).toBeNull();
      return;
    }
    expect(validateBaselineReasons(baseline)).toEqual([]);
  });

  it('fails an entry with no reason', () => {
    const problems = validateBaselineReasons({
      'src/components/Foo.jsx': [{ value: '#2563eb' }, { value: '#111827', reason: 'brand logo artwork' }],
    });
    expect(problems).toEqual([
      `${PALETTE_BASELINE_PATH} src/components/Foo.jsx[0]: no reason — say why this value is still outside the token layer`,
    ]);
  });

  it('fails an entry whose reason is blank', () => {
    expect(validateBaselineReasons([{ value: '#fff', reason: '   ' }])).toEqual([
      `${PALETTE_BASELINE_PATH} [0]: no reason — say why this value is still outside the token layer`,
    ]);
    expect(validateBaselineReasons([{ value: '#fff', reason: 7 }])).toHaveLength(1);
  });

  it('passes an annotated baseline, whatever shape it is written in', () => {
    const reason = 'third-party embed paints its own chrome';
    expect(validateBaselineReasons([{ value: '#fff', reason }])).toEqual([]);
    expect(validateBaselineReasons({ 'a.jsx': { value: '#fff', reason } })).toEqual([]);
    expect(validateBaselineReasons({ 'a.jsx': [{ value: '#fff', reason }] })).toEqual([]);
  });

  it('ignores metadata keys and an empty baseline', () => {
    expect(paletteBaselineEntries({ _comment: 'shrink-only', version: 2 })).toEqual([]);
    expect(paletteBaselineEntries(null)).toEqual([]);
    expect(paletteBaselineEntries([])).toEqual([]);
    expect(validateBaselineReasons({ _comment: 'shrink-only' })).toEqual([]);
  });

  it('labels entries by file and position', () => {
    expect(paletteBaselineEntries({ 'a.jsx': [{}, {}], 'b.jsx': {} }).map(e => e.label))
      .toEqual(['a.jsx[0]', 'a.jsx[1]', 'b.jsx']);
  });

  it('reports the baseline as absent when it has not been written yet', () => {
    expect(readPaletteBaseline(path.join(repoRoot, 'app'))).toEqual({ present: false, baseline: null });
  });
});
