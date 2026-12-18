// @vitest-environment jsdom
// The modal panel itself: what it looks like and what closes it. Its dialog
// semantics, focus trap and Escape handling are driven through the old import
// path by components/contexts/ModalPrimitives.mount.test.jsx — the compatibility
// proof for the shim — so they are not repeated here.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Modal from '@ui/components/ui/Modal';

describe('Modal', () => {
  it('paints the panel from the surface tokens and sizes it as asked', () => {
    renderWithProviders(<Modal title="Columns" width={440} onClose={() => {}}><p>Body</p></Modal>);
    const panel = screen.getByRole('dialog', { name: 'Columns' });
    expect(panel).toHaveClass('bg-surface', 'border-border', 'rounded-lg');
    expect(panel.className).not.toMatch(/-(?:gray|red|blue|green|amber|lime)-\d{2,3}\b/);
    expect(panel).toHaveStyle({ width: '440px' });
    expect(screen.getByText('Body')).toBeInTheDocument();
  });

  it('is 480 wide by default', () => {
    renderWithProviders(<Modal title="Rename" onClose={() => {}}><p>Body</p></Modal>);
    expect(screen.getByRole('dialog')).toHaveStyle({ width: '480px' });
  });

  it('closes on the ✕ and on a backdrop click', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<Modal title="Columns" onClose={onClose}><p>Body</p></Modal>);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('dialog').parentElement);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('ignores a backdrop click when dismissOnBackdrop is off, so half-entered input survives', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(
      <Modal title="Add a crawler" onClose={onClose} dismissOnBackdrop={false}><p>Step 1</p></Modal>,
    );
    await user.click(screen.getByRole('dialog').parentElement);
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a subtitle under the title when given one', () => {
    renderWithProviders(
      <Modal title="Columns" subtitle="Pick the columns to show." onClose={() => {}}><p>Body</p></Modal>,
    );
    const subtitle = screen.getByText('Pick the columns to show.');
    expect(subtitle).toHaveClass('text-text-muted');
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-describedby', subtitle.id);
  });
});
