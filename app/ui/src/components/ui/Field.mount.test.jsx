// @vitest-environment jsdom
// The labelled form control: label above, optional help below.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Field from '@ui/components/ui/Field';

describe('Field', () => {
  it('renders the label above its control', () => {
    renderWithProviders(<Field label="Display name"><input aria-label="Display name" /></Field>);
    expect(screen.getByText('Display name')).toHaveClass('text-text');
    expect(screen.getByRole('textbox', { name: 'Display name' })).toBeInTheDocument();
  });

  it('renders help text under the control when given', () => {
    renderWithProviders(<Field label="Name" help="Shown in the matrix header."><input aria-label="Name" /></Field>);
    expect(screen.getByText('Shown in the matrix header.')).toHaveClass('text-text-muted');
  });

  it('renders no help paragraph when there is none', () => {
    const { container } = renderWithProviders(<Field label="Name"><input aria-label="Name" /></Field>);
    expect(container.querySelector('p')).toBeNull();
  });
});
