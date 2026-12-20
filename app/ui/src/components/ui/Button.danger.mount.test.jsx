// @vitest-environment jsdom
// The shared delete button: one look everywhere, and it only asks — the caller
// confirms in the in-app dialog before anything is deleted.
//
// `<Button variant="danger">` is what a delete button is; it was reached
// through contexts/ModalPrimitives.jsx's `DangerButton` adapter until #1904
// deleted that shim. The variant's own classes and sizes are pinned in
// Button.mount.test.jsx — what this file holds is the rule around it: a delete
// asks first.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Button from '@ui/components/ui/Button';
import { useDialog } from '@ui/components/dialogContext';

// A row with a delete, wired the way every list wires it.
function Row({ onDeleted }) {
  const dialog = useDialog();
  async function remove() {
    if (await dialog.confirm({ title: 'Delete this row?', message: 'Gone for good.', confirmLabel: 'Delete row', danger: true })) onDeleted();
  }
  return <Button variant="danger" size="sm" onClick={remove} ariaLabel="Delete Finance">Delete</Button>;
}

describe('a delete button', () => {
  it('is a red outlined button named after what it deletes', () => {
    renderWithProviders(
      <Button variant="danger" size="sm" ariaLabel="Delete Finance" title="Remove it">Delete</Button>,
    );
    const button = screen.getByRole('button', { name: 'Delete Finance' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('title', 'Remove it');
    // The red is the `danger` design token (#1894) — the same red-700 on white /
    // red-300 on the dark surface it painted by hand before.
    expect(button).toHaveClass('text-danger', 'border-danger/40', 'px-2', 'py-0.5');
  });

  it('takes the toolbar size beside other toolbar buttons', () => {
    renderWithProviders(<Button variant="danger" size="md">Delete selected (2)</Button>);
    expect(screen.getByRole('button', { name: 'Delete selected (2)' })).toHaveClass('px-3', 'py-1');
  });

  it('does nothing while disabled', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderWithProviders(<Button variant="danger" disabled onClick={onClick}>Delete</Button>);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('deletes only after the in-app confirmation, and not when it is cancelled', async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    renderWithProviders(<Row onDeleted={onDeleted} />);

    await user.click(screen.getByRole('button', { name: 'Delete Finance' }));
    expect(screen.getByText('Delete this row?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDeleted).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete Finance' }));
    await user.click(screen.getByRole('button', { name: 'Delete row' }));
    expect(onDeleted).toHaveBeenCalledTimes(1);
  });
});
