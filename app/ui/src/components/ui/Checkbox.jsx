// The one checkbox of the app: a label wrapping the NATIVE <input>, so the
// control keeps its own semantics and keyboard behaviour and cannot lose its
// accessible name (#2016).
//
// The call sites were already writing this by hand — the narrowing toggles of
// the saved-matrix list are a `<label className={TOGGLE}>` with a bare
// `<input type="checkbox">` inside it — so wrapping the pattern is what makes
// "every control has an accessible name" true by construction rather than by
// review. The glyph itself is themed with `accent-primary`: `accent-color`
// paints the native tick in both themes from the one token, which is why there
// is no custom-drawn SVG control here.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

const SIZES = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

/**
 * Props:
 *   label      the checkbox's label — its accessible name
 *   checked    whether it is ticked
 *   onChange   (event) => void, the native change event
 *   size       'md' (default) | 'sm'. An unknown size falls back to 'md'
 *   disabled   greys the row and the box
 *   title      optional hover hint on the row
 *   id         optional id for the input itself
 *   className  LAYOUT only (see above)
 */
export default function Checkbox({
  label,
  checked,
  onChange,
  size = 'md',
  disabled = false,
  title,
  id,
  className = '',
}) {
  return (
    <label
      title={title}
      className={`inline-flex items-center gap-1.5 text-xs text-text${disabled ? ' opacity-50' : ''}${className ? ` ${className}` : ''}`}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        className={`${SIZES[size] || SIZES.md} shrink-0 accent-primary disabled:opacity-50`}
      />
      {label}
    </label>
  );
}
