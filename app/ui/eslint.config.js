import { existsSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import sonarjs from 'eslint-plugin-sonarjs';
import noLowContrastText from './eslint-rules/no-low-contrast-text.js';
import noNativeDialogs from './eslint-rules/no-native-dialogs.js';
import noLegacyJargon from './eslint-rules/no-legacy-jargon.js';
import noHardcodedCrawlerMeta from './eslint-rules/no-hardcoded-crawler-meta.js';
import noRelativePackageImports from './eslint-rules/no-relative-package-imports.js';
import noDuplicateDarkColor from './eslint-rules/no-duplicate-dark-color.js';
import noRawPalette from './eslint-rules/no-raw-palette.js';
import noHandrolledControls from './eslint-rules/no-handrolled-controls.js';

// The files whose job IS to hold colour, so local/no-raw-palette does not apply
// to them: the shared component set, the token declarations themselves, and the
// style maps (`src/index.css` is listed for the record — ESLint lints no CSS).
const PALETTE_ALLOWLIST = [
  'src/components/ui/**',
  'src/index.css',
  'src/utils/colors.js',
  'src/utils/tierStyles.js',
  'src/utils/contextStyles.js',
  'src/utils/accessPackageStyles.js',
  'src/utils/pillStyles.js',
  'src/**/*.styles.js',
  'src/**/*Styles.js',
];

// The files local/no-handrolled-controls does not apply to, because they ARE
// the shared recipe it points at: components/ui/** renders the native elements
// itself, and components/inputs/** (Select, Combobox, ChevronDown) is the
// shared recipe for a native <select> / <input> (#2016).
const CONTROLS_ALLOWLIST = [
  'src/components/ui/**',
  'src/components/inputs/**',
];

// Existing debt is exempted from the two style rules by DERIVATION from their
// shrink-only ratchets' baselines — one source of truth for what is
// grandfathered, instead of a second hand-kept list here. The ratchet
// (tools/palette/ratchet.py, tools/palette/controls_ratchet.py) owns every file
// in it; when one shrinks to 0 it leaves the baseline and the rule takes over
// automatically. New and already-clean files are guarded from day one. Entries
// outside app/ui/ are the crawler wizards, which ESLint does not reach at all.
const UI_PREFIX = 'app/ui/';
const ciDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.ci');

/**
 * The app/ui files a ratchet baseline grandfathers, as paths relative to this
 * package. A missing baseline file reads as "nothing grandfathered" rather than
 * throwing: this config is also loaded by the complexity ratchet's `--rule`
 * injection, where a crash would break an unrelated gate.
 */
function ratchetDebt(baseline) {
  const path = join(ciDir, baseline);
  if (!existsSync(path)) return [];
  return Object.keys(JSON.parse(readFileSync(path, 'utf8')).files ?? {})
    .filter(p => p.startsWith(UI_PREFIX))
    .map(p => p.slice(UI_PREFIX.length));
}

const paletteDebt = ratchetDebt('ui-palette-baseline.json');
const controlsDebt = ratchetDebt('ui-controls-baseline.json');

export default [
  { ignores: ['dist', 'playwright-report', 'test-results', 'coverage'] },
  // ESLint's own correctness rules (no-undef, no-dupe-keys, no-unused-vars, ...),
  // off until review item A3. app/api/eslint.config.js uses the same set and options.
  js.configs.recommended,
  {
    rules: {
      // A leading underscore marks a value that is unused on purpose (a positional
      // argument an interface requires, a destructured field being dropped), and
      // `{ secret, ...rest }` is how a field is omitted. Everything else unused fails.
      'no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
        caughtErrors: 'all',
        ignoreRestSiblings: true,
      }],
    },
  },
  {
    // Register the sonarjs plugin WITHOUT enabling any of its rules, so the
    // `sonarjs/cognitive-complexity` rule id resolves when the complexity
    // ratchet injects it via `--rule` (tools/complexity/ratchet.py measure_js).
    // Deliberately not `sonarjs.configs.recommended` — that would enable a raft
    // of rules and fail `npm run lint`. Same treatment as the core `complexity`
    // (cyclomatic) rule: measured by the ratchet, never enforced in the lint job.
    plugins: { sonarjs },
  },
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      'local': {
        rules: {
          'no-low-contrast-text': noLowContrastText,
          'no-native-dialogs': noNativeDialogs,
          'no-legacy-jargon': noLegacyJargon,
          'no-hardcoded-crawler-meta': noHardcodedCrawlerMeta,
          'no-relative-package-imports': noRelativePackageImports,
          'no-duplicate-dark-color': noDuplicateDarkColor,
          'no-raw-palette': noRawPalette,
          'no-handrolled-controls': noHandrolledControls,
        },
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'local/no-low-contrast-text': 'error',
      // Flags two plain dark: utilities setting the same color property (the
      // audit's C1/C2/M6 class — the later one silently wins). The missing-hover
      // backlog (`hover:text-X dark:text-Y`) is now cleaned up, so this is an error.
      'local/no-duplicate-dark-color': 'error',
      'local/no-native-dialogs': 'error',
      'local/no-legacy-jargon': 'error',
      'local/no-hardcoded-crawler-meta': 'error',
      // React Compiler strict rule — enforced as an error now that every UI
      // data-fetching/effect site is set-state-in-effect-clean (see #417). New
      // violations must be fixed (e.g. a .then() chain, a reducer-backed state,
      // or a render-time "adjust state on prop change") rather than reintroduced.
      'react-hooks/set-state-in-effect': 'error',
      // Also clean (0 violations), so enforce it too — together these are the
      // React Compiler-aware lint rules. Reading/writing ref.current during
      // render must move into an effect or event handler.
      'react-hooks/refs': 'error',
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  {
    // Enforce '@ui/' path aliases in src/ — relative traversal ('../X') is a
    // fragile import style that breaks when files move. See app/ui/CLAUDE.md.
    // Test files are exempt: they may import ESLint rules from outside src/.
    files: ['src/**/*.{js,jsx}'],
    ignores: ['src/**/*.test.{js,jsx}', 'src/__tests__/**'],
    rules: { 'local/no-relative-package-imports': 'error' },
  },
  {
    // Colours and sizes come from the design tokens in src/index.css, not from a
    // raw Tailwind palette tier or a one-off arbitrary value (#1895). Scoped to
    // src/: the crawler wizards under tools/crawlers/ are outside this base path
    // and are enforced by tools/palette/ratchet.py, which covers both trees.
    // Tests and fixtures legitimately contain palette classes as assertions.
    files: ['src/**/*.{js,jsx}'],
    ignores: [
      'src/**/*.test.{js,jsx}',
      'src/__tests__/**',
      'src/test-utils/**',
      ...PALETTE_ALLOWLIST,
      ...paletteDebt,
    ],
    rules: { 'local/no-raw-palette': 'error' },
  },
  {
    // A button, a field, a checkbox or a radio comes from the shared set in
    // components/ui/ (or its buttonClass() / inputClass() recipe), not from a
    // native element styled by hand (#2016). Scoped to src/ for the same reason
    // as the rule above: the crawler wizards are outside this base path and are
    // enforced by tools/palette/controls_ratchet.py, which covers both trees.
    files: ['src/**/*.{js,jsx}'],
    ignores: [
      'src/**/*.test.{js,jsx}',
      'src/__tests__/**',
      'src/test-utils/**',
      ...CONTROLS_ALLOWLIST,
      ...controlsDebt,
    ],
    rules: { 'local/no-handrolled-controls': 'error' },
  },
  {
    // The jargon rule definition, tests, and e2e specs legitimately contain the
    // banned terms (as patterns / assertions / test names) — don't flag them.
    files: ['eslint-rules/**', '**/*.test.{js,jsx}', 'e2e/**'],
    rules: { 'local/no-legacy-jargon': 'off' },
  },
  {
    // Playwright E2E tests, the unit tests (Vitest runs them in Node, jsdom or
    // not) and the build/test configs all run in Node.js, not the browser.
    files: ['e2e/**/*.{js,ts}', '**/*.test.{js,jsx}', '*.config.js', 'vitest.stryker*.js'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    // CI helper scripts run in Node and hand functions to a Playwright page,
    // so both sets of globals appear in them.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
];
