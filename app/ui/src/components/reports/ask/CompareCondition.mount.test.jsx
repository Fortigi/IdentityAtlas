// @vitest-environment jsdom
//
// "has [exactly the same] [members] as [group] '[name]'" — the comparison row
// of the report definition. Its helpers are unit-tested in
// CompareCondition.test.js; what this pins down is the row itself:
//   • it reads as that sentence, with one labelled control per blank
//   • choosing "mostly the same (≥ %)" opens the similarity box and seeds it,
//     and leaving that measure closes the box and drops the number again
//   • switching the compared relation re-picks the reference entity when the
//     current one can no longer be compared, and keeps it when it can
//   • ANY edit to the reference clears the resolved id and type, so the server
//     resolves the typed name again instead of trusting a stale match
//   • the name box only asks the lookup endpoint from two characters on, and
//     offers what came back as datalist suggestions
//   • a resolved reference says so, and an unresolved one says nothing
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, makeAuthFetch, fireEvent, screen, waitFor, userEvent } from '@ui/test-utils/renderWithProviders';
import CompareCondition from './CompareCondition';

const rel = (name, label, target, cardinality = 'many') => ({ name, label, target, cardinality });

// Shaped like GET /api/nl-reports/catalog. A group's members can be compared
// with another group or with a business role (same table), never with a user —
// which is what makes the reference-entity re-pick below observable.
const CATALOG = {
  compareMeasures: {
    identical: 'exactly the same',
    containsAll: 'contains all of',
    similar: 'mostly the same (≥ %)',
  },
  entities: {
    group: {
      label: 'Group',
      table: 'Resources',
      compareRelations: ['members', 'owners'],
      relations: [rel('members', 'Members', 'account'), rel('owners', 'Owners', 'user')],
    },
    businessRole: {
      label: 'Business role',
      table: 'Resources',
      compareRelations: ['members'],
      relations: [rel('members', 'Members', 'account')],
    },
    user: { label: 'User', table: 'Principals', compareRelations: [], relations: [rel('owners', 'Owners', 'user')] },
    account: { label: 'Account', table: 'Principals', compareRelations: [], relations: [] },
  },
};

const CONDITION = {
  type: 'compare',
  measure: 'identical',
  relation: 'members',
  reference: { entity: 'group', name: '' },
};

const RemoveButton = ({ onRemove }) => <button type="button" onClick={onRemove}>Remove condition</button>;

function render(condition = CONDITION, { authFetch = makeAuthFetch({}) } = {}) {
  const onChange = vi.fn();
  const onRemove = vi.fn();
  renderWithProviders(
    <CompareCondition entity="group" condition={condition} catalog={CATALOG}
      onChange={onChange} onRemove={onRemove} RemoveButton={RemoveButton} />,
    { auth: { authFetch } },
  );
  return { onChange, onRemove, authFetch };
}

describe('CompareCondition', () => {
  it('reads as a sentence, with one labelled control per blank', () => {
    render();
    expect(screen.getByText('has')).toBeInTheDocument();
    expect(screen.getByText('as')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Comparison' })).toHaveValue('identical');
    expect(screen.getByRole('combobox', { name: 'Compared relation' })).toHaveValue('members');
    // Labelled with the relation's own label from the catalog, not its name.
    expect(screen.getByRole('option', { name: 'Members' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Reference type' })).toHaveValue('group');
    // A combobox, not a textbox: the name box carries the lookup datalist.
    expect(screen.getByRole('combobox', { name: 'Reference name' })).toHaveValue('');
    // No similarity box until the measure asks for one.
    expect(screen.queryByRole('spinbutton', { name: /similarity/i })).toBeNull();
  });

  it('seeds a similarity percentage with the measure that needs one, and drops it again', async () => {
    const { onChange } = render();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Comparison' }), 'similar');
    expect(onChange).toHaveBeenCalledWith({ ...CONDITION, measure: 'similar', minSimilarity: 80 });

    // Rendered with that measure, the box is there and holds the seeded value.
    const similar = { ...CONDITION, measure: 'similar', minSimilarity: 90 };
    const second = render(similar);
    const box = screen.getByRole('spinbutton', { name: 'Minimum similarity percentage' });
    expect(box).toHaveValue(90);
    // One change event, not keystrokes: the box is controlled by the parent,
    // which this test deliberately does not re-render.
    fireEvent.change(box, { target: { value: '55' } });
    // A number, not the string the box holds — the compiler is given a number.
    expect(second.onChange).toHaveBeenLastCalledWith({ ...similar, minSimilarity: 55 });

    // Leaving the measure takes the number with it — a stale minSimilarity
    // would be sent to a compiler that no longer accepts one.
    await userEvent.selectOptions(screen.getAllByRole('combobox', { name: 'Comparison' })[1], 'identical');
    expect(second.onChange).toHaveBeenLastCalledWith({ ...CONDITION, measure: 'identical' });
  });

  it('re-picks the reference entity only when the new relation cannot keep it', async () => {
    // Owners reach Principals, which neither group nor business role is — so
    // the reference must move to the first entity that does have owners.
    const { onChange } = render();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Compared relation' }), 'owners');
    expect(onChange).toHaveBeenCalledWith({
      ...CONDITION, relation: 'owners', reference: { entity: 'group', name: '' },
    });

    // Back the other way, with a reference that IS still comparable: kept.
    const onOwners = { ...CONDITION, relation: 'owners', reference: { entity: 'businessRole', name: 'Finance' } };
    const second = render(onOwners);
    await userEvent.selectOptions(screen.getAllByRole('combobox', { name: 'Compared relation' })[1], 'members');
    expect(second.onChange).toHaveBeenCalledWith({
      ...onOwners, relation: 'members', reference: { entity: 'businessRole', name: 'Finance' },
    });
  });

  it('clears the resolved id and type on any edit to the reference', async () => {
    const resolved = { ...CONDITION, reference: { entity: 'group', name: 'Finance', id: 'g1', type: 'Group' } };
    const { onChange } = render(resolved);
    // A resolved reference says so, with the matched type as the hover hint.
    expect(screen.getByTitle('Group')).toHaveTextContent('✓ found');

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Reference type' }), 'businessRole');
    expect(onChange).toHaveBeenCalledWith({
      ...resolved, reference: { entity: 'businessRole', name: 'Finance' },
    });
    // The id and the type are gone, not merely overwritten.
    const sent = onChange.mock.calls[0][0].reference;
    expect(sent).not.toHaveProperty('id');
    expect(sent).not.toHaveProperty('type');
  });

  it('says nothing about a reference that has not been resolved', () => {
    render({ ...CONDITION, reference: { entity: 'group', name: 'Finance' } });
    expect(screen.queryByText('✓ found')).toBeNull();
  });

  it('asks the lookup endpoint from two characters on, and offers what it returns', async () => {
    const one = makeAuthFetch({ '/api/nl-reports/lookup': { data: [] } });
    render({ ...CONDITION, reference: { entity: 'group', name: 'F' } }, { authFetch: one });
    // One character is not a search — the endpoint is left alone.
    expect(one).not.toHaveBeenCalled();

    const authFetch = makeAuthFetch({
      '/api/nl-reports/lookup': { data: [{ id: 'g1', name: 'Finance — All', type: 'Group' }] },
    });
    render({ ...CONDITION, reference: { entity: 'group', name: ' Fi ' } }, { authFetch });
    await waitFor(() => expect(authFetch).toHaveBeenCalled());
    // The trimmed term and the reference's own entity go to the endpoint.
    expect(authFetch.mock.calls[0][0]).toContain('entity=group');
    expect(authFetch.mock.calls[0][0]).toContain('q=Fi');
    // A <datalist> option is not in the accessibility tree, so it is read off
    // the list the name box points at.
    const list = () => document.getElementById(screen.getAllByRole('combobox', { name: 'Reference name' })[1].getAttribute('list'));
    await waitFor(() => expect(list().querySelectorAll('option')).toHaveLength(1));
    const [suggestion] = list().querySelectorAll('option');
    expect(suggestion).toHaveValue('Finance — All');
    expect(suggestion).toHaveTextContent('Group');
  });

  it('hands the remove control the row it belongs to', async () => {
    const { onRemove } = render();
    await userEvent.click(screen.getByRole('button', { name: 'Remove condition' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
