// @vitest-environment jsdom
// The "Upload a list" path of the New context tree wizard, mounted through the
// wizard itself: file → mapping (best guess, overridable, AI-marked) → preview →
// import, and the re-import entry that opens it on a chosen list.
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import NewContextWizard from '@ui/components/contexts/NewContextWizard';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, waitFor, userEvent, within } from '@ui/test-utils/renderWithProviders';

vi.mock('@ui/hooks/useCanBuildContexts', () => ({ useCanBuildContexts: () => false }));

const LISTS = [{ id: 42, displayName: 'Klanten (upload)', fileName: 'klanten.xlsx', uploadedAt: '2026-10-01T10:00:00.000Z' }];
const GUESS = {
  template: 'OrganizationalUnit', listName: 'Klanten', nameColumn: 'Naam', keyColumn: 'Naam',
  ownerColumn: 'Eigenaar', responsibleColumn: null, parentColumn: null,
  memberColumns: [{ column: 'Gebruikers', kind: 'Principal', shape: 'list' }, { column: 'Applicaties', kind: 'Resource', shape: 'list' }],
  attributeColumns: ['Klantnummer', 'Sector'],
};
const ANALYSIS = {
  uploadDraftId: 'draft-1', fileName: 'klanten.csv', rowCount: 2, aiUsed: true, aiFields: ['ownerColumn'],
  columns: ['Klantnummer', 'Naam', 'Sector', 'Eigenaar', 'Gebruikers', 'Applicaties'].map(header => ({ header, samples: [`${header} 1`] })),
  guess: GUESS, existingList: null,
};
const PREVIEW = {
  rowCount: 2, unitCount: 2, trees: [{ name: 'Klanten', kind: 'Principal' }, { name: 'Klanten · Resources', kind: 'Resource' }],
  contexts: { created: 6, updated: 0, unchanged: 0, notInFile: 0 },
  members: { matched: 3, unmatched: 1, ambiguous: 0, unmatchedSamples: [{ kind: 'Principal', value: 'ghost@x.nl', reason: 'not found' }] },
  errors: [], warnings: ['Row 2: the parent "Z" of "Beta" is not in the list, so it goes directly under the root.'], sample: [],
};

function api(overrides = {}) {
  return makeAuthFetch({
    'uploads/analyze': ANALYSIS,
    'uploads/preview': PREVIEW,
    'uploads/apply': jsonResponse({ rootContextId: 'root-1', listId: 42 }, { ok: true, status: 201 }),
    '/api/contexts/uploads': { data: LISTS },
    'context-plugins': { data: [] },
    'systems': { data: [] },
    'contexts?variant=generated': { data: [] },
    ...overrides,
  });
}

function mount(props = {}, authFetch = api()) {
  const cb = { onClose: vi.fn(), onCreated: vi.fn(), ...props };
  renderWithProviders(h(NewContextWizard, { open: true, ...cb }), { auth: { authFetch } });
  return { ...cb, authFetch, user: userEvent.setup() };
}

const bodyOf = (authFetch, path) => JSON.parse(authFetch.mock.calls.find(([u]) => String(u).includes(path))[1].body);
const csvFile = () => new File(['Naam;Eigenaar\nAcme;o@x.nl'], 'klanten.csv', { type: 'text/csv' });

describe('Upload a list', () => {
  it('is the fourth way to start a tree, and its file step needs a file', async () => {
    const { user } = mount();
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    expect(screen.getByText('Your own list of organisation units or applications')).toBeInTheDocument();
    await user.click(screen.getByText('Next ▸'));
    expect(await screen.findByLabelText('List file')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read the file ▸' })).toBeDisabled();
    // The lists uploaded before are offered for an update.
    const picker = screen.getByRole('combobox', { name: 'Update an existing list' });
    expect(within(picker).getByRole('option', { name: /^Klanten · last klanten\.xlsx/ })).toBeInTheDocument();
  });

  it('walks file → mapping → preview → import, with an override of the guess in the body sent', async () => {
    const { user, authFetch, onCreated, onClose } = mount();
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));

    // Mapping: the guess pre-filled, the AI's field marked, every field changeable.
    expect(await screen.findByText(/2 rows in klanten\.csv\. This is a best guess, partly by the AI/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Name' })).toHaveValue('Naam');
    expect(screen.getByRole('combobox', { name: 'Owner' })).toHaveValue('Eigenaar');
    expect(screen.getAllByTitle('Suggested by the AI — change it if it is wrong')).toHaveLength(1);
    expect(screen.getByText('Trees: Klanten and Klanten · Resources.')).toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Key' }), 'Klantnummer');
    await user.click(screen.getByRole('checkbox', { name: /^Sector/ }));
    await user.click(screen.getByRole('button', { name: 'Preview ▸' }));

    // The analyze call carried the file as multipart.
    const analyzeCall = authFetch.mock.calls.find(([u]) => String(u).includes('uploads/analyze'));
    expect(analyzeCall[1].body).toBeInstanceOf(FormData);
    expect(analyzeCall[1].body.get('file').name).toBe('klanten.csv');
    const sent = bodyOf(authFetch, 'uploads/preview');
    expect(sent).toEqual({ uploadDraftId: 'draft-1', mapping: { ...GUESS, keyColumn: 'Klantnummer', attributeColumns: [] } });

    // Preview: counts, members, the unmatched values and the warnings.
    expect(await screen.findByTestId('upload-counts')).toHaveTextContent('6 new · 0 changed · 0 unchanged');
    expect(screen.getByTestId('upload-members')).toHaveTextContent('Members: 3 matched · 1 not found');
    expect(screen.getByText(/ghost@x\.nl/)).toBeInTheDocument();
    expect(screen.getByText(/not in the list, so it goes directly under the root/)).toBeInTheDocument();
    // A new list has nothing to remove.
    expect(screen.queryByRole('checkbox', { name: /Remove units no longer in the file/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith({ id: 'root-1' }));
    expect(onClose).toHaveBeenCalled();
    expect(bodyOf(authFetch, 'uploads/apply')).toMatchObject({ uploadDraftId: 'draft-1', removeMissing: false });
  });

  it('asks what the units are, starting from the guess, and sends the choice', async () => {
    const unitKinds = [{ contextType: 'Department', label: 'Departments' }, { contextType: 'Project', label: 'Projects' }, { contextType: 'OrgUnit', label: 'Other units' }];
    const authFetch = api({ 'uploads/analyze': { ...ANALYSIS, unitKinds, guess: { ...GUESS, unitKind: 'Project' } } });
    const { user } = mount({}, authFetch);
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));

    const kind = await screen.findByRole('combobox', { name: 'The units are' });
    expect(kind).toHaveValue('Project');
    expect(within(kind).getAllByRole('option').map(o => o.textContent)).toEqual(['Departments', 'Projects', 'Other units']);
    await user.selectOptions(kind, 'Department');
    await user.click(screen.getByRole('button', { name: 'Preview ▸' }));
    await waitFor(() => expect(bodyOf(authFetch, 'uploads/preview').mapping.unitKind).toBe('Department'));
  });

  it('without the unit kinds from the server the question is not asked', async () => {
    const { user } = mount();
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    await screen.findByRole('combobox', { name: 'Name' });
    expect(screen.queryByRole('combobox', { name: 'The units are' })).toBeNull();
  });

  it('finding resources by key: the option goes into the mapping sent, and the preview lists what was found', async () => {
    const stats = {
      resources: 3, byKey: 1, byNumber: 1, byName: 1, ambiguous: 1, unitsWith: 2, unitsWithout: 1,
      samples: [{ key: 'PRJ-1', unit: 'Alpha', resource: 'prj_1 site', resourceType: 'Group', how: 'key' }, { key: 'PRJ-2', unit: 'Beta', resource: '2-share', resourceType: 'Folder', how: 'number' }],
      nameSamples: [{ key: 'PRJ-3', unit: 'Kafka platform', resource: 'PRJ-Kafka-Platform', resourceType: 'Group', how: 'name' }],
      ambiguousSamples: [{ resource: 'Customer Portal', resourceType: 'Group' }],
      unitsWithoutSamples: [{ key: 'PRJ-4', unit: 'Delta' }],
    };
    const authFetch = api({ 'uploads/preview': { ...PREVIEW, resources: stats } });
    const { user } = mount({}, authFetch);
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    // The list already has a resources column: finding resources fills that tree, no third one.
    expect(await screen.findByRole('checkbox', { name: "Find each unit's resources by its key" })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Also by name' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: "Find each unit's resources by its key" }));
    await user.click(screen.getByRole('checkbox', { name: 'Also by name' }));
    expect(screen.getByText('Trees: Klanten and Klanten · Resources.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Preview ▸' }));

    expect(bodyOf(authFetch, 'uploads/preview').mapping.findResources).toEqual({ byName: true });
    expect(await screen.findByTestId('upload-resources')).toHaveTextContent('Resources: 3 found for 2 units (1 by key, 1 by number, 1 by name) · 1 unit without · 1 ambiguous');
    const byName = screen.getByTestId('upload-resources-by-name');
    expect(byName).toHaveAttribute('open');
    expect(within(byName).getByText(/PRJ-Kafka-Platform/)).toHaveTextContent('PRJ-Kafka-Platform (Group) → PRJ-3 Kafka platform');
    const byKey = screen.getByTestId('upload-resources-by-key');
    expect(byKey).not.toHaveAttribute('open');
    expect(within(byKey).getByText(/2-share/)).toHaveTextContent('2-share (Folder) → PRJ-2 Beta — by number');
    expect(within(screen.getByTestId('upload-resources-ambiguous')).getByText('Customer Portal')).toBeInTheDocument();
    expect(within(screen.getByTestId('upload-resources-without')).getByText('PRJ-4 — Delta')).toBeInTheDocument();
  });

  it('role names and who answers: typed and chosen per column, sent in the mapping, counted in the preview', async () => {
    const authFetch = api({ 'uploads/preview': { ...PREVIEW, holders: { accountable: 2, responsible: 0 } } });
    const { user } = mount({}, authFetch);
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    // Resources answer for nothing: their choice is off.
    expect(await screen.findByRole('combobox', { name: 'Does Applicaties answer for the unit' })).toBeDisabled();
    await user.type(screen.getByRole('textbox', { name: 'Role of Gebruikers' }), 'Team member');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Does Gebruikers answer for the unit' }), 'Accountable');
    // The guess's Owner column gives the Accountable too: the preview waits until one is cleared.
    expect(screen.getByText('The Accountable comes from the Owner column or from "Gebruikers", not both.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview ▸' })).toBeDisabled();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Owner' }), '');
    await user.click(screen.getByRole('button', { name: 'Preview ▸' }));

    expect(bodyOf(authFetch, 'uploads/preview').mapping.memberColumns[0]).toMatchObject({ column: 'Gebruikers', role: 'Team member', responsibility: 'Accountable' });
    expect(await screen.findByTestId('upload-holders')).toHaveTextContent('Who answers: Accountable for 2 units');
  });

  it('a preview with row errors cannot be imported, and an API refusal shows its reasons', async () => {
    const authFetch = api({
      'uploads/preview': { ...PREVIEW, errors: ['Row 2: the key "K1" is also on row 1 with another name ("A" and "B").'] },
    });
    const { user } = mount({}, authFetch);
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    await user.click(await screen.findByRole('button', { name: 'Preview ▸' }));
    expect(await screen.findByText('These rows stop the import')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  });

  it('the preview shows how members and owners matched, and lists every near miss marked fuzzy', async () => {
    const authFetch = api({
      'uploads/preview': {
        ...PREVIEW,
        members: { ...PREVIEW.members, matched: 5, byName: 3, fuzzy: 1, fuzzySamples: [{ kind: 'Principal', value: 'Bo Sampel', matched: 'Bo Sample' }] },
        owners: {
          matched: 2, byName: 1, fuzzy: 1, unmatched: 1, ambiguous: 0,
          fuzzySamples: [{ kind: 'Principal', value: 'Cy Tset', matched: 'Cy Test' }],
          unmatchedSamples: [{ kind: 'Principal', value: 'Nobody Known', reason: 'not found' }],
        },
      },
    });
    const { user } = mount({}, authFetch);
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    await user.click(await screen.findByRole('button', { name: 'Preview ▸' }));
    expect(await screen.findByTestId('upload-members')).toHaveTextContent('Members: 5 matched (3 by name, 1 fuzzy) · 1 not found');
    expect(screen.getByTestId('upload-owners')).toHaveTextContent('Owners: 2 matched (1 by name, 1 fuzzy) · 1 not found');
    const members = screen.getByTestId('upload-fuzzy-members');
    expect(members).toHaveAttribute('open');
    expect(within(members).getByText(/Bo Sampel → Bo Sample/)).toBeInTheDocument();
    expect(within(members).getByText('fuzzy')).toBeInTheDocument();
    expect(within(screen.getByTestId('upload-fuzzy-owners')).getByText(/Cy Tset → Cy Test/)).toBeInTheDocument();
    expect(screen.getByText('Owners that matched nothing (1)')).toBeInTheDocument();
  });

  it('a preview without owners or near misses shows neither', async () => {
    const { user } = mount();
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    await user.click(await screen.findByRole('button', { name: 'Preview ▸' }));
    expect(await screen.findByTestId('upload-members')).toBeInTheDocument();
    expect(screen.queryByTestId('upload-owners')).toBeNull();
    expect(screen.queryByTestId('upload-fuzzy-members')).toBeNull();
  });

  it('an analyze refusal is shown and the wizard stays on the file step', async () => {
    const authFetch = api({ 'uploads/analyze': jsonResponse({ error: 'The file is empty.' }, { ok: false, status: 400 }) });
    const { user } = mount({}, authFetch);
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    expect(await screen.findByText('The file is empty.')).toBeInTheDocument();
    expect(screen.getByLabelText('List file')).toBeInTheDocument();
  });

  it('offers to update a list of the same name uploaded before, and then sends its id', async () => {
    const authFetch = api({ 'uploads/analyze': { ...ANALYSIS, existingList: { id: 42, listName: 'Klanten', lastFileName: 'klanten.xlsx' } } });
    const { user } = mount({}, authFetch);
    await user.click(await screen.findByRole('button', { name: /^Upload a list/ }));
    await user.click(screen.getByText('Next ▸'));
    await user.upload(await screen.findByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    expect(await screen.findByText(/A list called “Klanten” was uploaded before \(klanten\.xlsx\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update that list' }));
    // An existing list keeps its name.
    expect(screen.getByRole('textbox', { name: 'List name' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Preview ▸' }));
    await screen.findByTestId('upload-counts');
    expect(bodyOf(authFetch, 'uploads/preview').listId).toBe(42);
    // Updating a list offers to remove what the file no longer has.
    await user.click(screen.getByRole('checkbox', { name: /Remove units no longer in the file/ }));
    await user.click(screen.getByRole('button', { name: 'Update the list' }));
    await waitFor(() => expect(bodyOf(authFetch, 'uploads/apply')).toMatchObject({ listId: 42, removeMissing: true }));
  });
});

describe('Re-import from the tree', () => {
  it('opens on the file step with the list chosen and fixed, without a way back to the source cards', async () => {
    const { user, authFetch } = mount({ reimportListId: 42 });
    expect(await screen.findByLabelText('List file')).toBeInTheDocument();
    const picker = screen.getByRole('combobox', { name: 'Update an existing list' });
    await waitFor(() => expect(picker).toHaveValue('42'));
    expect(picker).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await user.upload(screen.getByLabelText('List file'), csvFile());
    await user.click(screen.getByRole('button', { name: 'Read the file ▸' }));
    await screen.findByRole('combobox', { name: 'Name' });
    const fd = authFetch.mock.calls.find(([u]) => String(u).includes('uploads/analyze'))[1].body;
    expect(fd.get('listId')).toBe('42');
  });
});
