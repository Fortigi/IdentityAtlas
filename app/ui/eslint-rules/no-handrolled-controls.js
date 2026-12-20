// ESLint rule: no-handrolled-controls
//
// A button, a field, a checkbox or a radio is built from the shared set in
// `src/components/ui/` — `<Button>`, `<Checkbox>`, `<Radio>`, `<Select>` /
// `<Field>` — or, when the call site needs a ref or ARIA props those do not
// take, from their class recipes `buttonClass()` / `inputClass()`. This rule
// rejects the third way: a native `<button>` / `<input>` / `<select>` /
// `<textarea>` that carries its own SKIN in `className` (#2016).
//
// `local/no-raw-palette` already stops a raw palette tier coming back, but a
// control built FROM the tokens passes it — `<button className="bg-primary
// text-white px-3 py-1 rounded">` forks the button recipe again, and the next
// design change has to find every copy. That is what this adds.
//
// WHAT COUNTS AS A SKIN. A className is a skin as soon as one of its classes
// paints or sizes the control itself:
//
//   - a raw palette class or a colour / font-size / spacing arbitrary value
//     (the two matchers of no-raw-palette, imported rather than copied);
//   - a DESIGN-TOKEN PAINT — a colour utility naming a token index.css declares
//     (`bg-primary`, `text-text-muted`, `border-border`, `accent-primary`);
//   - a FONT-SIZE step (`text-sm`, `text-2xs`);
//   - PADDING (`px-2`, `py-1.5`), a CORNER (`rounded`, `rounded-lg`), a SHADOW,
//     a `font-*` weight or family, and a bare border / ring width
//     (`border`, `border-t-2`, `ring-2`).
//
// Everything else passes, deliberately: margin, width/height, flex/grid,
// `gap-*`, text alignment, `truncate`, `outline-none`, `sr-only`. A menu row
// (`<button className="flex w-full items-center gap-2">`) and a layout-only
// field (`<input className="w-full" />`) are not forks of anything, and a rule
// that flagged them would only teach people to silence it.
//
// THE SANCTIONED ESCAPE ROUTE passes by construction rather than by an
// allowlist of helper names: only the STATIC parts of `className` are read, so
// `className={buttonClass('secondary', 'sm')}` — a call — contributes nothing
// and the element is clean. The same holds for a class string held in an
// identifier, which is the rule's one accepted blind spot (a token-built
// constant escapes; a palette-built one is still caught by no-raw-palette).
//
// Two exemptions, both applied in eslint.config.js rather than here:
//   - the ALLOWLIST — `components/ui/**` (the shared set renders these elements
//     itself) plus `components/inputs/**` (`Select` / `Combobox` ARE the shared
//     recipe for a native select / input).
//   - EXISTING DEBT — every file in `.ci/ui-controls-baseline.json`, derived
//     from that baseline the way the palette debt is, so there is one list.
//
// `tools/crawlers/**` is outside app/ui's ESLint base path, so this rule never
// reaches the crawler wizards; `tools/palette/controls_ratchet.py` covers both
// trees and is their enforcement. That ratchet re-implements the matchers below
// in Python (a pinned Python gate cannot import JS), and
// `tools/palette/control-cases.json` is the shared fixture both sides are
// tested against, so a divergence fails CI naming that file.

import { readFileSync } from 'fs';
import { COLOUR_PREFIXES, baseUtility, findViolations } from './no-raw-palette.js';
import { declarations, ruleBody } from '../src/utils/cssTokens.js';

/** The native interactive elements the shared set replaces. */
export const CONTROL_ELEMENTS = ['button', 'input', 'select', 'textarea'];

/**
 * The `<input type>` values left out in v1: no shared component covers them, so
 * flagging one would point at nothing (#2016 D5′). `checkbox` and `radio` are
 * deliberately NOT here — they have `<Checkbox>` / `<Radio>`.
 */
export const EXEMPT_INPUT_TYPES = ['range', 'file', 'color'];

/** Padding — part of every size step of the button and input recipes. */
const PADDING_PREFIXES = ['p', 'px', 'py', 'pt', 'pr', 'pb', 'pl', 'ps', 'pe'];

/** The side a colour or width utility may name before its value. */
const SIDES = ['x', 'y', 't', 'r', 'b', 'l', 's', 'e', 'offset'];

/** Tailwind's own font-size steps, on top of the ones index.css declares. */
const BUILTIN_FONT_SIZES = [
  'xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl',
];

/** Tailwind's own shadow steps, on top of the ones index.css declares. */
const BUILTIN_SHADOWS = ['2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', 'inner', 'none'];

// The token vocabulary is DERIVED from index.css through the shared parser
// (utils/cssTokens.js, the one index.css parse in the repo), so adding a colour
// or a type step never needs an edit here.
const CSS = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

/** Every custom property the two `@theme` blocks declare. */
function themeProperties(css) {
  return { ...declarations(ruleBody(css, '@theme inline')), ...declarations(ruleBody(css, '@theme')) };
}

/** The names declared under one `@theme` prefix, with the prefix removed. */
function tokenNames(props, prefix) {
  return Object.keys(props)
    .filter(name => name.startsWith(prefix))
    // `--text-sm--line-height` is a step's line height, not a step of its own.
    .filter(name => !name.slice(prefix.length).includes('--'))
    .map(name => name.slice(prefix.length));
}

const THEME = themeProperties(CSS);

/** The colour tokens a utility may name (`primary`, `text-muted`, `tier-low-soft`). */
export const COLOUR_TOKENS = tokenNames(THEME, '--color-');

/** The font-size steps `text-…` may name. */
export const FONT_SIZE_STEPS = [...new Set([...tokenNames(THEME, '--text-'), ...BUILTIN_FONT_SIZES])];

/** The shadow steps `shadow-…` may name. */
export const SHADOW_STEPS = [...new Set([...tokenNames(THEME, '--shadow-'), ...BUILTIN_SHADOWS])];

// Longest-first, so an alternation never stops at a shorter prefix that is
// itself a prefix of the right one (`px` before `p`, `text-muted` before `text`).
const alternation = (names) =>
  [...names].sort((a, b) => b.length - a.length || a.localeCompare(b))
    .map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

const OPACITY = '(?:\\/(?:\\d{1,3}|\\[[^\\]]*\\]))?';

// A colour utility whose value is a declared design token: `bg-primary`,
// `text-text-muted`, `border-t-border`, `accent-primary`, `bg-info/10`.
const TOKEN_PAINT_RE = new RegExp(
  `^(?:${alternation(COLOUR_PREFIXES)})(?:-(?:${alternation(SIDES)}))?`
  + `-(?:${alternation(COLOUR_TOKENS)})${OPACITY}$`,
);

const FONT_SIZE_RE = new RegExp(`^text-(?:${alternation(FONT_SIZE_STEPS)})$`);
const SHADOW_RE = new RegExp(`^shadow(?:-(?:${alternation(SHADOW_STEPS)}))?$`);
// A scale value, a fraction, `px`, or an arbitrary one — `p-3`, `px-2.5`,
// `py-0.5`, `p-px`, `pt-[3px]`.
const PADDING_RE = new RegExp(`^(?:${alternation(PADDING_PREFIXES)})-(?:\\[[^\\]]*\\]|[\\w./]+)$`);
const ROUNDED_RE = /^rounded(?:-(?:\[[^\]]*\]|[\w-]+))?$/;
const FONT_RE = /^font-[a-z]+$/;
const BORDER_WIDTH_RE = new RegExp(`^(?:border|ring)(?:-(?:${alternation(SIDES)}))?(?:-\\d+)?$`);

/** Whether one class token (variants and `!` already stripped) paints or sizes. */
function isSkinUtility(utility) {
  return TOKEN_PAINT_RE.test(utility)
    || FONT_SIZE_RE.test(utility)
    || PADDING_RE.test(utility)
    || ROUNDED_RE.test(utility)
    || SHADOW_RE.test(utility)
    || FONT_RE.test(utility)
    || BORDER_WIDTH_RE.test(utility);
}

/**
 * The classes in a class string that make it a SKIN, as written (variants
 * included), in order. Empty means the string is layout-only — or empty.
 *
 * @param {string} str
 * @returns {string[]}
 */
export function skinClasses(str) {
  const raw = new Set(findViolations(str));
  return String(str).split(/\s+/).filter(Boolean)
    .filter(token => raw.has(token) || isSkinUtility(baseUtility(token)));
}

/**
 * Which shared route a native element belongs to, or null when it is not one of
 * the controls in scope.
 *
 * @param {string} element      the JSX element name
 * @param {string|null} [type]  the element's STATIC `type`, when it has one
 * @returns {'button'|'field'|'checkbox'|'radio'|null}
 */
export function controlRoute(element, type = null) {
  if (!CONTROL_ELEMENTS.includes(element)) return null;
  if (element !== 'input') return element === 'button' ? 'button' : 'field';
  if (type === 'checkbox' || type === 'radio') return type;
  return EXEMPT_INPUT_TYPES.includes(type) ? null : 'field';
}

/** How the message names the element, so a checkbox reads as one. */
const elementLabel = (element, route) =>
  (route === 'checkbox' || route === 'radio') ? `${element} type="${route}"` : element;

/**
 * Every statically known string in a `className` value, in source order.
 *
 * A call (`buttonClass(…)`) or an identifier resolves to nothing, which is what
 * makes the sanctioned escape route pass without being named here. Conditional,
 * logical and `+` expressions are followed, because a class string routinely
 * hides in one.
 */
function staticStrings(node, out = []) {
  if (!node) return out;
  switch (node.type) {
    case 'JSXExpressionContainer':
      return staticStrings(node.expression, out);
    case 'Literal':
      if (typeof node.value === 'string') out.push(node.value);
      return out;
    case 'TemplateLiteral':
      for (const quasi of node.quasis) out.push(quasi.value.cooked || '');
      for (const expression of node.expressions) staticStrings(expression, out);
      return out;
    case 'ConditionalExpression':
      return staticStrings(node.alternate, staticStrings(node.consequent, out));
    case 'LogicalExpression':
      return staticStrings(node.right, staticStrings(node.left, out));
    case 'BinaryExpression':
      return node.operator === '+' ? staticStrings(node.right, staticStrings(node.left, out)) : out;
    default:
      return out;
  }
}

const attribute = (node, name) =>
  node.attributes.find(a => a.type === 'JSXAttribute' && a.name?.name === name);

/** An attribute's value when it is one static string, else null. */
function staticAttribute(node, name) {
  const found = attribute(node, name);
  if (!found) return null;
  const parts = staticStrings(found.value);
  return parts.length === 1 ? parts[0] : null;
}

const FIX_BUTTON = 'Build it from <Button> in @ui/components/ui/, or apply buttonClass() to the '
  + 'native element when it needs a ref or ARIA props <Button> does not take.';
const FIX_FIELD = 'Build it from <Select> / <Field> in @ui/components/, or apply inputClass() to '
  + 'the native element when it needs a ref or ARIA props they do not take.';
const SEE = 'See docs/contributing/style-guide.md.';
const message = (fix) =>
  `Hand-rolled control: <{{element}}> carries skin classes "{{skin}}". ${fix} ${SEE}`;

export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'A button, field, checkbox or radio comes from the shared components in '
        + 'components/ui/ (or their buttonClass() / inputClass() recipes), not from a '
        + 'native element styled by hand.',
      url: 'docs/contributing/style-guide.md',
    },
    schema: [],
    messages: {
      button: message(FIX_BUTTON),
      field: message(FIX_FIELD),
      checkbox: message('Build it from <Checkbox> in @ui/components/ui/.'),
      radio: message('Build it from <Radio> in @ui/components/ui/.'),
    },
  },

  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name?.type !== 'JSXIdentifier') return;
        const element = node.name.name;
        const route = controlRoute(element, staticAttribute(node, 'type'));
        if (!route) return;
        const className = attribute(node, 'className');
        if (!className) return;
        const skin = skinClasses(staticStrings(className.value).join(' '));
        if (!skin.length) return;
        context.report({
          node,
          messageId: route,
          data: { element: elementLabel(element, route), skin: skin.join(' ') },
        });
      },
    };
  },
};
