// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, fireEvent } from '@ui/test-utils/renderWithProviders';
import ColumnPicker from '@ui/components/ColumnPicker';

const CATALOG = [
  { key: 'department', label: 'Department', builtIn: true },
  { key: 'city', label: 'City', builtIn: false },
];

function open(props = {}) {
  const onToggle = vi.fn();
  const onReset = vi.fn();
  renderWithProviders(
    <ColumnPicker catalog={CATALOG} chosenKeys={['department']} onToggle={onToggle} onReset={onReset} {...props} />,
  );
  fireEvent.click(screen.getByRole('button', { name: /columns/i }));
  return { onToggle, onReset };
}

describe('ColumnPicker', () => {
  it('lists every column with its checked state', () => {
    open();
    expect(screen.getByRole('checkbox', { name: /Department/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /City/ })).not.toBeChecked();
  });

  it('reports a toggle and a reset', () => {
    const { onToggle, onReset } = open();
    fireEvent.click(screen.getByRole('checkbox', { name: /City/ }));
    expect(onToggle).toHaveBeenCalledWith('city');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('Done closes the dialog', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('checkbox', { name: /City/ })).toBeNull();
  });

  it('a long list gets a find box that narrows it', () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ key: `f${i}`, label: `Field ${i}`, builtIn: false }));
    open({ catalog: [...many, { key: 'cost', label: 'Cost Center', builtIn: false }], chosenKeys: [] });
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a column' }), { target: { value: 'cost' } });
    expect(screen.getByRole('checkbox', { name: /Cost Center/ })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Field 1/ })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a column' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No column matches.')).toBeInTheDocument();
  });

  it('a short list has no find box', () => {
    open();
    expect(screen.queryByRole('textbox', { name: 'Find a column' })).toBeNull();
  });
});
