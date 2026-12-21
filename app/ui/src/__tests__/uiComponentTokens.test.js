// The rule that keeps the shared component set honest: every colour in
// components/ui/ comes from the design tokens in index.css.
//
// components/ui/ is ALLOWLISTED by local/no-raw-palette (#1895) — it is one of
// the files whose job is to hold colour — so this is the guard that keeps it
// token-only, one step stricter than the lint rule is anywhere else.
//
// It also used to assert that the two compatibility shims the move left behind
// (contexts/ModalPrimitives.jsx, SortableHeader.jsx) still re-exported the
// components and held no styling of their own. #1904 migrated the last
// importers and deleted both, so there is nothing left to keep honest there —
// what the shims proxied is asserted where the components live: Modal by
// Modal.mount.test.jsx and Modal.focus.mount.test.jsx, the three button names
// by Button.mount.test.jsx and Button.danger.mount.test.jsx, the sortable
// header by TableHeader.mount.test.jsx.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { COLOUR_PREFIXES, PALETTE_HUES, PALETTE_SHADES } from '../../eslint-rules/no-raw-palette.js';

const srcRoot = path.resolve(fileURLToPath(import.meta.url), '../..');
const uiDir = path.join(srcRoot, 'components', 'ui');

// A Tailwind palette utility: a colour utility plus a named palette plus a tier
// (`bg-gray-50`, `dark:text-red-300`). The vocabulary comes from the lint rule
// so there is one list of hues and prefixes in the repo, not two. `text-white`
// and `bg-black/40` are not palette tiers and stay allowed here — they carry no
// theme of their own, and Button/Modal use them deliberately.
const PALETTE_CLASS = new RegExp(
  `\\b(?:${COLOUR_PREFIXES.join('|')})-(?:${PALETTE_HUES.join('|')})-(?:${PALETTE_SHADES.join('|')})\\b`,
  'g',
);

// Comments are documentation, not styling: each component names the recipe it
// replaces, and that recipe is written in palette classes on purpose.
const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .filter(line => !line.trim().startsWith('//'))
  .join('\n');

const source = (file) => readFileSync(file, 'utf8');
const code = (file) => stripComments(source(file));
// Every source file in the folder, and the components among them (one
// component per .jsx; buttonStyles.js is the class recipe Button reads).
const uiFiles = () => readdirSync(uiDir)
  .filter(f => /\.jsx?$/.test(f) && !/\.test\./.test(f))
  .map(f => path.join(uiDir, f));
const componentFiles = () => uiFiles().filter(f => f.endsWith('.jsx'));

describe('the shared UI components are built on the tokens', () => {
  it('found the components/ui folder, with the twelve components in it', () => {
    // Without this the palette assertion below passes vacuously. Checkbox and
    // Radio joined the set with the controls gate (#2016): the rule points a
    // hand-skinned `<input type="checkbox">` at them, so they have to exist.
    // ToggleControl is the label-wraps-the-native-input markup those two share
    // — not a control a call site reaches for, but a .jsx in the folder, so it
    // is painted from the tokens under the same rule.
    const names = componentFiles().map(f => path.basename(f, '.jsx')).sort();
    expect(names).toEqual([
      'Badge', 'Button', 'Card', 'Checkbox', 'Chip', 'ErrorBox', 'Field', 'Modal', 'Notice',
      'Radio', 'TableHeader', 'ToggleControl',
    ]);
  });

  it('uses no raw Tailwind palette class', () => {
    const offenders = uiFiles().flatMap(file => (
      (code(file).match(PALETTE_CLASS) || []).map(c => `${path.basename(file)}: ${c}`)
    ));
    expect(
      offenders,
      'components/ui/ is painted from the design tokens in index.css — change the colour there, '
      + 'not here. A palette tier in a shared component is how both themes drift apart again.',
    ).toEqual([]);
  });
});
