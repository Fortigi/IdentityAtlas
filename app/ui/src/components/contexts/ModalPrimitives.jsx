// Re-export shim. The shared modal and form primitives moved to
// components/ui/ (#1894, slice 2 of #1882) so one library holds every
// token-styled component; this path keeps its ~30 importers compiling
// unchanged, and is removed in slice 4i (#1904) once they are renamed.
//
// Nothing here styles anything — the adapters below map props onto `Button`
// and carry no class string of their own, so there is exactly one
// implementation per component (asserted by
// src/__tests__/uiComponents.guard.test.js).

import Button from '@ui/components/ui/Button';

export { default as Modal } from '@ui/components/ui/Modal';
export { default as Field } from '@ui/components/ui/Field';
export { default as ErrorBox } from '@ui/components/ui/ErrorBox';

export function PrimaryButton({ onClick, disabled, children }) {
  return <Button variant="primary" onClick={onClick} disabled={disabled}>{children}</Button>;
}

export function SecondaryButton({ onClick, disabled, children }) {
  return <Button variant="secondary" onClick={onClick} disabled={disabled}>{children}</Button>;
}

// The delete button keeps the size contract it always had: `sm` (a button in a
// table row) unless the caller asks for `md`, where the library's default is
// the toolbar size and an unknown size falls back to it.
export function DangerButton({ onClick, disabled, children, ariaLabel, title, size = 'sm' }) {
  return (
    <Button
      variant="danger"
      size={size === 'md' ? 'md' : 'sm'}
      onClick={onClick}
      disabled={disabled}
      ariaLabel={ariaLabel}
      title={title}
    >
      {children}
    </Button>
  );
}
