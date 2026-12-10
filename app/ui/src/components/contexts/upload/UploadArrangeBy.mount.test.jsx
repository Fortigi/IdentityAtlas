// @vitest-environment jsdom
// "Arrange the units by" and "Show on each unit" in the upload wizard's mapping
// step: add a level, rename a value's group, change and remove a level, tick a detail.
import { describe, it, expect } from 'vitest';
import { createElement as h, useState } from 'react';
import UploadArrangeBy from './UploadArrangeBy';
import UnitFacts from '../UnitFacts';
import { renderWithProviders, screen, userEvent, within } from '@ui/test-utils/renderWithProviders';

const vals = (...pairs) => pairs.map(([value, count]) => ({ value, count }));
const ANALYSIS = {
  limits: { levels: 2, facts: 1 },
  columns: [
    { header: 'Code', values: null }, { header: 'Name', values: null },
    { header: 'Status', values: vals(['Active', 3], ['Closed', 2]) }, { header: 'Dept', values: vals(['IT', 4]) },
  ],
};
const START = {
  nameColumn: 'Name', keyColumn: 'Code', ownerColumn: null, responsibleColumn: null, parentColumn: null,
  memberColumns: [], attributeColumns: [], levels: [], factColumns: [],
};

// Every mapping the step hands back, the last one being the current state.
const changes = [];
const latestMapping = () => changes.at(-1);
function Harness({ analysis = ANALYSIS, initial = START }) {
  const [mapping, setMapping] = useState(initial);
  const onChange = (next) => { changes.push(next); setMapping(next); };
  return h(UploadArrangeBy, { analysis, mapping, onChange });
}

describe('UploadArrangeBy', () => {
  it('adds a level, renames a group, switches its column, then removes it', async () => {
    const user = userEvent.setup();
    renderWithProviders(h(Harness));
    await user.click(screen.getByRole('button', { name: '+ Add a level' }));
    expect(screen.getByLabelText('Level 1')).toHaveValue('Status');
    expect(screen.getByTestId('level-groups')).toHaveTextContent('Active 3 · Closed 2');

    const closed = screen.getByLabelText('Group of Closed');
    expect(closed).toHaveValue('');
    expect(closed).toHaveAttribute('placeholder', 'Closed');
    await user.type(closed, 'Active');
    expect(latestMapping().levels[0].groups).toEqual({ Closed: 'Active' });
    expect(screen.getByTestId('level-groups')).toHaveTextContent('Active 5');

    await user.click(screen.getByRole('button', { name: '+ Add a level' }));
    expect(screen.queryByRole('button', { name: '+ Add a level' })).toBeNull();
    await user.selectOptions(screen.getByLabelText('Level 2'), 'Dept');
    expect(latestMapping().levels.map(l => l.column)).toEqual(['Status', 'Dept']);

    await user.click(screen.getByRole('button', { name: 'Remove level Status' }));
    expect(latestMapping().levels).toEqual([{ column: 'Dept', groups: null }]);
  });

  it('ticks a detail to show on each unit, up to the limit', async () => {
    const user = userEvent.setup();
    renderWithProviders(h(Harness));
    const facts = within(screen.getByTestId('upload-facts'));
    expect(facts.getByText('At the top of each unit\'s page — status, dates, department. At most 1.')).toBeInTheDocument();
    await user.click(facts.getByLabelText('Show Status on each unit'));
    await user.click(facts.getByLabelText('Show Dept on each unit'));
    expect(latestMapping()).toMatchObject({ factColumns: ['Status'], attributeColumns: ['Status'] });
  });

  it('offers no details when every column is taken', () => {
    renderWithProviders(h(Harness, { analysis: { ...ANALYSIS, columns: ANALYSIS.columns.slice(0, 2) } }));
    expect(screen.queryByTestId('upload-facts')).toBeNull();
    expect(screen.queryByRole('button', { name: '+ Add a level' })).toBeNull();
  });
});

describe('UnitFacts', () => {
  it('shows the ticked details of a unit, and nothing for another context', () => {
    const { unmount } = renderWithProviders(h(UnitFacts, { attrs: { uploadFacts: ['Status'], extendedAttributes: { Status: 'Active' } } }));
    expect(screen.getByTestId('unit-facts')).toHaveTextContent('StatusActive');
    unmount();
    renderWithProviders(h(UnitFacts, { attrs: { extendedAttributes: { Status: 'Active' } } }));
    expect(screen.queryByTestId('unit-facts')).toBeNull();
  });
});
