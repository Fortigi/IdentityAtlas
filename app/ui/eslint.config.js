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
import noOffPaletteAction from './eslint-rules/no-off-palette-action.js';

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
          'no-off-palette-action': noOffPaletteAction,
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
      // Action buttons are blue (Style Guide § 1): flags a solid indigo / green /
      // emerald / … fill under white text. tools/crawlers is outside this base
      // path, so a vitest guard runs the same check over the crawler wizards.
      'local/no-off-palette-action': 'error',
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
    // The jargon rule definition, tests, and e2e specs legitimately contain the
    // banned terms (as patterns / assertions / test names) — don't flag them.
    files: ['eslint-rules/**', '**/*.test.{js,jsx}', 'e2e/**'],
    rules: { 'local/no-legacy-jargon': 'off', 'local/no-off-palette-action': 'off' },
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
