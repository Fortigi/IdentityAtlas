// The inline failure message under a form: what went wrong, in the danger
// token, on a soft tint of it. Moved here from
// components/contexts/ModalPrimitives.jsx (#1894), API unchanged.
//
// Since #1898 it is `Notice` in the danger token — the same box every
// informational note in the app draws — and keeps its own name because "the
// failure under a form" is a role, not a colour. The margin is the only thing
// it adds: an error belongs under the field it is about.
//
// Nothing went wrong, nothing rendered — so a caller can pass its error state
// straight in without guarding the empty case itself.

import Notice from './Notice';

/** Props: message — the failure text, or a falsy value for "no error". */
export default function ErrorBox({ message }) {
  if (!message) return null;
  return <Notice variant="danger" className="mt-3">{message}</Notice>;
}
