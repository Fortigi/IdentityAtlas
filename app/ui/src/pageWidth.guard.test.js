import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

// Pages use the full width of the screen. A page-level cap (max-w-5xl and
// wider, the size a whole page was once boxed in) left wide screens half empty
// and pushed tables into a sideways scroll while there was room to spare. The
// narrower caps stay allowed: they keep a dialog, a drawer, a notice box or a
// paragraph of prose readable, which is a different job.
const PAGE_CAP = /\bmax-w-(?:5xl|6xl|7xl|screen-\w+)\b/;

function sources(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sources(full, acc);
    else if (/\.(jsx?|tsx?)$/.test(entry) && !/\.(test|spec)\./.test(entry)) acc.push(full);
  }
  return acc;
}

describe('page width', () => {
  it('no page is boxed in by a page-level max width', () => {
    const root = import.meta.dirname;
    const capped = sources(root)
      .filter(f => PAGE_CAP.test(readFileSync(f, 'utf8')))
      .map(f => relative(root, f).split('\\').join('/'));
    expect(capped).toEqual([]);
  });

  it('recognises the page caps and leaves the narrow ones alone', () => {
    expect(PAGE_CAP.test('mx-auto max-w-6xl space-y-4')).toBe(true);
    expect(PAGE_CAP.test('max-w-7xl mx-auto')).toBe(true);
    expect(PAGE_CAP.test('max-w-5xl')).toBe(true);
    expect(PAGE_CAP.test('max-w-screen-xl')).toBe(true);
    expect(PAGE_CAP.test('max-w-4xl mx-auto')).toBe(false);
    expect(PAGE_CAP.test('max-w-2xl text-sm')).toBe(false);
    expect(PAGE_CAP.test('max-w-xs truncate')).toBe(false);
  });
});
