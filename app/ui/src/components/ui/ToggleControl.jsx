// The markup `Checkbox` and `Radio` are both made of: a <label> wrapping the
// NATIVE input plus its text (#2016).
//
// The two differ only in the input's `type` and in the two props a radio cannot
// do without (`name`, `value`), so the label-wraps-the-input shape, the sizes
// and the skin are declared here once and each of them is a thin wrapper around
// it. Wrapping the native input — rather than drawing a custom SVG control — is
// what keeps the browser's own keyboard behaviour and makes "every control has
// an accessible name" true by construction: the label IS the element around it.
//
// The glyph is painted with `accent-primary`, which is the one thing a native
// tick or dot can be themed with: `accent-color` colours it in both themes from
// a single token, with no `dark:` counterpart.
//
// Not exported as a control of its own — use `Checkbox` or `Radio`, which say
// which of the two a reader is looking at. `className` is for LAYOUT ONLY (see
// Button.jsx).

const SIZES = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

/**
 * Props:
 *   type       'checkbox' | 'radio'
 *   label      the control's label — its accessible name
 *   checked    whether it is ticked / selected
 *   onChange   (event) => void, the native change event
 *   name       the group a radio belongs to (a checkbox needs none)
 *   value      the value a radio stands for
 *   size       'md' (default) | 'sm'. An unknown size falls back to 'md'
 *   disabled   greys the row and the control
 *   title      optional hover hint on the row
 *   id         optional id for the input itself
 *   className  LAYOUT only (see above)
 */
export default function ToggleControl({
  type,
  label,
  checked,
  onChange,
  name,
  value,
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
        type={type}
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        className={`${SIZES[size] || SIZES.md} shrink-0 accent-primary disabled:opacity-50`}
      />
      {label}
    </label>
  );
}
