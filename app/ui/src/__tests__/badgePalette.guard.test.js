// Guard for the categorical palette (#1904) and the four `utils/` style maps
// that paint from it — `tierStyles.js`, `contextStyles.js`,
// `accessPackageStyles.js`, `pillStyles.js`.
//
// Why a test and not review: a class string is only text until Tailwind
// resolves it. `bg-tier-critcal-soft` compiles to nothing at all — the badge
// loses its fill, in one theme or both, and no build step says a word. The two
// halves of the wiring are therefore asserted against each other:
//
//   • every colour class in the maps names a token that `src/index.css`
//     declares (the typo above fails here);
//   • every token the palette declares is used by a map (a renamed entry can't
//     leave an orphan behind, which is the other half of the same typo);
//   • no raw Tailwind palette class is left in any of the four — the files are
//     allowlisted by local/no-raw-palette (their job is to hold colour), so
//     without this nothing stops one coming back. They left
//     `.ci/ui-palette-baseline.json` in this PR; this keeps them out.
//
// The dark-mode half ("every light class has its dark companion") stays beside
// each map, in contextStyles.test.js / tierStyles.test.js / pillStyles.test.js.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { catTokens, paletteTokens, themeBlock, tokenNames } from '../../e2e/designTokens.js';
import { COLOUR_PREFIXES, findViolations, baseUtility } from '../../eslint-rules/no-raw-palette.js';
import * as tierStyles from '@ui/utils/tierStyles';
import * as contextStyles from '@ui/utils/contextStyles';
import * as accessPackageStyles from '@ui/utils/accessPackageStyles';
import * as pillStyles from '@ui/utils/pillStyles';

const utilsDir = path.resolve(fileURLToPath(import.meta.url), '../..', 'utils');

/** The maps this slice moved onto the palette. */
const MAPS = ['tierStyles.js', 'contextStyles.js', 'accessPackageStyles.js', 'pillStyles.js'];

const source = (file) => readFileSync(path.join(utilsDir, file), 'utf8');

// Comments name the palette steps a colour replaced (`/* red-100 */`), which is
// documentation, not styling — the same exclusion uiComponentShims.test.jsx makes.
const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .filter(line => !line.trim().startsWith('//'))
  .join('\n');

/** Every single-quoted string literal in a file. */
const literals = (src) => [...stripComments(src).matchAll(/'([^'\n]*)'/g)].map(m => m[1]);

const COLOUR_UTILITY = new RegExp(`^(?:${COLOUR_PREFIXES.join('|')})-(.+)$`);

/**
 * The token every colour-bearing class in a string refers to: variants
 * (`dark:`, `hover:`) and the `/40` opacity tail removed, the utility prefix
 * stripped. A class that carries no colour (`px-2`, `ring-1`, `rounded`) and a
 * palette/SVG value that is not a utility at all are skipped.
 */
function colourTokens(classString) {
  return classString.split(/\s+/).filter(Boolean).flatMap((token) => {
    const utility = baseUtility(token).replace(/\/(?:\d{1,3}|\[[^\]]*\])$/, '');
    const m = COLOUR_UTILITY.exec(utility);
    // `ring-1` / `border-2` set a width, not a colour.
    return m && !/^\d/.test(m[1]) ? [m[1]] : [];
  });
}

/** Tokens the maps reference, by name, across all four files. */
function referencedTokens() {
  const used = new Set();
  for (const file of MAPS) {
    for (const literal of literals(source(file))) {
      // Only class strings: an icon path or a label carries no utilities.
      if (!/(^|\s)(?:dark:)?(?:hover:)?(?:bg|text|border|ring)-/.test(literal)) continue;
      for (const token of colourTokens(literal)) used.add(token);
    }
  }
  return used;
}

// The exported shape of all four maps, frozen. Retokenizing changed the class
// strings and NOTHING else: ~60 files read these members straight into a
// className, so a renamed or dropped key is a badge that silently loses a
// colour in a file this PR never touched. Written out rather than snapshotted
// to a file, so a diff here is a decision in the review, not an `-u` away.
const SHAPE = {
  'utils/tierStyles.js': {
    module: tierStyles,
    // The dark* members and the unused tierBoxStyle went when the tier tokens
    // became theme-aware: one class per member now covers both themes.
    exports: ['TIER_BAR_COLORS', 'TIER_STYLES', 'tierBarColor', 'tierClass'],
    maps: {
      TIER_STYLES: {
        keys: ['Critical', 'High', 'Medium', 'Low', 'Minimal', 'None'],
        members: ['bg', 'text', 'border', 'dot', 'avatar'],
      },
      TIER_BAR_COLORS: { keys: ['Critical', 'High', 'Medium', 'Low', 'Minimal', 'None'] },
    },
  },
  'utils/contextStyles.js': {
    module: contextStyles,
    exports: ['CATEGORY_META', 'CATEGORY_ORDER', 'MEMBER_KINDS', 'MEMBER_KIND_LOOK',
      'TARGET_TYPE_META', 'VARIANT_META', 'categoryMeta', 'contextSubtitle', 'contextTypeLabel',
      'editedMeta', 'groupedByOf', 'memberKindLabel', 'memberKindLook', 'memberKindNoun',
      'ruleSourcePhrase', 'sourceDescription', 'targetTypeMeta', 'variantMeta'],
    maps: {
      VARIANT_META: {
        keys: ['synced', 'generated', 'manual'],
        members: ['label', 'borderClass', 'dotClass', 'textClass'],
      },
      TARGET_TYPE_META: {
        keys: ['Identity', 'Resource', 'Principal', 'System'],
        members: ['label', 'badgeClass'],
      },
      CATEGORY_META: {
        keys: ['OrganizationalUnit', 'LogicalApplication', 'Tag', 'Segment', 'Catalog'],
        members: ['label', 'groupLabel', 'description', 'badgeClass'],
      },
      MEMBER_KIND_LOOK: {
        keys: ['Identity', 'Principal', 'Resource'],
        members: ['icon', 'chip', 'text'],
      },
    },
  },
  'utils/accessPackageStyles.js': {
    module: accessPackageStyles,
    exports: ['AP_ROLE_BADGE_DIRECT', 'AP_ROLE_BADGE_ELIGIBLE', 'ASSIGNMENT_TYPE_STYLES',
      'COMPLIANCE_STYLES', 'getApRoleBadge'],
    maps: {
      ASSIGNMENT_TYPE_STYLES: {
        keys: ['Auto-assigned', 'Request-based', 'Request-based with auto-removal', 'Both'],
      },
      COMPLIANCE_STYLES: { keys: ['Compliant', 'In Progress', 'Missed', 'Reviewed Late'] },
    },
  },
  'utils/pillStyles.js': { module: pillStyles, exports: ['pillClass'], maps: {} },
};

describe('the badge maps keep their exported shape', () => {
  it.each(Object.entries(SHAPE))('%s exports exactly what its consumers import', (_file, spec) => {
    expect(Object.keys(spec.module).sort()).toEqual([...spec.exports].sort());
  });

  it.each(Object.entries(SHAPE))('%s keeps every map key and member key', (_file, spec) => {
    for (const [name, shape] of Object.entries(spec.maps)) {
      const map = spec.module[name];
      expect(Object.keys(map), `${name} keys`).toEqual(shape.keys);
      if (!shape.members) continue;
      for (const key of shape.keys) {
        expect(Object.keys(map[key]).sort(), `${name}.${key} members`).toEqual([...shape.members].sort());
      }
    }
  });

  it('keeps the fallbacks the maps hand out for an unknown value', () => {
    // A missing value still has to name itself: the badge says "Unknown"
    // rather than rendering an empty pill.
    expect(contextStyles.variantMeta(undefined).label).toBe('Unknown');
    expect(contextStyles.targetTypeMeta(null).label).toBe('Unknown');
    expect(contextStyles.variantMeta('Imported').label).toBe('Imported');

    // Shape, not colour: a caller reads the same members off a fallback as off
    // a real entry, which is the only reason the fallbacks can be applied raw.
    expect(Object.keys(contextStyles.variantMeta('nope')).sort())
      .toEqual(Object.keys(contextStyles.VARIANT_META.synced).sort());
    expect(Object.keys(contextStyles.targetTypeMeta(null)).sort())
      .toEqual(Object.keys(contextStyles.TARGET_TYPE_META.Identity).sort());
    expect(Object.keys(contextStyles.categoryMeta('nope')).sort())
      .toEqual(Object.keys(contextStyles.CATEGORY_META.Tag).sort());
    expect(Object.keys(contextStyles.memberKindLook('nope')).sort())
      .toEqual(Object.keys(contextStyles.MEMBER_KIND_LOOK.Resource).sort());
  });
});

describe('the badge maps paint from the categorical palette', () => {
  it('reads the four maps and a non-empty palette', () => {
    // Without this every assertion below could pass on an empty set.
    expect(MAPS.every(file => source(file).length > 0)).toBe(true);
    expect(Object.keys(paletteTokens()).length).toBeGreaterThan(50);
    expect(referencedTokens().size).toBeGreaterThan(50);
  });

  it('names only tokens that index.css declares', () => {
    const declared = new Set([...Object.keys(paletteTokens()), ...tokenNames()]);
    const undeclared = [...referencedTokens()].filter(name => !declared.has(name));
    expect(
      undeclared.sort(),
      'a colour class naming a token index.css does not declare compiles to nothing — '
      + 'the badge simply loses that colour. Declare it in the categorical palette, or fix the name.',
    ).toEqual([]);
  });

  it('leaves no palette token unused', () => {
    const used = referencedTokens();
    const orphans = Object.keys(paletteTokens()).filter(name => !used.has(name));
    expect(
      orphans.sort(),
      'every entry of the categorical palette exists for one of the badge maps; '
      + 'an unused one is a renamed or mistyped class string, or a colour nothing paints any more.',
    ).toEqual([]);
  });

  it('keeps every raw Tailwind palette class out of them', () => {
    const offenders = MAPS.flatMap(file => (
      findViolations(stripComments(source(file)).replace(/\n/g, ' ')).map(cls => `${file}: ${cls}`)
    ));
    expect(
      offenders,
      'these four left .ci/ui-palette-baseline.json in #1904. local/no-raw-palette allowlists them '
      + '(their job is to hold colour), so this assertion is what keeps a palette tier from coming back.',
    ).toEqual([]);
  });
});

describe('the categorical palette follows the theme', () => {
  it('declares every theme-aware entry in both themes', () => {
    const light = catTokens('light');
    const dark = catTokens('dark');
    const exposed = Object.values(themeBlock())
      .map(v => /^var\(\s*--cat-([\w-]+)\s*\)$/.exec(v)?.[1]).filter(Boolean);
    expect(exposed.length).toBeGreaterThan(50);
    expect(exposed.filter(n => !(n in light)), 'missing a light step in :root').toEqual([]);
    expect(exposed.filter(n => !(n in dark)), 'missing a dark step in .dark').toEqual([]);
  });

  it('leaves the maps without a dark: variant', () => {
    const offenders = MAPS.flatMap(file => (
      [...stripComments(source(file)).matchAll(/\bdark:[\w:/-]+/g)].map(m => `${file}: ${m[0]}`)
    ));
    expect(
      offenders,
      'a badge token re-points itself under .dark (index.css), so a dark: twin in a map is '
      + 'either redundant or a colour that bypasses the palette.',
    ).toEqual([]);
  });
});
