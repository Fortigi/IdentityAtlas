// The custom properties of `src/index.css`, parsed from its source text.
//
// One parser, two readers. The app reads its painted-in-code palette with it
// (utils/themeTokens.js, from `index.css?raw`), and the guards and e2e specs
// read the design tokens with it (e2e/designTokens.js, from disk). So a colour
// is written in index.css only: nothing keeps a second copy that could drift.
//
// Pure string work, no DOM and no file system, so it runs the same in the
// browser, in jsdom and in Node.

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The body of the first top-level `<selector> { … }` rule, brace-matched (so a
 * nested block inside it is included rather than cutting the body short).
 *
 * @param {string} css
 * @param {string} selector
 * @returns {string}
 */
export function ruleBody(css, selector) {
  const head = new RegExp(`(^|\\n)\\s*${escapeRegExp(selector)}\\s*\\{`);
  const start = css.search(head);
  if (start === -1) throw new Error(`index.css has no "${selector}" rule`);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let j = open; j < css.length; j++) {
    if (css[j] === '{') depth++;
    else if (css[j] === '}' && --depth === 0) return css.slice(open + 1, j);
  }
  throw new Error(`index.css: "${selector}" rule is never closed`);
}

/**
 * The `property: value` declarations of a rule body, in source order (custom
 * properties and ordinary ones alike).
 *
 * @param {string} body
 * @returns {Record<string, string>}
 */
export function declarations(body) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const m of stripComments(body).matchAll(/([\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}

const VAR_REF = /^var\(\s*(--[\w-]+)\s*\)$/;

/**
 * One property's value with every `var(--x)` reference followed to a literal,
 * the way the browser resolves it. Throws on a loop or a missing name rather
 * than painting `undefined`.
 *
 * @param {Record<string, string>} props
 * @param {string} name
 * @returns {string}
 */
function follow(props, name) {
  const seen = new Set([name]);
  let value = props[name];
  for (let m = VAR_REF.exec(value); m; m = VAR_REF.exec(value)) {
    if (seen.has(m[1])) throw new Error(`index.css: ${name} references itself through ${m[1]}`);
    if (!(m[1] in props)) throw new Error(`index.css: ${name} references undeclared ${m[1]}`);
    seen.add(m[1]);
    value = props[m[1]];
  }
  return value;
}

/**
 * Every custom property index.css declares, per theme, resolved to a literal:
 * light is `:root`; dark is `:root` with `.dark`'s re-pointed ones applied,
 * exactly how the browser resolves a property `.dark` does not re-declare.
 *
 * @param {string} css the text of index.css
 * @returns {{ light: Record<string, string>, dark: Record<string, string> }}
 */
export function themeCustomProperties(css) {
  const customOf = (selector) => Object.fromEntries(
    Object.entries(declarations(ruleBody(css, selector))).filter(([name]) => name.startsWith('--')),
  );
  const light = customOf(':root');
  const dark = { ...light, ...customOf('.dark') };
  const resolved = (props) => Object.fromEntries(Object.keys(props).map(name => [name, follow(props, name)]));
  return { light: resolved(light), dark: resolved(dark) };
}
