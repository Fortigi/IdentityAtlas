// The form control's class recipe, declared once — the sibling of
// buttonStyles.js for everything a value is typed or chosen in: <input>,
// <textarea> and <select>.
//
// It is a recipe rather than a component because the controls differ in
// everything except their skin: a select carries <option> children, a textarea
// a `rows`, a search box a `type`. Wrapping all three would mean a prop for
// each difference; handing out the class string lets each call site stay the
// native element it already is, with exactly one declaration of what a field
// looks like. `components/crawler/wizardFields.jsx` reads its FIELD_INPUT_CLS
// from here for that reason (#1898), so the crawler wizards and the matrix
// dialogs cannot drift apart.
//
// Like the buttons, every size carries its own padding, text step and corner,
// so a caller never has to override one through `className` — two competing
// `text-…` utilities on one element resolve by stylesheet order, not by the
// order they are written.
export const INPUT_SIZES = {
  xs: 'px-1 py-0 text-3xs rounded',
  sm: 'px-2 py-1 text-xs rounded',
  md: 'px-2 py-1 text-sm rounded',
  lg: 'px-3 py-2 text-sm rounded',
};

/** Whether `size` is one of the sizes inputClass accepts. */
export const isInputSize = (size) => Object.hasOwn(INPUT_SIZES, size);

// The border COLOUR is not in the base: it is the one thing a field changes
// about itself. A control whose value was rejected wears the danger token, so
// `aria-invalid` and the ring the user sees say the same thing — and the two
// border utilities never both apply, which they would if the invalid state
// were passed in through `className`.
const BASE = 'border bg-surface text-text placeholder:text-text-muted disabled:opacity-50';

/**
 * The full class string for one form control. An unknown size falls back to
 * `md` rather than returning an unstyled recipe.
 *
 * @param {string} [size]      'xs' | 'sm' | 'md' | 'lg'
 * @param {string} [className] layout-only extras (width, margin, alignment)
 * @param {boolean} [invalid]  the value was rejected — paint the border danger
 */
export function inputClass(size = 'md', className = '', invalid = false) {
  const sized = INPUT_SIZES[size] || INPUT_SIZES.md;
  return `${BASE} ${sized} ${invalid ? 'border-danger' : 'border-border'}${className ? ` ${className}` : ''}`;
}
