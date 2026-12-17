// @vitest-environment jsdom
// The labelled form row: label, control, optional help text.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Field from '@ui/components/ui/Field';

describe('Field', () => {
  it('shows the label above its control', () => {
    renderWithProviders(<Field label="Display name"><input aria-label="Display name" /></Field>);
    expect(screen.getByText('Display name')).toHaveClass('text-text', 'text-xs');
    expect(screen.getByRole('textbox', { name: 'Display name' })).toBeInTheDocument();
  });

  it('shows help text under the control only when there is any', () => {
    const { unmount } = renderWithProviders(<Field label="Interval"><input aria-label="Interval" /></Field>);
    expect(screen.queryByText(/minutes/)).toBeNull();
    unmount();

    renderWithProviders(
      <Field label="Interval" help="In minutes, at least 15."><input aria-label="Interval" /></Field>,
    );
    expect(screen.getByText('In minutes, at least 15.')).toHaveClass('text-text-muted');
  });
});
