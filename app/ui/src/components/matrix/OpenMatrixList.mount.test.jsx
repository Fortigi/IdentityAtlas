// @vitest-environment jsdom
//
// The matrix tab with nothing on screen: "Open a matrix" (#1202) — the saved
// matrices as a table that can be searched, sorted and tidied up.
import { describe, it, expect, vi, afterEach } from 'vitest';
import OpenMatrixList from './OpenMatrixList';
import { SharedViewContext } from '@ui/contexts/SharedViewContext';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, within, waitFor, userEvent } from '@ui/test-utils/renderWithProviders';

const FILTER = { rowType: 'principal', subject: { include: [], exclude: [] }, resource: { include: [], exclude: [] } };
const NOW = new Date('2026-09-14T12:00:00Z');

const rows = [
  { id: 'sf-1', name: 'Everyone', filter: { ...FILTER, managed: 'gaps' }, isDefault: true, shared: false, recipientCount: 0, mine: false, createdAt: '2026-05-03T08:00:00Z', updatedAt: '2026-09-11T12:00:00Z', openCount: 0, openerCount: 0, health: {"status":"ok","problems":[],"subjectCount":40,"resourceCount":12,"checkedAt":"2026-09-14T10:00:00Z"} },
  // Attributed and unattributed side by side: a table that hard-coded either
  // spelling of the maker or the last-changed label fails one of the two.
  { id: 'sf-2', name: 'HR users', filter: { ...FILTER, rowType: 'identity' }, isDefault: false, shared: true, recipientCount: 3, mine: true, createdBy: 'wim@example.com', createdAt: '2026-06-20T08:00:00Z', updatedAt: '2026-09-14T09:00:00Z', updatedBy: 'anna@example.com', lastOpenedAt: '2026-09-13T12:00:00Z', lastOpenedBy: 'guest@example.com', openCount: 12, openerCount: 3, health: {"status":"broken","problems":["context abc not found — dropped"],"subjectCount":0,"resourceCount":12,"checkedAt":"2026-09-14T10:00:00Z"} },
  { id: 'sf-3', name: 'Finance', filter: FILTER, isDefault: false, shared: false, recipientCount: 0, mine: false, createdBy: 'anna@example.com', createdAt: '2026-04-01T08:00:00Z', updatedAt: '2026-04-01T08:00:00Z', updatedBy: 'anna@example.com', lastOpenedAt: '2026-04-02T12:00:00Z', lastOpenedBy: 'anna@example.com', openCount: 1, openerCount: 1, health: {"status":"empty","problems":[],"subjectCount":0,"resourceCount":12,"checkedAt":"2026-09-14T10:00:00Z"} },
];

const isCheck = url => String(url) === '/api/matrix/saved-filters/check';
const isList = (url, opts) => String(url) === '/api/matrix/saved-filters' && !opts?.method;

// An authFetch whose list reflects the deletes made through it, so a reload
// after a delete shows what the server would.
function deletingFetch({ saved = rows, failIds = [] } = {}) {
  let current = saved;
  return vi.fn(async (url, opts = {}) => {
    if (isList(url, opts)) return jsonResponse(current);
    const id = String(url).split('/').pop();
    if (failIds.includes(id)) return jsonResponse({ error: 'nope' }, { ok: false, status: 500 });
    current = current.filter(row => row.id !== id);
    return jsonResponse(null, { status: 204 });
  });
}

function render({ saved = rows, hasData = true, sharedView = false, authFetch } = {}) {
  const onLoad = vi.fn();
  const onNew = vi.fn();
  const fetcher = authFetch || makeAuthFetch((url) => (String(url).includes('/api/matrix/saved-filters') ? saved : undefined));
  const ui = <OpenMatrixList hasData={hasData} onLoad={onLoad} onNew={onNew} />;
  const result = renderWithProviders(
    sharedView ? <SharedViewContext.Provider value={true}>{ui}</SharedViewContext.Provider> : ui,
    { auth: { authFetch: fetcher } },
  );
  return { ...result, onLoad, onNew, authFetch: fetcher, user: userEvent.setup() };
}

// The matrix names in the order the table shows them.
async function shownNames() {
  const table = await screen.findByRole('table', { name: 'Saved matrices' });
  return within(table).getAllByRole('row').slice(1).map(row => within(row).getAllByRole('button')[0].textContent);
}
const rowOf = name => screen.getByRole('button', { name }).closest('tr');
const deletes = authFetch => authFetch.mock.calls.filter(([, opts]) => opts?.method === 'DELETE').map(([url]) => url);

afterEach(() => vi.useRealTimers());

describe('OpenMatrixList', () => {
  it('shows each saved matrix with its maker, dates, org-default marker, sharing and last change', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    render();
    expect(await shownNames()).toEqual(['Everyone', 'Finance', 'HR users']);

    const everyone = rowOf('Everyone');
    expect(within(everyone).getByText('org default')).toBeInTheDocument();
    expect(within(everyone).queryByText(/Shared with/)).not.toBeInTheDocument();
    // Saved before saves were attributed: no maker is invented, and the
    // last-changed label names the time and stops.
    expect(within(everyone).getByText('Unknown')).toBeInTheDocument();
    expect(within(everyone).getByText('Changed 3d ago')).toBeInTheDocument();
    expect(within(everyone).getByText(/3 May 2026|May 3, 2026/)).toBeInTheDocument();

    const hr = rowOf('HR users');
    expect(within(hr).queryByText('org default')).not.toBeInTheDocument();
    expect(within(hr).getByText('Shared with 3 people')).toBeInTheDocument();
    expect(within(hr).getByText('wim@example.com')).toBeInTheDocument();
    expect(within(hr).getByText('Changed 3h ago by anna@example.com')).toBeInTheDocument();
  });

  it('says when each matrix was last opened and by whom, with the counts behind it on hover', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    render();
    await shownNames();
    const opened = within(rowOf('HR users')).getByText('1d ago by guest@example.com');
    expect(opened).toHaveAttribute('title', 'Opened 12 times by 3 people');
    // Never opened since opens were recorded: says so, and offers no counts.
    const unopened = within(rowOf('Everyone')).getByText('No open recorded');
    expect(unopened).not.toHaveAttribute('title');
  });

  it('says whether each matrix still works, spelling out the reason only where there is a problem', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    render();
    await shownNames();

    const works = within(rowOf('Everyone')).getByText('Works');
    expect(works).toHaveAttribute('title', 'Matches 40 users and 12 resources · checked 2h ago');
    // Fine as it is: the detail stays in the tooltip.
    expect(within(rowOf('Everyone')).queryByText(/Matches 40 users/)).not.toBeInTheDocument();

    expect(within(rowOf('HR users')).getByText('Broken')).toBeInTheDocument();
    expect(within(rowOf('HR users')).getByText('Context abc not found — dropped')).toBeInTheDocument();

    expect(within(rowOf('Finance')).getByText('Empty')).toBeInTheDocument();
    expect(within(rowOf('Finance')).getByText('Matches 0 users and 12 resources · checked 2h ago')).toBeInTheDocument();
  });

  it('reads a row the API sent without a check as not checked', async () => {
    render({ saved: [{ id: 'sf-9', name: 'Legacy', filter: FILTER }] });
    await shownNames();
    expect(within(rowOf('Legacy')).getByText('Not checked')).toHaveAttribute('title', 'Not checked since it was last saved');
  });

  it('sorts on status, worst first, and narrows to the matrices with a problem', async () => {
    const { user } = render();
    await shownNames();
    await user.click(screen.getByRole('button', { name: 'Status' }));
    expect(await shownNames()).toEqual(['HR users', 'Finance', 'Everyone']);

    await user.click(screen.getByRole('checkbox', { name: 'Only with problems' }));
    expect(await shownNames()).toEqual(['HR users', 'Finance']);
  });

  it('checks every matrix on "Check now", shows the tally, and reads the list again', async () => {
    let release;
    const authFetch = vi.fn((url, opts = {}) => {
      if (isCheck(url)) return new Promise((resolve) => { release = () => resolve(jsonResponse({ checked: 3, broken: 1, empty: 1 })); });
      return Promise.resolve(isList(url, opts) ? jsonResponse(rows) : jsonResponse(null, { status: 204 }));
    });
    const { user } = render({ authFetch });
    await shownNames();
    const listReads = () => authFetch.mock.calls.filter(([url, opts]) => isList(url, opts)).length;
    expect(listReads()).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Check now' }));
    // While it runs the button says so and cannot be pressed twice.
    const busy = screen.getByRole('button', { name: 'Checking…' });
    expect(busy).toBeDisabled();
    expect(authFetch.mock.calls.filter(([url]) => isCheck(url)).map(([, opts]) => opts.method)).toEqual(['POST']);

    release();
    expect(await screen.findByText('Checked 3 matrices: 1 broken, 1 empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeEnabled();
    await waitFor(() => expect(listReads()).toBe(2));
  });

  it('says so when the check could not run, and gives the button back', async () => {
    const authFetch = vi.fn(async (url, opts = {}) => {
      if (isCheck(url)) return jsonResponse({ error: 'Failed to check the saved matrices' }, { ok: false, status: 500 });
      return isList(url, opts) ? jsonResponse(rows) : jsonResponse(null, { status: 204 });
    });
    const { user } = render({ authFetch });
    await shownNames();
    await user.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Failed to check the saved matrices')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeEnabled();
  });

  it('reports a clean check as a success', async () => {
    const authFetch = vi.fn(async (url, opts = {}) => {
      if (isCheck(url)) return jsonResponse({ checked: 3, broken: 0, empty: 0 });
      return isList(url, opts) ? jsonResponse(rows) : jsonResponse(null, { status: 204 });
    });
    const { user } = render({ authFetch });
    await shownNames();
    await user.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Checked 3 matrices: all work')).toBeInTheDocument();
  });

  it('narrows to the matrices nobody has opened in 90 days, unrecorded ones included', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const { user } = render();
    await shownNames();
    // Finance was last opened in April, Everyone has no open on record; HR
    // users was opened yesterday and drops out.
    await user.click(screen.getByRole('checkbox', { name: 'Not opened in 90 days' }));
    expect(await shownNames()).toEqual(['Everyone', 'Finance']);
    await user.click(screen.getByRole('checkbox', { name: 'Not opened in 90 days' }));
    expect(await shownNames()).toEqual(['Everyone', 'Finance', 'HR users']);
  });

  it('opens a saved matrix tagged with its id, with its governed toggle handed over separately', async () => {
    const { onLoad, user } = render();
    await user.click(await screen.findByRole('button', { name: 'Everyone' }));
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onLoad).toHaveBeenCalledWith({ ...FILTER, savedFilterId: 'sf-1' }, 'gaps');
  });

  it('starts a new matrix', async () => {
    const { onNew, onLoad, user } = render();
    await user.click(screen.getByRole('button', { name: 'New matrix' }));
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onLoad).not.toHaveBeenCalled();
  });

  it('sorts on a column header, flips on a second click, and says so', async () => {
    const { user } = render();
    await shownNames();
    const header = name => screen.getByRole('columnheader', { name });
    expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');
    expect(header('Created')).toHaveAttribute('aria-sort', 'none');

    await user.click(screen.getByRole('button', { name: 'Created' }));
    // Oldest first — an order the names do not share (Finance was made before
    // Everyone), so this cannot pass on the default sort.
    expect(await shownNames()).toEqual(['Finance', 'Everyone', 'HR users']);
    expect(header('Created')).toHaveAttribute('aria-sort', 'ascending');
    expect(header('Name')).toHaveAttribute('aria-sort', 'none');

    await user.click(screen.getByRole('button', { name: 'Created' }));
    expect(await shownNames()).toEqual(['HR users', 'Everyone', 'Finance']);
    expect(header('Created')).toHaveAttribute('aria-sort', 'descending');
  });

  it('narrows the table by search and by "Only mine", and says when nothing is left', async () => {
    const { user } = render();
    await shownNames();
    const search = screen.getByRole('searchbox', { name: 'Search saved matrices' });

    await user.type(search, 'anna@');
    expect(await shownNames()).toEqual(['Finance', 'HR users']);

    await user.click(screen.getByRole('checkbox', { name: 'Only mine' }));
    expect(await shownNames()).toEqual(['HR users']);

    await user.type(search, 'zzz');
    expect(screen.getByText('No saved matrix matches.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('deletes one matrix after asking, and drops it from the table', async () => {
    const authFetch = deletingFetch();
    const { user } = render({ authFetch });
    await shownNames();
    await user.click(screen.getByRole('button', { name: 'Delete Finance' }));
    expect(screen.getByText(/"Finance" is visible to everyone in the org/)).toBeInTheDocument();
    expect(deletes(authFetch)).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Delete matrix' }));
    await waitFor(async () => expect(await shownNames()).toEqual(['Everyone', 'HR users']));
    expect(deletes(authFetch)).toEqual(['/api/matrix/saved-filters/sf-3']);
    expect(screen.getByText('Deleted "Finance"')).toBeInTheDocument();
  });

  it('leaves a matrix alone when the delete is cancelled', async () => {
    const authFetch = deletingFetch();
    const { user } = render({ authFetch });
    await shownNames();
    await user.click(screen.getByRole('button', { name: 'Delete HR users' }));
    // Shared: the question names the people who would lose their link.
    expect(screen.getByText(/"HR users" is shared\. Shared with 3 people/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(deletes(authFetch)).toEqual([]);
    expect(await shownNames()).toEqual(['Everyone', 'Finance', 'HR users']);
  });

  it('deletes the selected matrices in one go, counting out the shared ones first', async () => {
    const authFetch = deletingFetch();
    const { user } = render({ authFetch });
    await shownNames();
    expect(screen.queryByRole('button', { name: /Delete selected/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Select Finance' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select HR users' }));
    await user.click(screen.getByRole('button', { name: 'Delete selected (2)' }));
    expect(screen.getByText(/These 2 matrices are visible.*1 of them is shared/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete 2 matrices' }));
    await waitFor(async () => expect(await shownNames()).toEqual(['Everyone']));
    expect(deletes(authFetch)).toEqual(['/api/matrix/saved-filters/sf-3', '/api/matrix/saved-filters/sf-2']);
    expect(screen.getByText('Deleted 2 matrices')).toBeInTheDocument();
    // The selection went with the rows: no stale "Delete selected" is left.
    expect(screen.queryByRole('button', { name: /Delete selected/ })).not.toBeInTheDocument();
  });

  it('selects everything listed with the header checkbox, and only what the search still shows', async () => {
    const authFetch = deletingFetch();
    const { user } = render({ authFetch });
    await shownNames();
    const all = screen.getByRole('checkbox', { name: 'Select all listed matrices' });
    await user.click(all);
    expect(screen.getByRole('button', { name: 'Delete selected (3)' })).toBeInTheDocument();
    expect(all).toBeChecked();

    // Searched away, a ticked row no longer counts towards the delete.
    await user.type(screen.getByRole('searchbox', { name: 'Search saved matrices' }), 'finance');
    expect(screen.getByRole('button', { name: 'Delete selected (1)' })).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Select all listed matrices' }));
    expect(screen.queryByRole('button', { name: /Delete selected/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Finance' })).not.toBeChecked();
  });

  it('asks the single-matrix question when one row is selected, and unticking removes it again', async () => {
    const authFetch = deletingFetch();
    const { user } = render({ authFetch });
    await shownNames();
    const finance = screen.getByRole('checkbox', { name: 'Select Finance' });
    await user.click(finance);
    await user.click(finance);
    expect(screen.queryByRole('button', { name: /Delete selected/ })).not.toBeInTheDocument();

    await user.click(finance);
    await user.click(screen.getByRole('button', { name: 'Delete selected (1)' }));
    expect(screen.getByText('Delete this saved matrix?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete matrix' }));
    await waitFor(() => expect(deletes(authFetch)).toEqual(['/api/matrix/saved-filters/sf-3']));
  });

  it('reports how many could not be deleted, and keeps those listed', async () => {
    const authFetch = deletingFetch({ failIds: ['sf-2'] });
    const { user } = render({ authFetch });
    await shownNames();
    await user.click(screen.getByRole('checkbox', { name: 'Select all listed matrices' }));
    await user.click(screen.getByRole('button', { name: 'Delete selected (3)' }));
    await user.click(screen.getByRole('button', { name: 'Delete 3 matrices' }));
    expect(await screen.findByText('Could not delete 1 of 3 matrices.')).toBeInTheDocument();
    await waitFor(async () => expect(await shownNames()).toEqual(['HR users']));
  });

  it('explains what a matrix is when nobody has saved one, and still offers New matrix', async () => {
    render({ saved: [] });
    expect(await screen.findByText(/Nobody has saved a matrix yet/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New matrix' })).toBeInTheDocument();
  });

  it('says it is loading until the list arrives', () => {
    render({ authFetch: vi.fn(() => new Promise(() => {})) });
    expect(screen.getByText('Loading saved matrices…')).toBeInTheDocument();
    expect(screen.queryByText(/Nobody has saved a matrix yet/)).not.toBeInTheDocument();
  });

  it('treats an unreadable list as empty rather than failing', async () => {
    render({ authFetch: makeAuthFetch(() => jsonResponse({ error: 'nope' }, { ok: false, status: 500 })) });
    expect(await screen.findByText(/Nobody has saved a matrix yet/)).toBeInTheDocument();
  });

  it('keeps the "no data" message when the database is empty, without a list', () => {
    const { authFetch } = render({ hasData: false });
    expect(screen.getByText('No data available yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New matrix' })).not.toBeInTheDocument();
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('renders nothing while it is not yet known whether there is data', () => {
    const { container, authFetch } = render({ hasData: null });
    expect(container).toBeEmptyDOMElement();
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('shows a share recipient nothing, and does not fetch the org\'s saved matrices', () => {
    const { container, authFetch } = render({ sharedView: true });
    expect(container).toBeEmptyDOMElement();
    expect(authFetch).not.toHaveBeenCalled();
  });
});
