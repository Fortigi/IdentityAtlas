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

  // The info tone is a chip the reader PICKED — the chosen report fields and
  // pivot axes of ColumnField (#1899), which were a hand-written blue pill.
  it('tints the info variant in the interactive colour where neutral is grey', () => {
    const { unmount } = renderWithProviders(<Chip variant="info">Department</Chip>);
    expect(screen.getByText('Department')).toHaveClass('border-info/40', 'bg-info/10', 'text-info');
    expect(screen.getByText('Department').className).not.toMatch(/bg-surface-raised/);
    unmount();

    renderWithProviders(<Chip>Department</Chip>);
    expect(screen.getByText('Department').className).not.toMatch(/text-info/);
  });

  it('falls back to the neutral tone for an unknown variant', () => {
    renderWithProviders(<Chip variant="nonexistent">Finance</Chip>);
    expect(screen.getByText('Finance')).toHaveClass('border-border', 'bg-surface-raised', 'text-text');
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
