// Unit tests for the design-system ESLint rules (the "CI test" half of the
// UI Style Guide). Uses ESLint's Linter API so they run under vitest without
// the RuleTester test-framework coupling.
import { describe, it, expect } from 'vitest';
import { Linter } from 'eslint';
import noNativeDialogs from '../../eslint-rules/no-native-dialogs.js';
import noLegacyJargon from '../../eslint-rules/no-legacy-jargon.js';
import noOffPaletteAction, { findOffPaletteFills } from '../../eslint-rules/no-off-palette-action.js';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const linter = new Linter();
function lint(code, name, rule) {
  return linter.verify(code, {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { local: { rules: { [name]: rule } } },
    rules: { [`local/${name}`]: 'error' },
  });
}

describe('no-native-dialogs', () => {
  it('flags confirm/alert/prompt (bare and window.*/globalThis.*)', () => {
    expect(lint("confirm('x')", 'no-native-dialogs', noNativeDialogs)).toHaveLength(1);
    expect(lint("window.alert('x')", 'no-native-dialogs', noNativeDialogs)).toHaveLength(1);
    expect(lint("globalThis.prompt('x')", 'no-native-dialogs', noNativeDialogs)).toHaveLength(1);
  });
  it('allows unrelated calls', () => {
    expect(lint("toast('x'); doConfirmThing();", 'no-native-dialogs', noNativeDialogs)).toHaveLength(0);
  });
});

describe('no-legacy-jargon', () => {
  it('flags banned terms in user-facing strings', () => {
    expect(lint("const s = 'Business Roles (SOLL)';", 'no-legacy-jargon', noLegacyJargon)).toHaveLength(1);
    expect(lint("const s = 'Run Start-FGSync now';", 'no-legacy-jargon', noLegacyJargon)).toHaveLength(1);
    expect(lint("const s = 'Contexts (Org Units)';", 'no-legacy-jargon', noLegacyJargon)).toHaveLength(1);
  });
  it('ignores clean strings', () => {
    expect(lint("const s = 'Governed via Business Roles';", 'no-legacy-jargon', noLegacyJargon)).toHaveLength(0);
  });
});

function walkJsx(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== 'node_modules' && !entry.name.startsWith('.')) walkJsx(full, files);
    else if (entry.isFile() && /\.jsx$/.test(entry.name) && !entry.name.includes('.test.')) files.push(full);
  }
  return files;
}

describe('no-off-palette-action', () => {
  const rule = (code) => lint(code, 'no-off-palette-action', noOffPaletteAction);

  it('flags an indigo, green or emerald fill under white text, in a constant or a className', () => {
    expect(rule("const NEXT = 'px-4 py-2 bg-indigo-600 text-white hover:bg-indigo-700';")).toHaveLength(1);
    expect(rule("const SAVE = 'text-white bg-green-600 hover:bg-green-700';")).toHaveLength(1);
    expect(rule('const b = <button className="bg-emerald-600 text-white">Go</button>;')).toHaveLength(1);
    expect(rule('const t = `${BTN} bg-teal-700 text-white`;')).toHaveLength(1);
  });

  it('names the offending fill in the message', () => {
    const [msg] = rule("const NEXT = 'bg-indigo-600 text-white';");
    expect(msg.message).toContain('"bg-indigo-600"');
    expect(msg.message).toContain('bg-blue-600');
  });

  it('leaves the blue primary, danger red, status tints and variant-only fills alone', () => {
    expect(rule("const P = 'bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600';")).toHaveLength(0);
    expect(rule("const D = 'bg-red-600 text-white hover:bg-red-700';")).toHaveLength(0);
    // a success badge: soft fill, coloured text, no white
    expect(rule("const OK = 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300';")).toHaveLength(0);
    // a status dot: a solid fill without text
    expect(rule("const DOT = 'w-2 h-2 rounded-full bg-green-500';")).toHaveLength(0);
    // a 400 tint is not a solid action fill; dark:/hover: variants do not decide the colour
    expect(rule("const X = 'bg-green-400 text-white dark:bg-indigo-700 hover:bg-emerald-600';")).toHaveLength(0);
  });

  it('only counts plain text-white, not a variant of it', () => {
    expect(rule("const X = 'bg-indigo-600 dark:text-white';")).toHaveLength(0);
  });

  it('finds the fills directly through findOffPaletteFills', () => {
    expect(findOffPaletteFills('bg-violet-600 bg-blue-600 text-white bg-purple-800')).toEqual(['bg-violet-600', 'bg-purple-800']);
    expect(findOffPaletteFills('bg-indigo-600 text-gray-900')).toEqual([]);
    expect(findOffPaletteFills('')).toEqual([]);
  });

  // tools/crawlers/ is outside app/ui's ESLint base path, which is why the
  // LDAP / SharePoint / file share wizards could ship indigo and green action
  // buttons unnoticed. Run the same finder over every crawler UI file.
  it('no crawler wizard paints an action button off the palette', () => {
    const crawlerRoot = path.resolve(fileURLToPath(import.meta.url), '../../../../../tools/crawlers');
    const files = walkJsx(crawlerRoot);
    expect(files.length).toBeGreaterThan(10);
    const violations = [];
    for (const file of files) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        for (const str of line.match(/(['"`])(?:(?!\1).)*\1/g) || []) {
          for (const cls of findOffPaletteFills(str.slice(1, -1))) {
            violations.push(`${path.relative(crawlerRoot, file)}:${i + 1} ${cls}`);
          }
        }
      });
    }
    expect(violations).toEqual([]);
  });
});
