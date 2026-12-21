// @vitest-environment jsdom
// The one radio button: a native input inside its label, grouped by `name`, so
// a set of them behaves as one group for mouse, keyboard and screen reader.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import Radio from '@ui/components/ui/Radio';

const option = (name) => screen.getByRole('radio', { name });

/** A two-option group, the shape every real call site has. */
const Group = ({ onChange, value = 'all', disabled = false }) => (
  <>
    <Radio label="All matrices" name="scope" value="all" checked={value === 'all'} onChange={onChange} />
    <Radio label="Mine only" name="scope" value="mine" checked={value === 'mine'} onChange={onChange} disabled={disabled} />
  </>
);

describe('Radio', () => {
  it('is found by its role and label, and carries its group and value', () => {
    renderWithProviders(<Group onChange={() => {}} />);
    expect(option('All matrices')).toBeChecked();
    expect(option('Mine only')).not.toBeChecked();
    expect(option('Mine only')).toHaveAttribute('name', 'scope');
    expect(option('Mine only')).toHaveAttribute('value', 'mine');
    expect(option('Mine only')).toHaveClass('accent-primary', 'h-4', 'w-4');
  });

  it('reports a pick through onChange, with the chosen value on the event', async () => {
    const onChange = vi.fn();
    renderWithProviders(<Group onChange={onChange} />);
    await userEvent.click(option('Mine only'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe('mine');
  });

  it('honours disabled — the option cannot be picked', async () => {
    const onChange = vi.fn();
    renderWithProviders(<Group onChange={onChange} disabled />);
    expect(option('Mine only')).toBeDisabled();
    await userEvent.click(option('Mine only'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('takes the small size, a title and layout classes — and no colour', () => {
    const { container } = renderWithProviders(
      <Radio label="Mine only" name="scope" value="mine" size="sm" title="Only yours" checked onChange={() => {}} className="ml-2" />,
    );
    const label = container.querySelector('label');
    expect(label).toHaveClass('ml-2', 'text-text');
    expect(label).toHaveAttribute('title', 'Only yours');
    expect(option('Mine only')).toHaveClass('h-3.5', 'w-3.5');
    expect(label.className + option('Mine only').className)
      .not.toMatch(/-(?:gray|red|blue|green|amber|lime)-\d{2,3}\b/);
  });

  it('falls back to the default size for an unknown one', () => {
    renderWithProviders(<Radio label="Mine only" name="scope" value="mine" size="enormous" checked onChange={() => {}} />);
    expect(option('Mine only')).toHaveClass('h-4', 'w-4');
  });
});
