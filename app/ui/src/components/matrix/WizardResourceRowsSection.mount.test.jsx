// @vitest-environment jsdom
// The Layout step's "Resource rows" section: extra resource columns and the
// order of the resource rows, both stored on the matrix filter.
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { renderWithProviders, screen, fireEvent } from '@ui/test-utils/renderWithProviders';
import WizardResourceRowsSection from './WizardResourceRowsSection';

const COLUMNS = [
  { column: 'displayName' }, { column: 'description' }, { column: 'resourceType' },
  { column: 'enabled' }, { column: 'ext.owner' },
];

// Holds the filter like the wizard does, so a test can make several edits.
function Harness({ initial = {}, spy = () => {}, columns = COLUMNS }) {
  const [f, setF] = useState({ resourceColumns: [], resourceSort: [], ...initial });
  return (
    <WizardResourceRowsSection
      resourceColumns={f.resourceColumns}
      resourceSort={f.resourceSort}
      columns={columns}
      onChange={(patch) => { spy(patch); setF(prev => ({ ...prev, ...patch })); }}
    />
  );
}

describe('WizardResourceRowsSection', () => {
  it('starts with no extra columns and the default row order', () => {
    renderWithProviders(<Harness />);
    expect(screen.getByText(/the rows show name, tags & contexts/)).toBeInTheDocument();
    expect(screen.getByText(/grouped under the business roles/)).toBeInTheDocument();
  });

  it('adds an attribute as a column, offers only what is left, and removes it again', () => {
    const spy = vi.fn();
    renderWithProviders(<Harness spy={spy} />);
    const add = screen.getByRole('combobox', { name: 'Add a column' });
    // name, type and description are fixed columns, never offered
    expect([...add.options].map(o => o.value)).toEqual(['', 'enabled', 'ext.owner']);
    fireEvent.change(add, { target: { value: 'ext.owner' } });
    expect(spy).toHaveBeenLastCalledWith({ resourceColumns: ['ext.owner'] });
    expect([...screen.getByRole('combobox', { name: 'Add a column' }).options].map(o => o.value)).toEqual(['', 'enabled']);
    fireEvent.click(screen.getByRole('button', { name: /^Remove column/ }));
    expect(spy).toHaveBeenLastCalledWith({ resourceColumns: [] });
  });

  it('hides the add picker once every attribute is a column', () => {
    renderWithProviders(<Harness initial={{ resourceColumns: ['enabled', 'ext.owner'] }} />);
    expect(screen.queryByRole('combobox', { name: 'Add a column' })).toBeNull();
  });

  it('sorts the rows: first level on the name, change it to tags, flip it, add and remove a level', () => {
    const spy = vi.fn();
    renderWithProviders(<Harness spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Sort rows' }));
    expect(spy).toHaveBeenLastCalledWith({ resourceSort: [{ attribute: 'displayName', dir: 'asc' }] });

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort rows by' }), { target: { value: 'contexts' } });
    expect(spy).toHaveBeenLastCalledWith({ resourceSort: [{ attribute: 'contexts', dir: 'asc' }] });

    fireEvent.click(screen.getByRole('button', { name: 'A→Z' }));
    expect(spy).toHaveBeenLastCalledWith({ resourceSort: [{ attribute: 'contexts', dir: 'desc' }] });

    fireEvent.click(screen.getByRole('button', { name: '+ Add level' }));
    expect(spy.mock.lastCall[0].resourceSort).toHaveLength(2);
    expect(spy.mock.lastCall[0].resourceSort[1]).toEqual({ attribute: 'displayName', dir: 'asc' });

    fireEvent.click(screen.getByRole('button', { name: 'Remove sort level 1' }));
    expect(spy).toHaveBeenLastCalledWith({ resourceSort: [{ attribute: 'displayName', dir: 'asc' }] });
  });

  it('stops offering levels at three', () => {
    renderWithProviders(<Harness initial={{ resourceSort: [
      { attribute: 'displayName', dir: 'asc' }, { attribute: 'contexts', dir: 'asc' }, { attribute: 'enabled', dir: 'asc' },
    ] }} />);
    expect(screen.queryByRole('button', { name: '+ Add level' })).toBeNull();
  });

  it('keeps a saved sort on an attribute the column list no longer has', () => {
    renderWithProviders(<Harness initial={{ resourceSort: [{ attribute: 'ext.gone', dir: 'asc' }] }} columns={[]} />);
    expect(screen.getByRole('combobox', { name: 'Sort rows by' })).toHaveValue('ext.gone');
  });
});
