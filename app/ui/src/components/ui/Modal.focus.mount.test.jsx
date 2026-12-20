// @vitest-environment jsdom
//
// The shared Modal's dialog semantics, focus trap and Escape handling — the
// keyboard behaviour it gets from hooks/useDialogFocus.js, which is the mutation
// scope this file measures (app/ui/stryker.contextupload.config.json). Modal's
// look and its two backdrop paths are Modal.mount.test.jsx beside it.
//
// It drove the same component through contexts/ModalPrimitives.jsx until #1904
// deleted that shim; the component, the harness and every assertion are
// unchanged by the move.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Modal from '@ui/components/ui/Modal';
import Combobox from '@ui/components/inputs/Combobox';

afterEach(cleanup);

// An opener button that toggles a Modal, so focus-return can be observed.
function Harness({ onClose = () => {}, children, subtitle, dismissOnBackdrop }) {
  const [open, setOpen] = useState(false);
  const close = () => { onClose(); setOpen(false); };
  return (
    <div>
      <button onClick={() => setOpen(true)}>Open it</button>
      <button>Behind the dialog</button>
      {open && (
        <Modal title="Rename tag" subtitle={subtitle} onClose={close} dismissOnBackdrop={dismissOnBackdrop}>
          {children ?? (
            <>
              <input aria-label="New name" />
              <button>Cancel</button>
              <button>Save</button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}

async function openHarness(props) {
  const user = userEvent.setup();
  render(<Harness {...props} />);
  const opener = screen.getByRole('button', { name: 'Open it' });
  await user.click(opener);
  return { user, opener };
}

describe('Modal — dialog semantics', () => {
  it('is a modal dialog named by its title and described by its subtitle', async () => {
    await openHarness({ subtitle: 'Pick a better name.' });
    const dialog = screen.getByRole('dialog', { name: 'Rename tag' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(document.getElementById(describedBy).textContent).toBe('Pick a better name.');
  });

  it('has no aria-describedby when there is no subtitle', async () => {
    await openHarness();
    expect(screen.getByRole('dialog', { name: 'Rename tag' }).hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('Modal — focus', () => {
  it('moves focus to the first control of the content, not the close button', async () => {
    await openHarness();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'New name' }));
  });

  it('leaves focus on a child that took it itself (autoFocus)', async () => {
    await openHarness({ children: <><button>First</button><input aria-label="Typed here" autoFocus /></> });
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Typed here' }));
  });

  it('focuses the close button when the content has no controls', async () => {
    await openHarness({ children: <p>Just text</p> });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
  });

  it('wraps Tab from the last control to the first, and Shift+Tab back', async () => {
    const { user } = await openHarness();
    const save = screen.getByRole('button', { name: 'Save' });
    const close = screen.getByRole('button', { name: 'Close' });
    save.focus();
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(save);
  });

  it('lets Tab move normally between controls in the middle', async () => {
    const { user } = await openHarness();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('never lets Tab reach the page behind the dialog', async () => {
    const { user } = await openHarness();
    const behind = screen.getByRole('button', { name: 'Behind the dialog' });
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(document.activeElement).not.toBe(behind);
    }
  });

  it('Shift+Tab from the dialog panel itself goes to the last control', async () => {
    const { user } = await openHarness();
    screen.getByRole('dialog').focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save' }));
  });

  it('keeps focus on the panel when there is nothing to Tab to', () => {
    function Bare() { return <Modal title="Bare" onClose={() => {}}>text</Modal>; }
    render(<Bare />);
    const dialog = screen.getByRole('dialog', { name: 'Bare' });
    screen.getByRole('button', { name: 'Close' }).setAttribute('disabled', '');
    dialog.focus();
    const ev = fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(ev).toBe(false); // default prevented
    expect(document.activeElement).toBe(dialog);
  });

  it('returns focus to the opener when it closes', async () => {
    const { user, opener } = await openHarness();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe('Modal — Escape', () => {
  it('closes the dialog like the close button, and returns focus', async () => {
    const onClose = vi.fn();
    const { user, opener } = await openHarness({ onClose });
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('also closes a dialog that ignores backdrop clicks', async () => {
    const onClose = vi.fn();
    const { user } = await openHarness({ onClose, dismissOnBackdrop: false });
    await user.click(screen.getByRole('dialog').parentElement);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('first closes an open dropdown inside the dialog, then the dialog', async () => {
    const onClose = vi.fn();
    const { user } = await openHarness({
      onClose,
      children: <Combobox value="" onChange={() => {}} options={['Alpha', 'Beta']} placeholder="Pick" />,
    });
    const input = screen.getByRole('combobox');
    input.focus();
    await user.keyboard('{ArrowDown}');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{Escape}');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('only closes the innermost of two stacked dialogs', async () => {
    const outerClose = vi.fn();
    const innerClose = vi.fn();
    render(
      <Modal title="Outer" onClose={outerClose}>
        <Modal title="Inner" onClose={innerClose}><button>Inside</button></Modal>
      </Modal>,
    );
    fireEvent.keyDown(screen.getByRole('button', { name: 'Inside' }), { key: 'Escape' });
    expect(innerClose).toHaveBeenCalledTimes(1);
    expect(outerClose).not.toHaveBeenCalled();
  });

  it('ignores other keys', async () => {
    const onClose = vi.fn();
    const { user } = await openHarness({ onClose });
    await user.keyboard('a');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
