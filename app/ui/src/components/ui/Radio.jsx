// The one radio button of the app: Checkbox's sibling, same label-wraps-the-
// native-input shape, plus the two props a radio cannot do without — the `name`
// that makes a set of them one group, and the `value` this option stands for
// (#2016).
//
// Kept as its own file rather than a `type` prop on Checkbox: the two differ in
// their props and in what they mean (one value out of a set, versus one
// independent yes/no), and `components/ui/` is one component per file. The
// markup, the size steps and the `accent-primary` skin come from the shared
// ToggleControl, so the two cannot drift apart in shape or in colour.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

import ToggleControl from './ToggleControl';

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
  size,
  disabled,
  title,
  id,
  className,
}) {
  return (
    <ToggleControl
      type="radio"
      label={label}
      name={name}
      value={value}
      checked={checked}
      onChange={onChange}
      size={size}
      disabled={disabled}
      title={title}
      id={id}
      className={className}
    />
  );
}
