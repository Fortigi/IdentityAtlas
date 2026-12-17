// The inline failure message under a form: what went wrong, in the danger
// token, on a soft tint of it. Moved here from
// components/contexts/ModalPrimitives.jsx (#1894), API unchanged.
//
// Nothing went wrong, nothing rendered — so a caller can pass its error state
// straight in without guarding the empty case itself.

const BOX = 'mt-3 text-xs text-danger bg-danger/10 border border-danger/30 rounded px-2 py-1';

/** Props: message — the failure text, or a falsy value for "no error". */
export default function ErrorBox({ message }) {
  if (!message) return null;
  return <div className={BOX}>{message}</div>;
}
