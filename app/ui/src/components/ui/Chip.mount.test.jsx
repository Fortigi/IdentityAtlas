// @vitest-environment jsdom
// The chip: one picked thing, boxed, with its own controls inside it.
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import Chip from '@ui/components/ui/Chip';

describe('Chip', () => {
  it('draws a bordered box on the raised surface, small by default', () => {
    renderWithProviders(<Chip>Finance</Chip>);
    expect(screen.getByText('Finance')).toHaveClass(
      'inline-flex', 'border', 'border-border', 'bg-surface-raised', 'text-text', 'text-2xs', 'px-1.5',
    );
  });

  it('renders the md size as a row of its own', () => {
    renderWithProviders(<Chip size="md">Finance</Chip>);
    expect(screen.getByText('Finance')).toHaveClass('text-xs', 'px-2', 'py-1');
  });

  it('falls back to sm for an unknown size', () => {
    renderWithProviders(<Chip size="huge">Finance</Chip>);
    expect(screen.getByText('Finance')).toHaveClass('text-2xs', 'px-1.5');
  });

  it('keeps its controls inside the box and carries the hover hint', () => {
    renderWithProviders(
      <Chip title="Finance (and sub-contexts)" className="max-w-xs">
        Finance <button type="button">×</button>
      </Chip>,
    );
    const chip = screen.getByTitle('Finance (and sub-contexts)');
    expect(chip).toContainElement(screen.getByRole('button', { name: '×' }));
    expect(chip).toHaveClass('max-w-xs');
  });
});
