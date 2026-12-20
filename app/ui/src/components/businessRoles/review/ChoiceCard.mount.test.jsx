// @vitest-environment jsdom
// One radio choice drawn as a card: the whole card is the label, and the chosen
// one wears the info tint.
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, userEvent } from '@ui/test-utils/renderWithProviders';
import ChoiceCard from './ChoiceCard';

const card = (name) => screen.getByRole('radio', { name }).closest('label');

describe('ChoiceCard', () => {
  it('marks the chosen card with the info tint and leaves the other idle', () => {
    renderWithProviders(
      <>
        <ChoiceCard name="verdict" value="keep" checked onChange={() => {}}>Keep</ChoiceCard>
        <ChoiceCard name="verdict" value="drop" checked={false} onChange={() => {}}>Drop</ChoiceCard>
      </>,
    );
    expect(screen.getByRole('radio', { name: 'Keep' })).toBeChecked();
    expect(card('Keep')).toHaveClass('border-info/40', 'bg-info/10');
    expect(screen.getByRole('radio', { name: 'Drop' })).not.toBeChecked();
    expect(card('Drop')).toHaveClass('border-border', 'hover:bg-surface-raised');
    expect(card('Drop')).not.toHaveClass('bg-info/10');
  });

  it('picks its value when anywhere on the card is clicked', async () => {
    const onChange = vi.fn();
    renderWithProviders(<ChoiceCard name="verdict" value="drop" checked={false} onChange={onChange}>Drop the role</ChoiceCard>);
    await userEvent.click(screen.getByText('Drop the role'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe('drop');
  });

  it('keeps the radio in its group', () => {
    renderWithProviders(<ChoiceCard name="verdict" value="keep" checked={false} onChange={() => {}}>Keep</ChoiceCard>);
    expect(screen.getByRole('radio', { name: 'Keep' })).toHaveAttribute('name', 'verdict');
  });
});
