// @vitest-environment jsdom
//
// The two compatibility shims left behind when the shared components moved into
// components/ui/ (#1894), and the rule that keeps the move honest.
//
// Why a test and not just review: a shim that quietly grows a class string
// recreates the thing the move removed — two implementations of one button,
// kept in step by hand. The old import paths are what ~30 files and five tables
// still use, so "it compiles" has to be asserted, not assumed.
//
// components/ui/ is ALLOWLISTED by local/no-raw-palette (#1895) — it is one of
// the files whose job is to hold colour — so this stays the guard that keeps it
// token-only, one step stricter than the lint rule is anywhere else.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderWithProviders, screen, within } from '@ui/test-utils/renderWithProviders';
import * as shim from '@ui/components/contexts/ModalPrimitives';
import SortableHeader from '@ui/components/SortableHeader';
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
  it('found the components/ui folder, with the nine components in it', () => {
    // Without this the palette assertion below passes vacuously.
    const names = componentFiles().map(f => path.basename(f, '.jsx')).sort();
    expect(names).toEqual(['Badge', 'Button', 'Card', 'Chip', 'ErrorBox', 'Field', 'Modal', 'Notice', 'TableHeader']);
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

describe('components/contexts/ModalPrimitives — the shim', () => {
  it('still exports all six names from the old path', () => {
    for (const name of ['Modal', 'Field', 'ErrorBox', 'PrimaryButton', 'SecondaryButton', 'DangerButton']) {
      expect(typeof shim[name], name).toBe('function');
    }
  });

  it('holds no styling of its own — one implementation of a button, not two', () => {
    const src = code(path.join(srcRoot, 'components', 'contexts', 'ModalPrimitives.jsx'));
    expect(src).not.toMatch(/className/);
    expect(src.match(PALETTE_CLASS)).toBeNull();
  });

  it('renders each button name through the shared Button', () => {
    const { PrimaryButton, SecondaryButton, DangerButton } = shim;
    renderWithProviders(
      <>
        <PrimaryButton>Done</PrimaryButton>
        <SecondaryButton>Reset to default</SecondaryButton>
        <DangerButton ariaLabel="Delete Finance">Delete</DangerButton>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Done' })).toHaveClass('bg-primary', 'px-3', 'py-1');
    expect(screen.getByRole('button', { name: 'Reset to default' })).toHaveClass('bg-surface', 'border-border');
    // The delete button keeps its own small default, where Button's is md.
    expect(screen.getByRole('button', { name: 'Delete Finance' })).toHaveClass('text-danger', 'px-2', 'py-0.5');
  });
});

describe('components/SortableHeader — the shim', () => {
  it('is a one-line re-export with no styling left in it', () => {
    const src = code(path.join(srcRoot, 'components', 'SortableHeader.jsx'));
    expect(src).not.toMatch(/className/);
    expect(src).toMatch(/export \{ default \} from '@ui\/components\/ui\/TableHeader'/);
  });

  it('gives the five tables that import it the TableHeader', () => {
    renderWithProviders(
      <table><thead><tr>
        <SortableHeader label="Name" active dir="desc" onSort={() => {}} className="px-3" />
      </tr></thead></table>,
    );
    const header = screen.getByRole('columnheader', { name: 'Name' });
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(header).toHaveClass('px-3');
    expect(within(header).getByRole('button', { name: 'Name' })).toBeInTheDocument();
  });
});
