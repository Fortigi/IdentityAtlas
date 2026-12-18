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

describe('ColumnPicker — linked items', () => {
  const LINKED = [
    { key: 'department', label: 'Department', builtIn: true },
    { key: 'rel.owners', label: 'Owners (count)', builtIn: false, group: 'Owners', groupKey: 'rel.owners', itemLabel: 'Count' },
    { key: 'rel.owners.department', label: 'Owners › Department', builtIn: false, group: 'Owners', groupKey: 'rel.owners', itemLabel: 'Department' },
  ];

  it('opens a linked item to its fields, toggles one, and goes back', () => {
    const { onToggle } = open({ catalog: LINKED, chosenKeys: ['department', 'rel.owners.department'] });
    expect(screen.queryByRole('checkbox', { name: /Count/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Owners/ }));
    expect(screen.getByRole('checkbox', { name: 'Department' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Count' }));
    expect(onToggle).toHaveBeenCalledWith('rel.owners');
    fireEvent.click(screen.getByRole('button', { name: 'All columns' }));
    expect(screen.getByRole('button', { name: /Owners/ })).toBeInTheDocument();
  });

  it('says how many fields of a group are shown', () => {
    open({ catalog: LINKED, chosenKeys: ['rel.owners.department'] });
    expect(screen.getByRole('button', { name: /Owners.*1 shown/ })).toBeInTheDocument();
  });

  it('a find text reaches into a group without opening it', () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ key: `f${i}`, label: `Field ${i}`, builtIn: false }));
    open({ catalog: [...many, ...LINKED], chosenKeys: [] });
    fireEvent.change(screen.getByRole('textbox', { name: 'Find a column' }), { target: { value: 'owners › dep' } });
    expect(screen.getByRole('checkbox', { name: 'Owners › Department' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Owners/ })).toBeNull();
  });
});

describe('ColumnPicker — a linked item one step further', () => {
  const CAT = [
    { key: 'department', label: 'Department', builtIn: true },
    { key: 'rel.applications.displayName', label: 'Applications › Name', builtIn: false, group: 'Applications', groupKey: 'rel.applications', itemLabel: 'Name' },
    {
      key: 'rel.applications.accountable.displayName', label: 'Applications › Accountable › Name', builtIn: false,
      group: 'Applications › Accountable', groupKey: 'rel.applications.accountable',
      parentGroup: 'Applications', parentGroupKey: 'rel.applications', subGroup: 'Accountable', itemLabel: 'Name',
    },
  ];

  it('opens the relation, then its Accountable, toggles a field, and climbs back by the breadcrumb', () => {
    const { onToggle } = open({ catalog: CAT, chosenKeys: ['rel.applications.accountable.displayName'] });
    fireEvent.click(screen.getByRole('button', { name: /Applications.*1 shown/ }));
    expect(screen.getByRole('checkbox', { name: 'Name' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /Accountable.*1 shown/ }));
    expect(screen.getByRole('checkbox', { name: 'Name' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Name' }));
    expect(onToggle).toHaveBeenCalledWith('rel.applications.accountable.displayName');
    const crumbs = screen.getByRole('navigation', { name: 'Column group' });
    expect(crumbs).toHaveTextContent('All columns›Applications›Accountable');
    fireEvent.click(screen.getByRole('button', { name: 'Applications' }));
    expect(screen.getByRole('button', { name: /Accountable/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All columns' }));
    expect(screen.queryByRole('navigation', { name: 'Column group' })).toBeNull();
  });
});
