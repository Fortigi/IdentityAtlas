// @vitest-environment jsdom
// The modal panel itself: the surface recipe from the tokens, the width it was
// given, the header and the ✕. Its dialog semantics, focus trap and Escape
// handling are pinned where they have always been —
// components/contexts/ModalPrimitives.mount.test.jsx, which drives this same
// component through the old import path.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Modal from '@ui/components/ui/Modal';

describe('Modal', () => {
  it('renders the panel on the surface recipe, at the width it was given', () => {
    renderWithProviders(<Modal title="Save matrix" onClose={() => {}}><p>Body</p></Modal>);
    const dialog = screen.getByRole('dialog', { name: 'Save matrix' });
    expect(dialog).toHaveClass('bg-surface', 'border-border', 'rounded-lg');
    expect(dialog).toHaveStyle({ width: '480px' });
  });

  it('takes a wider panel on request', () => {
    renderWithProviders(<Modal title="Share" width={720} onClose={() => {}}><p>Body</p></Modal>);
    expect(screen.getByRole('dialog', { name: 'Share' })).toHaveStyle({ width: '720px' });
  });

  it('shows the title and subtitle in the text tokens', () => {
    renderWithProviders(<Modal title="Save matrix" subtitle="Pick a name." onClose={() => {}}><p>Body</p></Modal>);
    expect(screen.getByRole('heading', { name: 'Save matrix' })).toHaveClass('text-text');
    expect(screen.getByText('Pick a name.')).toHaveClass('text-text-muted');
  });

  it('closes on a backdrop click by default, and keeps the panel when it is told not to', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { unmount } = renderWithProviders(<Modal title="Save matrix" onClose={onClose}><p>Body</p></Modal>);
    await user.click(screen.getByRole('dialog').parentElement);
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();

    renderWithProviders(<Modal title="Save matrix" onClose={onClose} dismissOnBackdrop={false}><p>Body</p></Modal>);
    await user.click(screen.getByRole('dialog').parentElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes from the ✕, which is named for a screen reader', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<Modal title="Save matrix" onClose={onClose}><p>Body</p></Modal>);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not click through the panel to the backdrop', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<Modal title="Save matrix" onClose={onClose}><p>Body</p></Modal>);
    await user.click(screen.getByText('Body'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
