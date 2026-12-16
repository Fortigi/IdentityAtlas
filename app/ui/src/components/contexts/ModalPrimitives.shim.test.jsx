// @vitest-environment jsdom
// The shim: every name the ~30 callers of `@ui/components/contexts/ModalPrimitives`
// import still resolves, and the three button adapters hand their props to the
// shared Button rather than styling anything themselves.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import {
  Modal, Field, ErrorBox, PrimaryButton, SecondaryButton, DangerButton,
} from '@ui/components/contexts/ModalPrimitives';
import UiModal from '@ui/components/ui/Modal';
import UiField from '@ui/components/ui/Field';
import UiErrorBox from '@ui/components/ui/ErrorBox';

describe('ModalPrimitives shim — re-exports', () => {
  it('re-exports Modal, Field and ErrorBox from components/ui/ rather than redefining them', () => {
    expect(Modal).toBe(UiModal);
    expect(Field).toBe(UiField);
    expect(ErrorBox).toBe(UiErrorBox);
  });

  it('still renders a dialog, a field and an error from the old path', () => {
    renderWithProviders(
      <Modal title="Edit tag" onClose={() => {}}>
        <Field label="Name" help="Pick something short."><input aria-label="Name" /></Field>
        <ErrorBox message="Already taken." />
      </Modal>,
    );
    expect(screen.getByRole('dialog', { name: 'Edit tag' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    expect(screen.getByText('Pick something short.')).toBeInTheDocument();
    expect(screen.getByText('Already taken.')).toBeInTheDocument();
  });
});

describe('ModalPrimitives shim — button adapters', () => {
  it('maps PrimaryButton onto the primary variant', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderWithProviders(<PrimaryButton onClick={onClick}>Save</PrimaryButton>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveClass('bg-primary', 'px-3', 'py-1');
    await user.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('maps SecondaryButton onto the secondary variant', () => {
    renderWithProviders(<SecondaryButton disabled>Cancel</SecondaryButton>);
    const button = screen.getByRole('button', { name: 'Cancel' });
    expect(button).toHaveClass('bg-surface', 'border-border');
    expect(button).toBeDisabled();
  });

  it('maps DangerButton onto the danger variant, keeping the row size as its default', () => {
    const { unmount } = renderWithProviders(<DangerButton ariaLabel="Delete Finance" title="Remove it">Delete</DangerButton>);
    const row = screen.getByRole('button', { name: 'Delete Finance' });
    expect(row).toHaveClass('text-danger', 'px-2', 'py-0.5');
    expect(row).toHaveAttribute('title', 'Remove it');
    unmount();

    renderWithProviders(<DangerButton size="md">Delete selected (2)</DangerButton>);
    expect(screen.getByRole('button', { name: 'Delete selected (2)' })).toHaveClass('px-3', 'py-1');
  });

  it('does nothing while a disabled adapter button is clicked', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderWithProviders(<DangerButton disabled onClick={onClick}>Delete</DangerButton>);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
