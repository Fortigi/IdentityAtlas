// The one radio button of the app: Checkbox's sibling, same label-wraps-the-
// native-input shape, plus the two props a radio cannot do without — the `name`
// that makes a set of them one group, and the `value` this option stands for
// (#2016).
//
// Kept as its own file rather than a `type` prop on Checkbox: the two differ in
// their props and in what they mean (one value out of a set, versus one
// independent yes/no), and `components/ui/` is one component per file. The skin
// is the same `accent-primary` token, so the two cannot drift apart in colour.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

const SIZES = {
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

/**
 * Props:
 *   label      the option's label — its accessible name
 *   name       the group this option belongs to (required for a real group)
 *   value      the value this option stands for
 *   checked    whether it is the selected option
 *   onChange   (event) => void, the native change event
 *   size       'md' (default) | 'sm'. An unknown size falls back to 'md'
 *   disabled   greys the row and the button
 *   title      optional hover hint on the row
 *   id         optional id for the input itself
 *   className  LAYOUT only (see above)
 */
export default function Radio({
  label,
  name,
  value,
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
        type="radio"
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
