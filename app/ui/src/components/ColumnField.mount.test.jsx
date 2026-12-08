// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, fireEvent } from '@ui/test-utils/renderWithProviders';
import ColumnField from '@ui/components/ColumnField';

const CATALOG = [
  { key: 'a', label: 'Alpha', builtIn: false },
  { key: 'b', label: 'Beta', builtIn: false },
];

function mount(props = {}) {
  const onChange = vi.fn();
  const onReset = vi.fn();
  renderWithProviders(<ColumnField catalog={CATALOG} chosenKeys={['b', 'a']} onChange={onChange} onReset={onReset} {...props} />);
  return { onChange, onReset };
}

describe('ColumnField', () => {
  it('removes just the chip clicked, keeping the order of the rest', () => {
    const { onChange } = mount({ chosenKeys: ['b', 'x', 'a'], knownLabels: { x: 'Ex' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ex' }));
    expect(onChange).toHaveBeenCalledWith(['b', 'a']);
  });

  it('says so when nothing is chosen', () => {
    mount({ chosenKeys: [], emptyText: 'Only the name.' });
    expect(screen.getByText('Only the name.')).toBeInTheDocument();
  });

  it('adds a field from the dialog at the end, and removes it again by unticking', () => {
    const { onChange, onReset } = mount({ chosenKeys: ['b'], buttonLabel: 'Pick', title: 'Report columns' });
    fireEvent.click(screen.getByRole('button', { name: 'Pick' }));
    expect(screen.getByText('Report columns')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }));
    expect(onChange).toHaveBeenLastCalledWith(['b', 'a']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Beta' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
