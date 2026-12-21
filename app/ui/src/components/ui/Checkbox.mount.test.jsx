// @vitest-environment jsdom
// The one checkbox: a native input inside its label, so it has an accessible
// name, real keyboard behaviour and one token-painted glyph (#2016).
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Checkbox from '@ui/components/ui/Checkbox';

const box = (name) => screen.getByRole('checkbox', { name });

describe('Checkbox', () => {
  it('is found by its role and label, not by a placeholder or a test id', () => {
    renderWithProviders(<Checkbox label="Only mine" checked={false} onChange={() => {}} />);
    expect(box('Only mine')).not.toBeChecked();
    expect(box('Only mine')).toHaveClass('accent-primary', 'h-4', 'w-4');
  });

  it('reports a tick through onChange, with the new state on the event', async () => {
    // Read inside the handler: the box is controlled, so React has already put
    // the DOM node back to `checked={false}` by the time the test asserts.
    const seen = [];
    const onChange = vi.fn(e => seen.push(e.target.checked));
    renderWithProviders(<Checkbox label="Only mine" checked={false} onChange={onChange} />);
    await userEvent.click(box('Only mine'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([true]);
  });

  it('is operable from the keyboard — Space toggles it', async () => {
    const onChange = vi.fn();
    renderWithProviders(<Checkbox label="Only unused" checked={false} onChange={onChange} />);
    box('Only unused').focus();
    await userEvent.keyboard(' ');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('shows a checked box as checked', () => {
    renderWithProviders(<Checkbox label="Only problems" checked onChange={() => {}} />);
    expect(box('Only problems')).toBeChecked();
  });

  it('honours disabled on the input and greys the row', async () => {
    const onChange = vi.fn();
    const { container } = renderWithProviders(
      <Checkbox label="Only mine" checked={false} onChange={onChange} disabled />,
    );
    expect(box('Only mine')).toBeDisabled();
    await userEvent.click(box('Only mine'));
    expect(onChange).not.toHaveBeenCalled();
    expect(container.querySelector('label')).toHaveClass('opacity-50');
  });

  it('takes the small size, a title and layout classes — and no colour', () => {
    const { container } = renderWithProviders(
      <Checkbox label="Only mine" size="sm" title="Matrices you opened" checked onChange={() => {}} className="ml-2" />,
    );
    const label = container.querySelector('label');
    expect(label).toHaveClass('ml-2', 'text-text');
    expect(label).toHaveAttribute('title', 'Matrices you opened');
    expect(box('Only mine')).toHaveClass('h-3.5', 'w-3.5');
    expect(label.className + box('Only mine').className)
      .not.toMatch(/-(?:gray|red|blue|green|amber|lime)-\d{2,3}\b/);
  });

  it('falls back to the default size for an unknown one', () => {
    renderWithProviders(<Checkbox label="Only mine" size="enormous" checked onChange={() => {}} />);
    expect(box('Only mine')).toHaveClass('h-4', 'w-4');
  });
});
