// @vitest-environment jsdom
// The Layout step's "Resource rows" section: extra resource columns, picked in
// the same Columns dialog as the list pages (linked objects included), and the
// order of the resource rows. Both are stored on the matrix filter.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { renderWithProviders, screen, fireEvent, waitFor, within, makeAuthFetch } from '@ui/test-utils/renderWithProviders';
import WizardResourceRowsSection from './WizardResourceRowsSection';
import { resetResourceColumnCatalog } from './useResourceColumnCatalog';

// What /api/resource-columns answers: attributes with values, the fixed matrix
// columns (never offered again), the tag field (part of Contexts), and a
// linked relation with fields one click deeper.
const DISCOVERED = [
  { column: 'displayName', values: ['A'] },
  { column: 'description', values: ['d'] },
  { column: 'resourceType', values: ['Group'] },
  { column: 'visibility', values: ['Private', 'Public'], label: 'Visibility' },
  { column: '__resourceTag', values: ['Hot'] },
  {
    column: 'rel.owners', values: ['1'], label: 'Owners',
    fields: [{ key: 'rel.owners.department', label: 'Department' }, { key: 'rel.owners.email', label: 'Email' }],
  },
];

function Harness({ initial = {}, spy = () => {} }) {
  const [f, setF] = useState({ resourceColumns: [], resourceSort: [], ...initial });
  return (
    <WizardResourceRowsSection
      resourceColumns={f.resourceColumns}
      resourceSort={f.resourceSort}
      onChange={(patch) => { spy(patch); setF(prev => ({ ...prev, ...patch })); }}
    />
  );
}

const authFetch = makeAuthFetch({ '/api/resource-columns': DISCOVERED });
const renderSection = (props) => renderWithProviders(<Harness {...props} />, { auth: { authFetch } });

async function openPicker() {
  fireEvent.click(screen.getByRole('button', { name: /^Columns/ }));
  return screen.findByRole('dialog');
}

beforeEach(() => { resetResourceColumnCatalog(); authFetch.mockClear(); });

describe('WizardResourceRowsSection', () => {
  it('starts with no extra columns and the default row order', () => {
    renderSection();
    expect(screen.getByText(/the rows show name, tags & contexts/)).toBeInTheDocument();
    expect(screen.getByText(/grouped under the business roles/)).toBeInTheDocument();
  });

  it('offers the Resources catalog in the Columns dialog, without the fixed columns or the tags', async () => {
    renderSection();
    const dialog = await openPicker();
    await waitFor(() => expect(within(dialog).getByRole('checkbox', { name: /Visibility/ })).toBeInTheDocument());
    expect(within(dialog).queryByRole('checkbox', { name: /Description/ })).toBeNull();
    expect(within(dialog).queryByRole('checkbox', { name: /Type/ })).toBeNull();
    expect(within(dialog).queryByRole('checkbox', { name: /Hot|Tag/ })).toBeNull();
    expect(authFetch).toHaveBeenCalledWith('/api/resource-columns');
  });

  it('adds a field of a linked object, shows it as a chip with its full name, and removes it', async () => {
    const spy = vi.fn();
    renderSection({ spy });
    const dialog = await openPicker();
    fireEvent.click(await within(dialog).findByRole('button', { name: /Owners/ }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Department/ }));
    expect(spy).toHaveBeenLastCalledWith({ resourceColumns: ['rel.owners.department'] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));

    expect(screen.getByText('Owners › Department')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove column Owners › Department' }));
    expect(spy).toHaveBeenLastCalledWith({ resourceColumns: [] });
  });

  it('unchecking in the dialog removes a column, and Reset clears them all', async () => {
    const spy = vi.fn();
    renderSection({ spy, initial: { resourceColumns: ['visibility', 'rel.owners.email'] } });
    const dialog = await openPicker();
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Visibility/ }));
    expect(spy).toHaveBeenLastCalledWith({ resourceColumns: ['rel.owners.email'] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset to default' }));
    expect(spy).toHaveBeenLastCalledWith({ resourceColumns: [] });
  });

  it('offers the chosen columns as sort keys, labelled from the catalog', async () => {
    renderSection({ initial: { resourceColumns: ['rel.owners.department'] } });
    fireEvent.click(screen.getByRole('button', { name: '+ Sort rows' }));
    const select = screen.getByRole('combobox', { name: 'Sort rows by' });
    await waitFor(() => expect(within(select).getByRole('option', { name: 'Owners › Department' })).toBeInTheDocument());
    expect([...select.options].map(o => o.value)).toEqual(
      ['displayName', 'contexts', 'systemName', 'memberCount', 'resourceType', 'description', 'rel.owners.department']);
  });

  it('sorts the rows: first level on the name, change it to tags, flip it, add and remove a level', () => {
    const spy = vi.fn();
    renderSection({ spy });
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
    renderSection({ initial: { resourceSort: [
      { attribute: 'displayName', dir: 'asc' }, { attribute: 'contexts', dir: 'asc' }, { attribute: 'memberCount', dir: 'asc' },
    ] } });
    expect(screen.queryByRole('button', { name: '+ Add level' })).toBeNull();
  });

  it('keeps a saved sort on a field that is no longer a column', () => {
    renderSection({ initial: { resourceSort: [{ attribute: 'ext.gone', dir: 'asc' }] } });
    expect(screen.getByRole('combobox', { name: 'Sort rows by' })).toHaveValue('ext.gone');
  });
});
