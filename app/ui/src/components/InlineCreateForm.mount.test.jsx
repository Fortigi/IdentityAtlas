// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, fireEvent } from '@ui/test-utils/renderWithProviders';
import InlineCreateForm from '@ui/components/InlineCreateForm';
import { TAG_COLORS } from '@ui/utils/colors';

function renderForm(props = {}) {
  const handlers = { onNameChange: vi.fn(), onColorChange: vi.fn(), onCreate: vi.fn(), onCancel: vi.fn() };
  renderWithProviders(<InlineCreateForm noun="Tag" name="VIP" color={TAG_COLORS[2]} busy={false} {...handlers} {...props} />);
  return handlers;
}
const create = () => screen.getByRole('button', { name: 'Create' });

describe('InlineCreateForm', () => {
  it('names the field after what it creates', () => {
    renderForm({ noun: 'Category' });
    expect(screen.getByRole('textbox', { name: 'Category name' })).toHaveAttribute('placeholder', 'Category name...');
  });

  it('passes the typed name up', () => {
    const h = renderForm();
    fireEvent.change(screen.getByRole('textbox', { name: 'Tag name' }), { target: { value: 'Finance' } });
    expect(h.onNameChange).toHaveBeenCalledWith('Finance');
  });

  it('creates on Enter, and on no other key', () => {
    const h = renderForm();
    const input = screen.getByRole('textbox', { name: 'Tag name' });
    fireEvent.keyDown(input, { key: 'a' });
    expect(h.onCreate).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(h.onCreate).toHaveBeenCalledTimes(1);
  });

  it('marks only the chosen colour, and passes the clicked one up', () => {
    const h = renderForm();
    expect(screen.getByRole('button', { name: `Colour ${TAG_COLORS[2]}` })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: `Colour ${TAG_COLORS[0]}` })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: `Colour ${TAG_COLORS[4]}` }));
    expect(h.onColorChange).toHaveBeenCalledWith(TAG_COLORS[4]);
  });

  it('Create works for a named tag when nothing is running', () => {
    const h = renderForm();
    expect(create()).toBeEnabled();
    fireEvent.click(create());
    expect(h.onCreate).toHaveBeenCalledTimes(1);
  });

  it('Create is disabled for a whitespace-only name', () => {
    renderForm({ name: '   ' });
    expect(create()).toBeDisabled();
  });

  it('Create is disabled while a request is running', () => {
    renderForm({ busy: true });
    expect(create()).toBeDisabled();
  });

  it('Cancel closes the form', () => {
    const h = renderForm();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(h.onCancel).toHaveBeenCalledTimes(1);
    expect(h.onCreate).not.toHaveBeenCalled();
  });
});
