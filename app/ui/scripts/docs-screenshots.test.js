import { describe, it, expect } from 'vitest';
import { TARGET_PATTERNS, selectTargets, compare } from './docs-screenshots.lib.mjs';

describe('selectTargets', () => {
  it('maps a changed page to its own screenshot only', () => {
    expect(selectTargets(['app/ui/src/components/DashboardPage.jsx'])).toEqual(['dashboard']);
    expect(selectTargets(['app/ui/src/components/matrix/MatrixView.jsx'])).toEqual(['matrix']);
    expect(selectTargets(['app/ui/src/components/UserDetailPage.jsx'])).toEqual(['user-detail']);
  });

  it('maps any crawler source to the crawlers screenshot', () => {
    expect(selectTargets(['tools/crawlers/odoo/wizard.jsx'])).toEqual(['crawlers']);
    expect(selectTargets(['app/ui/src/components/CrawlersPage.jsx'])).toEqual(['crawlers']);
  });

  it('returns several screenshots in the fixed order, each once', () => {
    expect(selectTargets([
      'app/ui/src/components/matrix/MatrixView.jsx',
      'app/ui/src/components/matrix/MatrixCell.jsx',
      'app/ui/src/components/ContextsPage.jsx',
    ])).toEqual(['contexts', 'matrix']);
  });

  it('ignores tests, even when named after a mapped page', () => {
    expect(selectTargets(['app/ui/src/components/DashboardPage.test.jsx'])).toEqual([]);
    expect(selectTargets(['tools/crawlers/odoo/wizard.test.jsx'])).toEqual([]);
  });

  it('ignores a matching name outside UI and crawler source', () => {
    expect(selectTargets(['app/api/src/routes/dashboard.js', 'docs/ui/matrix.md'])).toEqual([]);
    expect(selectTargets(['app/ui/src/components/Button.jsx'])).toEqual([]);
    expect(selectTargets([])).toEqual([]);
  });

  it('compares every screenshot when the script itself changes', () => {
    const all = Object.keys(TARGET_PATTERNS);
    expect(all).toHaveLength(5);
    expect(selectTargets(['app/ui/scripts/docs-screenshots.mjs'])).toEqual(all);
    expect(selectTargets(['app/ui/scripts/docs-screenshots.lib.mjs'])).toEqual(all);
    expect(selectTargets(['app/ui/scripts/docs-screenshots.test.js'])).toEqual([]);
  });
});

describe('compare', () => {
  const px = (...rgba) => Uint8ClampedArray.from(rgba);

  it('reports nothing for identical images and fades every pixel', () => {
    const b = px(10, 20, 30, 255, 40, 50, 60, 255);
    expect(compare(px(10, 20, 30, 255, 40, 50, 60, 255), b)).toBe(0);
    expect([...b]).toEqual([10, 20, 30, 60, 40, 50, 60, 60]);
  });

  it('counts a pixel only when one channel differs by more than 32', () => {
    const a = px(100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255, 100, 100, 100, 255);
    const b = px(132, 100, 100, 255, 100, 133, 100, 255, 100, 100, 67, 255, 100, 100, 100, 255);
    expect(compare(a, b)).toBe(50);
    // Exactly 32 apart: unchanged, faded. 33 apart: pink, opacity kept.
    expect([...b.slice(0, 4)]).toEqual([132, 100, 100, 60]);
    expect([...b.slice(4, 8)]).toEqual([255, 0, 100, 255]);
    expect([...b.slice(8, 12)]).toEqual([255, 0, 100, 255]);
    expect([...b.slice(12, 16)]).toEqual([100, 100, 100, 60]);
  });

  it('ignores a difference in opacity alone', () => {
    expect(compare(px(1, 2, 3, 255), px(1, 2, 3, 0))).toBe(0);
  });

  it('reports 100 when every pixel changed', () => {
    expect(compare(px(0, 0, 0, 255, 0, 0, 0, 255), px(255, 255, 255, 255, 0, 200, 0, 255))).toBe(100);
  });
});
