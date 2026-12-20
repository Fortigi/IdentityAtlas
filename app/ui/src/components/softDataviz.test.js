import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { TIER_BAR_COLORS, TIER_STYLES, tierBarColor } from '@ui/utils/tierStyles';
import { catTokens, paintedTokens } from '../../e2e/designTokens.js';

// Solid data-viz fills (bars, graph nodes) should use the app's soft pastel
// tiers, not the hard 500/600 saturation that reads as "bright". Thin marks
// (chart lines, strokes, text) keep their stronger colours. See the UI Style
// Guide § saturation. These guards stop a regression back to the hard values.
const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => readFileSync(join(here, f), 'utf8');

describe('data-viz fills use soft tiers', () => {
  it('EntityGraph node gradients end soft, not at the saturated -600', () => {
    // The gradients are --viz-radial-* tokens since #1905, so the values are
    // read from index.css rather than from the component's source; the
    // component is still read, so a renamed token fails here too.
    const src = read('EntityGraph.jsx');
    const viz = paintedTokens('light');
    const ends = {
      '--viz-radial-grad-added-to': ['#fcd34d', '#ca8a04'],    // amber-300, not amber-600
      '--viz-radial-grad-removed-to': ['#fda4af', '#e11d48'],  // rose-300, not rose-600
    };
    for (const [token, [soft, saturated]] of Object.entries(ends)) {
      expect(src, `EntityGraph must still paint from ${token}`).toContain(token);
      expect(viz[token], `${token} must stay at the soft step`).toBe(soft);
      expect(viz[token]).not.toBe(saturated);
    }
  });

  it('ConfidenceBar uses pastel fills', () => {
    const src = read('ConfidenceBar.jsx');
    expect(src).not.toContain('bg-green-500');
    expect(src).not.toContain('bg-orange-500');
    // Soft tier: the status token at 40%, not a saturated fill.
    expect(src).toContain('bg-success/40');
  });

  it('GovernancePage compliance bar uses pastel fills', () => {
    const src = read('GovernancePage.jsx');
    expect(src).not.toContain('bg-green-500');
    // The buckets are tinted status tokens now: a soft block of the bucket's
    // own colour, which resolves per theme instead of a frozen pastel.
    expect(src).toContain('bg-success/40');
  });

  it('every risk-tier bar fill is a soft tier, not the saturated dot colour', () => {
    // The hard 500-tier hexes the bar fills must never fall back to. TIER_STYLES
    // keeps those for thin marks (`dot`, `avatar`); a bar reads from
    // TIER_BAR_COLORS, which is one step softer for the same hue.
    // The fills are --cat-tier-*-bar tokens; read their values from index.css.
    const SATURATED = ['#ef4444', '#f97316', '#eab308', '#3b82f6'];
    const cat = catTokens('light');
    for (const [tier, fill] of Object.entries(TIER_BAR_COLORS)) {
      const name = /^var\(--cat-([\w-]+)\)$/.exec(fill)?.[1];
      expect(name, `${tier} bar fill is a token`).toBeTruthy();
      expect(SATURATED, `${tier} bar fill`).not.toContain(cat[name]);
    }
    expect(cat['tier-critical-bar']).toBe('#f87171'); // red-400, not red-500
    // Every tier TIER_STYLES knows has a bar fill, so no bar silently greys out.
    expect(Object.keys(TIER_BAR_COLORS).sort()).toEqual(Object.keys(TIER_STYLES).sort());
  });

  it('an unknown or unscored tier falls back to the None fill', () => {
    expect(tierBarColor('None')).toBe(TIER_BAR_COLORS.None);
    expect(tierBarColor(undefined)).toBe(TIER_BAR_COLORS.None);
    expect(tierBarColor('Nonsense')).toBe(TIER_BAR_COLORS.None);
    expect(tierBarColor('Critical')).toBe(TIER_BAR_COLORS.Critical);
  });
});
