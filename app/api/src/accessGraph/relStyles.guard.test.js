// Guard: the UI draws every relation the API can return, and nothing else.
//
// The relation vocabulary is declared once, in ./edges.js (REL). The UI keeps a
// style per relation in app/ui/src/components/accessGraph/accessGraphPresentation.js
// (REL_STYLES) and cannot import the API, so this test reads that file and fails
// when its keys and REL disagree — a new relation added here without a style
// would otherwise draw as a grey "Related" line.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { REL_TYPES } from './edges.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const UI_FILE = path.resolve(here, '../../../ui/src/components/accessGraph/accessGraphPresentation.js');

function uiRelKeys() {
  const src = readFileSync(UI_FILE, 'utf8');
  const block = src.match(/export const REL_STYLES = \{([\s\S]*?)\n\};/);
  if (!block) throw new Error(`REL_STYLES not found in ${UI_FILE}`);
  return [...block[1].matchAll(/^\s+([A-Za-z]+):\s*\{/gm)].map(m => m[1]);
}

describe('access graph relation vocabulary', () => {
  it(`app/ui/src/components/accessGraph/accessGraphPresentation.js styles exactly the API's relations`, () => {
    expect(uiRelKeys().sort()).toEqual([...REL_TYPES].sort());
  });
});
