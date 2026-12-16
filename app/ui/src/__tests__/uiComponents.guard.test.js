// Guards the two promises the shared component library makes (#1894, slice 2
// of #1882):
//
//   1. Everything in components/ui/ is painted from the design tokens — not one
//      numbered Tailwind palette class (`bg-gray-800`, `text-red-700`, …). A
//      palette class here would reintroduce exactly the per-component colour
//      the library exists to remove, and it would only follow the theme if
//      someone remembered a `dark:` twin. The lint rule that extends this to
//      every screen lands in slice 3 (#1895); until then this is the gate over
//      the library itself.
//   2. The shims — contexts/ModalPrimitives.jsx and components/SortableHeader.jsx
//      — hold no implementation: no class string of their own, so there is
//      never a second recipe drifting beside the component's.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const srcRoot = path.resolve(fileURLToPath(import.meta.url), '../..');
const uiDir = path.join(srcRoot, 'components', 'ui');

// `bg-gray-800`, `text-red-700`, `dark:border-blue-300/30`, `hover:bg-amber-50`
// — any utility carrying one of Tailwind's numbered palette colours. `white`,
// `black` and `transparent` are not numbered and are not tokens either (the
// modal scrim is black at an opacity, the primary button's label is white);
// they stay allowed deliberately.
const PALETTE_CLASS = /\b(?:[a-z-]+:)*(?:bg|text|border|ring|divide|from|to|via|outline|decoration|shadow|fill|stroke|placeholder|accent|caret)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g;

function jsxFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isFile() && e.name.endsWith('.jsx') && !e.name.includes('.test.'))
    .map(e => path.join(dir, e.name));
}

describe('components/ui — tokens only', () => {
  const files = jsxFiles(uiDir);

  it('holds the seven shared components', () => {
    expect(files.map(f => path.basename(f, '.jsx')).sort()).toEqual(
      ['Badge', 'Button', 'Card', 'ErrorBox', 'Field', 'Modal', 'TableHeader'],
    );
  });

  it.each(jsxFiles(uiDir).map(f => [path.basename(f), f]))(
    '%s uses no raw Tailwind palette class',
    (_name, file) => {
      const found = readFileSync(file, 'utf8').match(PALETTE_CLASS) || [];
      expect(found, 'Use a design token from index.css instead').toEqual([]);
    },
  );
});

describe('the shims hold no implementation', () => {
  const shims = [
    path.join(srcRoot, 'components', 'contexts', 'ModalPrimitives.jsx'),
    path.join(srcRoot, 'components', 'SortableHeader.jsx'),
  ];

  it.each(shims.map(f => [path.relative(srcRoot, f), f]))('%s contains no className', (_name, file) => {
    const source = readFileSync(file, 'utf8');
    expect(source.includes('className'), 'A shim re-exports and adapts props — styling lives in components/ui/').toBe(false);
  });
});
