// Guard for the categorical palette (#1904, #1906) and every file that paints
// from it — the four `utils/` style maps (`tierStyles.js`, `contextStyles.js`,
// `accessPackageStyles.js`, `pillStyles.js`) plus the files slice 5 retokenized
// when the raw-palette baseline went to zero.
//
// Why a test and not review: a class string is only text until Tailwind
// resolves it. `bg-tier-critcal-soft` compiles to nothing at all — the badge
// loses its fill, in one theme or both, and no build step says a word. The two
// halves of the wiring are therefore asserted against each other:
//
//   • every colour class in those files names a token that `src/index.css`
//     declares (the typo above fails here);
//   • every token the palette declares is painted by one of them (a renamed
//     entry can't leave an orphan behind, the other half of the same typo);
//   • no raw Tailwind palette class is left in any of them, and no `dark:`
//     twin either — several are allowlisted by local/no-raw-palette (their job
//     is to hold colour) and all of them left `.ci/ui-palette-baseline.json`,
//     so without this nothing stops a palette tier coming back.
//
// The dark-mode half ("every light class has its dark companion") stays beside
// each map, in contextStyles.test.js / tierStyles.test.js / pillStyles.test.js.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  catTokens, paletteTokens, themeBlock, tokenNames, themedColours, unthemedColours,
} from '../../e2e/designTokens.js';
import { findViolations } from '../../eslint-rules/no-raw-palette.js';
import * as tierStyles from '@ui/utils/tierStyles';
import * as contextStyles from '@ui/utils/contextStyles';
import * as accessPackageStyles from '@ui/utils/accessPackageStyles';
import * as pillStyles from '@ui/utils/pillStyles';

const srcDir = path.resolve(fileURLToPath(import.meta.url), '../..');

/** The maps #1904 moved onto the palette, which also have their shape frozen below. */
const MAPS = ['utils/tierStyles.js', 'utils/contextStyles.js',
  'utils/accessPackageStyles.js', 'utils/pillStyles.js'];

/**
 * The files #1906 moved onto the palette to empty the raw-palette baseline.
 * They are not style maps — a page, a timeline, a matrix — but they name the
 * same tokens, so they are held to the same two rules. Keeping them in one
 * list here is what makes the orphan check below meaningful: a token exists
 * because something paints with it, wherever that something lives.
 */
const RETOKENIZED = [
  'App.helpers.js',
  'utils/principalTypeStyles.js',
  'utils/claimKindStyles.js',
  'components/ResourceDetailPage.constants.js',
  'components/RecentChangesSection.helpers.jsx',
  'components/SnapshotDiffView.jsx',
  'components/SyncLogPage.jsx',
  'components/RollupMatrixView.jsx',
  'components/RotatedMatrixView.jsx',
  'components/EntityTimeline.jsx',
  'components/accessGraph/accessGraphPresentation.js',
  'components/accessGraph/HoldingsList.jsx',
  'components/ui/overlayStyles.js',
];

/** Every file that paints from the categorical palette. */
const PAINTERS = [...MAPS, ...RETOKENIZED];

const source = (file) => readFileSync(path.join(srcDir, file), 'utf8');

// Comments name the palette steps a colour replaced (`/* red-100 */`), which is
// documentation, not styling — the same exclusion uiComponentShims.test.jsx makes.
const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .filter(line => !line.trim().startsWith('//'))
  .join('\n');

/**
 * Every quoted string literal in a file — a `className` value, a class-string
 * constant or a style-map entry. Double quotes and backticks are included
 * because the retokenized files are components, where the class string most
 * often sits in `className="…"` rather than in a map.
 */
const literals = (src) => [...stripComments(src).matchAll(/(['"`])([^'"`\n]*)\1/g)].map(m => m[2]);

/** Only class strings: an icon path, a URL or a label carries no utilities. */
const looksLikeClasses = (literal) =>
  /(^|\s)(?:dark:|hover:|group-hover:|focus:|focus-visible:)*(?:bg|text|border|ring|divide|decoration)-/.test(literal);

/** The declared palette / theme tokens `files` paint with, by name. */
function referencedTokens(files = PAINTERS) {
  const used = new Set();
  for (const file of files) {
    for (const literal of literals(source(file)).filter(looksLikeClasses)) {
      for (const token of themedColours(literal)) used.add(token);
    }
  }
  return used;
}

/** `file: class` for every colour class in `files` that names no declared token. */
function undeclaredColours(files = PAINTERS) {
  return files.flatMap(file => literals(source(file)).filter(looksLikeClasses)
    .flatMap(literal => unthemedColours(literal).map(cls => `${file}: ${cls}`)));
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
    exports: ['CATEGORY_ICON_PATHS', 'CATEGORY_META', 'CATEGORY_ORDER', 'MEMBER_KINDS', 'MEMBER_KIND_LOOK', 'OTHER_ICON_NAME',
      'TARGET_TYPE_META', 'VARIANT_META', 'categoryIconName', 'categoryMeta', 'contextSubtitle', 'contextTypeLabel',
      'editedMeta', 'groupedByOf', 'memberKindLabel', 'memberKindLook', 'memberKindNoun',
      'ruleSourcePhrase', 'sourceDescription', 'targetTypeMeta', 'variantMeta'],
    maps: {
      VARIANT_META: {
        keys: ['synced', 'generated', 'manual'],
        members: ['label', 'borderClass', 'dotClass', 'textClass'],
      },
      TARGET_TYPE_META: {
        keys: ['Identity', 'Resource', 'Principal'],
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

describe('the four shape-frozen badge maps keep their exported shape', () => {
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

describe('every painter paints from the categorical palette', () => {
  it('reads all the painters and a non-empty palette', () => {
    // Without this every assertion below could pass on an empty set.
    expect(PAINTERS.every(file => source(file).length > 0)).toBe(true);
    expect(PAINTERS.length).toBeGreaterThan(15);
    expect(Object.keys(paletteTokens()).length).toBeGreaterThan(200);
    expect(referencedTokens().size).toBeGreaterThan(200);
    // Each half of the list must contribute, or dropping one would go unnoticed.
    expect(referencedTokens(MAPS).size).toBeGreaterThan(50);
    expect(referencedTokens(RETOKENIZED).size).toBeGreaterThan(100);
  });

  it('names only tokens that index.css declares', () => {
    const declared = new Set([...Object.keys(paletteTokens()), ...tokenNames()]);
    const undeclared = [...referencedTokens()].filter(name => !declared.has(name));
    expect(
      undeclared.sort(),
      'a colour class naming a token index.css does not declare compiles to nothing — '
      + 'the badge simply loses that colour. Declare it in the categorical palette, or fix the name.',
    ).toEqual([]);
    // The same claim from the other side: not one colour class in the painters
    // resolves to nothing. `referencedTokens` only collects names that ARE
    // declared, so on its own it could not see a typo at all.
    expect(
      undeclaredColours().sort(),
      'every colour class in these files must name a token index.css declares.',
    ).toEqual([]);
  });

  it('leaves no palette token unused', () => {
    const used = referencedTokens();
    const orphans = Object.keys(paletteTokens()).filter(name => !used.has(name));
    expect(
      orphans.sort(),
      'every entry of the categorical palette exists for something that paints with it; '
      + 'an unused one is a renamed or mistyped class string, or a colour nothing paints any more.',
    ).toEqual([]);
  });

  it('keeps every raw Tailwind palette class out of them', () => {
    const offenders = PAINTERS.flatMap(file => (
      findViolations(stripComments(source(file)).replace(/\n/g, ' ')).map(cls => `${file}: ${cls}`)
    ));
    expect(
      offenders,
      'these files left .ci/ui-palette-baseline.json in #1904 / #1906, which is now empty. '
      + 'Several are allowlisted by local/no-raw-palette (their job is to hold colour), so this '
      + 'assertion is what keeps a palette tier from coming back.',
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

  it('leaves the painters without a dark: variant', () => {
    const offenders = PAINTERS.flatMap(file => (
      [...stripComments(source(file)).matchAll(/\bdark:[\w:/-]+/g)].map(m => `${file}: ${m[0]}`)
    ));
    expect(
      offenders,
      'a badge token re-points itself under .dark (index.css), so a dark: twin in one of these '
      + 'is either redundant or a colour that bypasses the palette.',
    ).toEqual([]);
  });
});
