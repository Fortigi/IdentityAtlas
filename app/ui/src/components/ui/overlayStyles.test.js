// The dim behind anything that covers the page, declared once (#1901).
//
// Before the extraction every page-covering surface wrote its own: the modal
// dimmed at bg-black/40 dark:bg-black/70, the review drawer and the transcript
// panel at /30 and /60 — so opening a drawer and opening a modal darkened the
// same page by visibly different amounts. The constant is only worth having if
// the call sites actually read it, which is what the last test holds.
//
// #1906 moved the two alphas into the `overlay-dim` entry of the categorical
// palette (its light strength in `:root`, its dark one in `.dark`), so the
// strengths are read from index.css rather than off the class name.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { OVERLAY_CLS } from '@ui/components/ui/overlayStyles';
import { catTokens, unthemedColours } from '../../../e2e/designTokens.js';

const srcRoot = path.resolve(fileURLToPath(import.meta.url), '../../..');  // app/ui/src/

// The surfaces this slice put on the shared dim. RiskProfileWizard.jsx and
// JobPhasesModal.jsx still write their own and are outside slice 4f's reach;
// add them here when they move over.
const SHEETS = [
  'components/ui/Modal.jsx',
  'components/contexts/interviews/ReviewDrawer.jsx',
  'components/contexts/interviews/TranscriptPanel.jsx',
];

describe('OVERLAY_CLS', () => {
  it('covers the whole viewport', () => {
    expect(OVERLAY_CLS).toMatch(/\bfixed\b/);
    expect(OVERLAY_CLS).toMatch(/\binset-0\b/);
  });

  it('dims from one theme-aware token, so it needs no dark: twin', () => {
    expect(OVERLAY_CLS).toMatch(/(^|\s)bg-overlay-dim(\s|$)/);
    expect(
      unthemedColours(OVERLAY_CLS),
      'the dim follows the theme through index.css; a dark: class here bypasses it',
    ).toEqual([]);
  });

  it('dims in both themes, and dims harder in dark mode', () => {
    // Read off the token values, which is where the two strengths now live.
    const alpha = (theme) => {
      const value = catTokens(theme)['overlay-dim'];
      return Number(/\/\s*([\d.]+)\s*\)$/.exec(value ?? '')?.[1]);
    };
    const light = alpha('light');
    const dark = alpha('dark');
    expect(light, 'the light dim must be a black alpha').toBeGreaterThan(0);
    expect(light, 'a dim is translucent, not a solid black page').toBeLessThan(1);
    expect(
      dark,
      'a dark UI needs more dim than a light one to separate the panel from the page behind it',
    ).toBeGreaterThan(light);
  });

  it('brings no stacking or layout of its own — the caller places its own sheet', () => {
    // A modal centres its panel, a drawer pins it to one edge, and they sit at
    // different z-indexes (50 and 40). Baking either in would force every call
    // site to override it, and two competing utilities on one element resolve
    // by stylesheet order rather than by the order they are written.
    for (const utility of [/\bz-\d/, /\bflex\b/, /\bjustify-/, /\bitems-/, /\bp-\d/]) {
      expect(OVERLAY_CLS, `${utility} belongs to the caller`).not.toMatch(utility);
    }
  });
});

describe('the sheets that cover the page', () => {
  it.each(SHEETS)('%s dims from OVERLAY_CLS rather than its own black', (file) => {
    const source = readFileSync(path.join(srcRoot, file), 'utf8');
    expect(source, `${file} must import the shared dim`).toContain('OVERLAY_CLS');
    expect(
      source.match(/bg-(?:black|overlay-dim)[\w/[\].]*/g) ?? [],
      `${file} writes its own dim — the whole point of OVERLAY_CLS is that it cannot`,
    ).toEqual([]);
  });
});
