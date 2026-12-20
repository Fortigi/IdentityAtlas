// Re-export shim. The implementations moved to components/ui/ (#1894) — this
// path keeps the ~30 files that import `Modal`, `Field`, `ErrorBox`,
// `PrimaryButton`, `SecondaryButton` and `DangerButton` (including
// DialogProvider) compiling unchanged, and is removed in slice 4i (#1904) once
// they have been pointed at components/ui/ themselves.
//
// Nothing here styles anything: the three button names are zero-styling
// adapters onto `<Button variant=…>`, so there is exactly one implementation of
// a button in the tree. src/__tests__/uiComponentShims.test.jsx fails if a class
// string reappears in this file.

import Button from '@ui/components/ui/Button';
import { isButtonSize } from '@ui/components/ui/buttonStyles';

export { default as Modal } from '@ui/components/ui/Modal';
export { default as Field } from '@ui/components/ui/Field';
export { default as ErrorBox } from '@ui/components/ui/ErrorBox';

export function PrimaryButton(props) {
  return <Button variant="primary" {...props} />;
}

export function SecondaryButton(props) {
  return <Button variant="secondary" {...props} />;
}

// The delete button keeps its own default: 'sm' for a button in a table row,
// 'md' beside toolbar buttons — and an unknown size stays small, where
// Button's own fallback is 'md'.
export function DangerButton({ size, ...props }) {
  return <Button variant="danger" size={isButtonSize(size) ? size : 'sm'} {...props} />;
}
