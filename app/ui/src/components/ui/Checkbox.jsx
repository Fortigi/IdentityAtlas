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
// The markup and the size steps live in ToggleControl, shared with Radio, so
// the two cannot drift apart in shape or in colour. This file is the checkbox's
// prop contract: it takes no `name`/`value`, which are a radio's alone.
//
// `className` is for LAYOUT ONLY (see Button.jsx).

import ToggleControl from './ToggleControl';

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
  size,
  disabled,
  title,
  id,
  className,
}) {
  return (
    <ToggleControl
      type="checkbox"
      label={label}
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
