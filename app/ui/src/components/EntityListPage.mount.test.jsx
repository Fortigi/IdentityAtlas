// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  renderWithProviders,
  makeAuthFetch,
  jsonResponse,
  screen,
  waitFor,
  fireEvent,
  within,
} from '@ui/test-utils/renderWithProviders';
import EntityListPage from '@ui/components/EntityListPage';

const LIST = '/api/users';
const COLUMNS = '/api/users/columns';

// useEntityPage persists filters/sort to sessionStorage — isolate each test.
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });

function renderPage(authFetch) {
  return renderWithProviders(
    <EntityListPage
      title="Users"
      entityType="user"
      listEndpoint={LIST}
      columnsEndpoint={COLUMNS}
      tagFilterKey="__userTag"
      tableColumns={[{ key: 'displayName', label: 'Name' }]}
      fieldLabels={{}}
      renderEntityCell={(item) => <td>{item.displayName}</td>}
      searchPlaceholder="Search"
      onOpenDetail={() => {}}
    />,
    { auth: { authFetch } }
  );
}

describe('EntityListPage extended search', () => {
  it('shows a "Matched on" column only while an extended search is running', async () => {
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS) || s.includes('/api/tags')) return [];
      if (s.includes(LIST)) {
        return s.includes('extendedSearch=true')
          ? { data: [{ id: '1', displayName: 'Jan', matchedOn: ['mobilePhone', 'employeeOrgData.costCenter'] }], total: 1 }
          : { data: [{ id: '1', displayName: 'Jan' }], total: 1 };
      }
      return undefined;
    });
    renderPage(af);
    expect(await screen.findByText('Jan')).toBeInTheDocument();
    expect(screen.queryByText('Matched on')).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'All attributes' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: '0612345678' } });

    expect(await screen.findByText('Mobile phone, Employee org data › Cost center')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Matched on' })).toBeInTheDocument();
  });
});

describe('EntityListPage selection', () => {
  it('selects a row by its checkbox or by clicking the row, and Clear selection empties it', async () => {
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS) || s.includes('/api/tags')) return [];
      if (s.includes(LIST)) return { data: [{ id: '1', displayName: 'Jan' }, { id: '2', displayName: 'Piet' }], total: 2 };
      return undefined;
    });
    renderPage(af);
    const jan = await screen.findByRole('checkbox', { name: 'Select Jan' });
    const piet = screen.getByRole('checkbox', { name: 'Select Piet' });
    fireEvent.click(jan);
    expect(jan).toBeChecked();
    expect(piet).not.toBeChecked();
    // A click anywhere on the row toggles it too.
    fireEvent.click(screen.getByText('Piet'));
    expect(piet).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(jan).not.toBeChecked();
    expect(piet).not.toBeChecked();
  });

  it('opens the new-tag form from the tag bar and closes it on Cancel', async () => {
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS) || s.includes('/api/tags')) return [];
      if (s.includes(LIST)) return { data: [{ id: '1', displayName: 'Jan' }], total: 1 };
      return undefined;
    });
    renderPage(af);
    await screen.findByText('Jan');
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ New Tag' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });
});

describe('EntityListPage pagination', () => {
  it('clicking Next does not crash when the endpoint omits total on later pages', async () => {
    // Mirrors the real list endpoints: total is returned only on page 1 (offset 0);
    // later pages send total:null to skip a redundant COUNT. Regression guard for
    // the `null.toLocaleString()` crash that broke the Next button.
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS)) return [];
      if (s.includes('/api/tags')) return [];
      if (s.includes(LIST)) {
        const offset = new URLSearchParams(s.split('?')[1] || '').get('offset');
        return offset === '0'
          ? { data: [{ id: '1', displayName: 'Bob' }], total: 250 }
          : { data: [{ id: '2', displayName: 'Al' }], total: null };
      }
      return undefined;
    });

    renderPage(af);

    // Page 1 renders with the total and pager.
    expect(await screen.findByText('250 total')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    // The search box carries an accessible name (aria-label) — #761.
    expect(screen.getByRole('textbox', { name: 'Search' })).toBeInTheDocument();

    // Click Next → offset=100 → response has total:null. Pre-fix this threw.
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => expect(screen.getByText('Page 2 of 3')).toBeInTheDocument());
    // Total is preserved (still a number), header + pager still render.
    expect(screen.getByText('250 total')).toBeInTheDocument();
    expect(screen.getByText('Al')).toBeInTheDocument();
  });

  it('renders tag pills with a contrast-safe colour, not the old alpha hack (#759)', async () => {
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS)) return [];
      if (s.includes('/api/tags')) return [{ id: 't1', name: 'Prod', color: '#1d4ed8', assignmentCount: 3 }];
      if (s.includes(LIST)) return { data: [{ id: '1', displayName: 'Bob' }], total: 1 };
      return undefined;
    });

    renderPage(af);

    const pill = await screen.findByTitle(/tagged — click to filter/i);
    const style = pill.getAttribute('style') || '';
    expect(style).toMatch(/background-color/);
    // The retired hack rendered `background-color: #1d4ed820` (8-digit alpha hex);
    // tagPillStyle emits a solid tint + an AA-safe text colour instead.
    expect(style).not.toContain('#1d4ed820');
  });

  it('renders a row whose entity carries tags without crashing (#762)', async () => {
    // Regression guard: the extracted EntityListTable renders per-row tag pills via
    // tagPillStyle(t.color, isDark). isDark was declared only in the parent and was
    // not threaded into the child, so rendering any *tagged row* threw
    // `ReferenceError: isDark is not defined`. The other tests never tripped it
    // because their list items had no `tags`; this one gives the item a tag.
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS)) return [];
      if (s.includes('/api/tags')) return [];
      if (s.includes(LIST)) {
        return {
          data: [{ id: '1', displayName: 'Bob', tags: [{ id: 'r1', name: 'Prod', color: '#1d4ed8' }] }],
          total: 1,
        };
      }
      return undefined;
    });

    renderPage(af);

    // The row renders (pre-fix this threw during render and hit the error boundary).
    expect(await screen.findByText('Bob')).toBeInTheDocument();
    // The per-row tag pill is styled via tagPillStyle — solid tint, not the alpha hack.
    const rowPill = screen.getByText('Prod');
    const style = rowPill.getAttribute('style') || '';
    expect(style).toMatch(/background-color/);
    expect(style).not.toContain('#1d4ed820');
  });
});

describe('EntityListPage refetching', () => {
  // Sorting re-fetches the page server-side. While that request is in flight the
  // table stays mounted: swapping it for the "Loading users..." line unmounted the
  // column header's button and threw keyboard focus back to the document, so a
  // reader sorting with Enter lost the column after a single press (#1899).
  it('keeps the table and the focused column header while a sort re-fetches', async () => {
    let release;
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS) || s.includes('/api/tags')) return [];
      if (s.includes(LIST)) {
        const rows = { data: [{ id: '1', displayName: 'Jan' }], total: 1 };
        // Hold the sorted request open so the in-flight render is observable.
        if (s.includes('sort=')) return new Promise((resolve) => { release = () => resolve(jsonResponse(rows)); });
        return rows;
      }
      return undefined;
    });

    renderPage(af);
    await screen.findByText('Jan');

    const header = screen.getByRole('columnheader', { name: /Name/ });
    const button = within(header).getByRole('button', { name: /Name/ });
    button.focus();
    fireEvent.click(button);

    // Mid-flight: no loading placeholder, the rows are still there, the header
    // still holds the focus, and the panel says it is busy.
    await waitFor(() => expect(header).toHaveAttribute('aria-sort', 'ascending'));
    expect(screen.queryByText('Loading users...')).toBeNull();
    expect(screen.getByText('Jan')).toBeInTheDocument();
    expect(document.activeElement).toBe(button);
    expect(button.closest('.overflow-x-auto')).toHaveAttribute('aria-busy', 'true');

    release();
    await waitFor(() => expect(button.closest('.overflow-x-auto')).not.toHaveAttribute('aria-busy'));
  });

  it('shows the loading line on the first load, when there is nothing to keep', async () => {
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS) || s.includes('/api/tags')) return [];
      if (s.includes(LIST)) return new Promise(() => {});   // never resolves
      return undefined;
    });

    renderPage(af);
    expect(await screen.findByText('Loading users...')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('EntityListPage table wrapper (#758)', () => {
  it('wraps the table in a horizontally-scrolling container, not overflow-hidden', async () => {
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS)) return [];
      if (s.includes('/api/tags')) return [];
      if (s.includes(LIST)) return { data: [{ id: '1', displayName: 'Bob' }], total: 1 };
      return undefined;
    });

    const { container } = renderPage(af);
    await screen.findByText('Bob');

    const wrapper = container.querySelector('table').closest('.overflow-x-auto');
    expect(wrapper).toBeTruthy();
    expect(wrapper.className).not.toMatch(/overflow-hidden/);
  });
});

describe('EntityListPage width', () => {
  it('does not cap the page width, so added columns use the screen before they scroll', async () => {
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS) || s.includes('/api/tags')) return [];
      if (s.includes(LIST)) return { data: [{ id: '1', displayName: 'Bob' }], total: 1 };
      return undefined;
    });
    const { container } = renderPage(af);
    await screen.findByText('Bob');

    expect(container.querySelector('[class*="max-w-"]')).toBeNull();
  });
});

describe('EntityListPage error state (audit H6)', () => {
  it('shows a distinct error panel (not the empty state) when the list fetch fails, and recovers on Retry', async () => {
    let listCalls = 0;
    const af = makeAuthFetch((url) => {
      const s = String(url);
      if (s.includes(COLUMNS)) return [];
      if (s.includes('/api/tags')) return [];
      if (s.includes(LIST)) {
        listCalls += 1;
        // Fail the first load (HTTP 500), succeed on the retry.
        return listCalls === 1
          ? jsonResponse({ error: 'boom' }, { ok: false, status: 500 })
          : { data: [{ id: '1', displayName: 'Bob' }], total: 1 };
      }
      return undefined;
    });

    renderPage(af);

    // A failed load surfaces a distinct error panel — NOT the empty state it
    // used to be indistinguishable from.
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Couldn.t load users/i);
    expect(screen.queryByText(/No users (yet|match)/i)).not.toBeInTheDocument();

    // Retry re-fetches; the second response succeeds and the row renders.
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Bob')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('EntityListPage empty state (audit H-12 / #760)', () => {
  const emptyRoutes = () => makeAuthFetch((url) => {
    const s = String(url);
    if (s.includes(COLUMNS)) return [];
    if (s.includes('/api/tags')) return [];
    if (s.includes(LIST)) return { data: [], total: 0 };
    return undefined;
  });

  it('shows an onboarding EmptyState whose next action navigates to Admin → Crawlers', async () => {
    window.location.hash = '';
    renderPage(emptyRoutes());
    // The shared EmptyState (not a bare "No users found." dead-end) with a real action.
    expect(await screen.findByText('No users yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add a crawler/i }));
    expect(window.location.hash).toContain('admin?sub=crawlers');
  });

  it('switches to a filter-aware EmptyState with "Clear filters" when a search matches nothing', async () => {
    renderPage(emptyRoutes());
    await screen.findByText('No users yet');

    // Typing a search flips hasAnyFilter → the message and action change.
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'zzz' } });
    expect(await screen.findByText('No users match your filters')).toBeInTheDocument();

    // Clearing filters returns to the unfiltered onboarding state.
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByText('No users yet')).toBeInTheDocument();
  });
});

describe('EntityListPage tags', () => {
  const TAGS = [
    { id: 't1', name: 'VIP', color: '#3b82f6', assignmentCount: 2, mine: true, createdBy: 'ann@example.com', usedIn: [] },
    { id: 't2', name: 'Finance', color: '#ef4444', assignmentCount: 7, mine: false, createdBy: 'bob@example.com',
      usedIn: [{ kind: 'matrix', id: 'm1', name: 'Finance matrix' }] },
  ];
  const routes = (calls = []) => makeAuthFetch((url, opts) => {
    const s = String(url);
    calls.push({ url: s, method: opts?.method || 'GET' });
    if (s.includes(COLUMNS)) return [];
    if (s.includes('/api/tags')) return opts?.method === 'DELETE' ? { ok: true } : TAGS;
    if (s.includes(LIST)) return { data: [{ id: '1', displayName: 'Jan' }], total: 1 };
    return undefined;
  });

  it('filters the list on a tag from the bar, and clears it on the second click', async () => {
    const calls = [];
    renderPage(routes(calls));
    fireEvent.click(await screen.findByText('VIP'));
    await waitFor(() => expect(calls.some(c => c.url.includes(encodeURIComponent('"__userTag":"VIP"')))).toBe(true));

    const before = calls.length;
    fireEvent.click(screen.getByTitle('2 users tagged — click to filter'));
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
    expect(calls.at(-1).url).not.toContain('__userTag');
  });

  it('opens the tag overview, and deleting a tag there names what still uses it', async () => {
    const calls = [];
    renderPage(routes(calls));
    await screen.findByText('VIP');
    expect(screen.queryByText('Finance')).toBeNull(); // someone else's: behind the toggle

    fireEvent.click(screen.getByRole('button', { name: 'Manage tags' }));
    expect(screen.getByText('bob@example.com')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete tag Finance' }));
    expect(await screen.findByText(/"Finance" is used in 1 saved matrix: "Finance matrix"\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE' && c.url.endsWith('/api/tags/t2'))).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('bob@example.com')).toBeNull();
  });
});

describe('EntityListPage — converting a tag', () => {
  it('converts from the overview, drops the filter on that tag, and reloads the tags', async () => {
    let tags = [{ id: 't1', name: 'VIP', color: '#3b82f6', assignmentCount: 2, mine: true, usedIn: [] }];
    const calls = [];
    const af = makeAuthFetch((url, opts) => {
      const s = String(url);
      calls.push(s);
      if (s.includes(COLUMNS)) return [];
      if (s.endsWith('/conversion')) return { id: 't1', name: 'VIP', targetType: 'Principal', memberCount: 2, hasChildren: false, usedIn: [],
        options: [{ to: 'OrganizationalUnit', allowed: true, memberKinds: ['Principal'] }] };
      if (s.endsWith('/convert') && opts?.method === 'POST') { tags = []; return { id: 't1', displayName: 'VIP', contextCategory: 'OrganizationalUnit' }; }
      if (s.includes('/api/tags')) return tags;
      if (s.includes(LIST)) return { data: [{ id: '1', displayName: 'Jan' }], total: 1 };
      return undefined;
    });
    renderPage(af);
    fireEvent.click(await screen.findByTitle('2 users tagged — click to filter')); // filter on the tag
    fireEvent.click(screen.getByRole('button', { name: 'Manage tags' }));
    fireEvent.click(screen.getByRole('button', { name: 'Convert tag VIP' }));
    fireEvent.click(await screen.findByRole('radio', { name: /^Organisation unit/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Convert' }));

    expect(await screen.findByText('"VIP" is no longer a tag. You find it under Contexts → Organisation')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTitle('2 users tagged — click to filter')).toBeNull());
    expect(screen.queryByText('Convert tag "VIP"')).toBeNull(); // wizard closed
    await waitFor(() => expect(calls.at(-1)).not.toContain('__userTag'));
  });
});

describe('EntityListPage columns picker', () => {
  const TABLE = [
    { key: 'displayName', label: 'Name' },
    { key: 'department', label: 'Department', renderCell: (i) => <td>{i.department}</td> },
  ];

  function renderWithColumns(authFetch) {
    return renderWithProviders(
      <EntityListPage
        title="Users"
        entityType="user"
        listEndpoint={LIST}
        columnsEndpoint={COLUMNS}
        tagFilterKey="__userTag"
        tableColumns={TABLE}
        fieldLabels={{}}
        renderEntityCell={(item) => <td>{item.displayName}</td>}
        searchPlaceholder="Search"
        onOpenDetail={() => {}}
      />,
      { auth: { authFetch } }
    );
  }

  const listUrls = [];
  const af = () => makeAuthFetch((url) => {
    const s = String(url);
    if (s.includes(COLUMNS)) return [{ column: 'city', values: ['Utrecht'] }, { column: '__userTag', values: ['VIP'] }];
    if (s.includes('/api/tags')) return [];
    if (s.includes(LIST)) {
      listUrls.push(s);
      const cols = new URLSearchParams(s.split('?')[1]).get('columns');
      return { data: [{ id: '1', displayName: 'Jan', department: 'IT', ...(cols ? { columns: { city: 'Utrecht' } } : {}) }], total: 1 };
    }
    return undefined;
  });

  beforeEach(() => { listUrls.length = 0; });

  it('adds a filter field as a column, fetched from the API, and hides a default one', async () => {
    renderWithColumns(af());
    expect(await screen.findByText('IT')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'City' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    // The tag field is not offered — the Tags column is always there.
    expect(screen.queryByRole('checkbox', { name: /User Tag/ })).toBeNull();
    fireEvent.click(await screen.findByRole('checkbox', { name: /City/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Department/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(await screen.findByText('Utrecht')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'City' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Department/ })).toBeNull();
    expect(screen.queryByText('IT')).toBeNull();
    expect(decodeURIComponent(listUrls.at(-1))).toContain('columns=["city"]');
    expect(JSON.parse(localStorage.getItem('iatlas.list.user.columns'))).toEqual(['city']);
  });

  it('gives an added column header a minimum width; a default header has none', async () => {
    localStorage.setItem('iatlas.list.user.columns', JSON.stringify(['department', 'city']));
    renderWithColumns(af());
    const added = await screen.findByRole('columnheader', { name: 'City' });
    expect(added.className).toMatch(/\bmin-w-\[8rem\]/);
    expect(screen.getByRole('columnheader', { name: /Department/ }).className).not.toMatch(/min-w/);
  });

  it('an added column sorts on the server like a default one, and twice turns it round', async () => {
    localStorage.setItem('iatlas.list.user.columns', JSON.stringify(['department', 'city']));
    renderWithColumns(af());
    // The stored choice is sent on the first fetch, before the fields load.
    await waitFor(() => expect(listUrls.length).toBeGreaterThan(0));
    expect(decodeURIComponent(listUrls[0])).toContain('columns=["city"]');
    const city = await screen.findByRole('columnheader', { name: 'City' });
    expect(city).toHaveAttribute('aria-sort', 'none');
    fireEvent.click(within(city).getByRole('button', { name: 'City' }));
    await waitFor(() => expect(listUrls.at(-1)).toMatch(/sort=city&dir=asc/));
    expect(screen.getByRole('columnheader', { name: 'City' })).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(within(screen.getByRole('columnheader', { name: 'City' })).getByRole('button'));
    await waitFor(() => expect(listUrls.at(-1)).toMatch(/sort=city&dir=desc/));
    const department = screen.getByRole('columnheader', { name: /Department/ });
    expect(department).toHaveAttribute('aria-sort', 'none');
    fireEvent.click(within(department).getByRole('button', { name: /Department/ }));
    await waitFor(() => expect(listUrls.some(u => u.includes('sort=department'))).toBe(true));
    expect(screen.getByRole('columnheader', { name: /Department/ })).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByRole('columnheader', { name: 'City' })).toHaveAttribute('aria-sort', 'none');
  });

  it('the Tags column sorts on the server and turns round on a second press', async () => {
    renderWithColumns(af());
    const tags = await screen.findByRole('columnheader', { name: 'Tags' });
    expect(tags).toHaveAttribute('aria-sort', 'none');
    fireEvent.click(within(tags).getByRole('button', { name: 'Tags' }));
    await waitFor(() => expect(listUrls.at(-1)).toMatch(/sort=tags&dir=asc/));
    fireEvent.click(within(screen.getByRole('columnheader', { name: 'Tags' })).getByRole('button'));
    await waitFor(() => expect(listUrls.at(-1)).toMatch(/sort=tags&dir=desc/));
    expect(screen.getByRole('columnheader', { name: 'Tags' })).toHaveAttribute('aria-sort', 'descending');
  });

  it('Reset to default brings the page columns back and stops asking for extras', async () => {
    localStorage.setItem('iatlas.list.user.columns', JSON.stringify(['city']));
    renderWithColumns(af());
    expect(await screen.findByRole('columnheader', { name: 'City' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    expect(await screen.findByText('IT')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'City' })).toBeNull();
    expect(listUrls.at(-1)).not.toContain('columns=');
  });
});

// The scaffold paints from the design tokens (#1899) — no `dark:` counterpart
// anywhere in it, and no second copy of the pager. These assert the classes
// rather than the pixels: the screenshot baselines prove nothing MOVED, and
// cannot tell a token apart from a hand-written class of the same colour.
describe('EntityListPage design tokens', () => {
  const rows = (total) => ({ data: Array.from({ length: Math.min(total, 2) }, (_, i) => (
    { id: String(i + 1), displayName: `User ${i + 1}` })), total });

  const af = (total) => makeAuthFetch((url) => {
    const s = String(url);
    if (s.includes(COLUMNS) || s.includes('/api/tags')) return [];
    if (s.includes(LIST)) return rows(total);
    return undefined;
  });

  it('draws the table chrome from the surface, border and text tokens', async () => {
    const { container } = renderPage(af(2));
    await screen.findByText('User 1');

    const headerRow = container.querySelector('thead tr');
    expect(headerRow.className).toContain('bg-surface-raised');
    expect(headerRow.className).toContain('border-border');
    // One class per colour: a `dark:` variant anywhere in the table the
    // scaffold owns is the sprawl coming back. (The toggles beside the search
    // box are another slice's — #1904's catch-all — so the table is the scope.)
    const panel = container.querySelector('table').closest('.overflow-x-auto');
    expect(panel.className).toContain('border-border');
    expect(panel.innerHTML).not.toMatch(/dark:/);
  });

  it('marks a selected row with the info tint and the selection bar with it too', async () => {
    const { container } = renderPage(af(2));
    await screen.findByText('User 1');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select User 1' }));
    expect(await screen.findByText('1 selected')).toHaveClass('text-info');
    const row = container.querySelector('tbody tr');
    expect(row.className).toContain('bg-info/10');

    // The bar's actions are the shared Button at the bar's own size step.
    const assign = screen.getByRole('button', { name: 'Assign Tag' });
    expect(assign).toHaveClass('bg-primary', 'px-3', 'py-1', 'text-sm');
    expect(screen.getByRole('button', { name: 'Remove Tag' })).toHaveClass('text-danger');
  });

  it('pages through the shared Pagination instead of a second copy of it', async () => {
    renderPage(af(250));
    await screen.findByText('User 1');

    // 250 rows over the hook's page size is more than one page, so the shared
    // pager renders — with its Prev disabled on the first page.
    const prev = await screen.findByRole('button', { name: 'Prev' });
    expect(prev).toBeDisabled();
    expect(prev).toHaveClass('border-border', 'bg-surface', 'px-3', 'py-1', 'text-sm');
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    expect(screen.getByText(/Page 1 of /)).toBeInTheDocument();
  });

  it('renders no pager at all while everything fits on one page', async () => {
    renderPage(af(2));
    await screen.findByText('User 1');
    expect(screen.queryByRole('button', { name: 'Prev' })).toBeNull();
  });
});
