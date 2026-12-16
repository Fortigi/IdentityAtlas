// @vitest-environment jsdom
//
// Admin → Audit Log. What this pins down:
//   • the timeline lists events with who, what, the request and how it ended
//   • a row opens to show what was sent; filters and "Show older" ask the API for the right page
//   • the Users view lists people most active first, and a name opens that person's timeline
//   • the settings load, save the chosen level and retention, and show the server's refusal
//   • an empty log and an unreadable log each say so
import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import AuditLogPage from './AuditLogPage';
import {
  renderWithProviders, makeAuthFetch, jsonResponse, screen, userEvent, waitFor, within,
} from '@ui/test-utils/renderWithProviders';

const SETTINGS = { level: 'writes', retentionDays: 180, levels: ['off', 'writes', 'all'] };

const EVENTS = [
  { id: 12, occurredAt: '2026-12-16T10:00:00Z', userName: 'ada@example.com', kind: 'write', method: 'POST', area: 'tags', path: '/api/tags', statusCode: 201, details: { body: { name: 'VIP' } } },
  { id: 11, occurredAt: '2026-12-16T09:59:00Z', userName: 'bob@example.com', kind: 'write', method: 'DELETE', area: 'tags', path: '/api/tags/4', statusCode: 403, details: null },
  { id: 10, occurredAt: '2026-12-16T09:00:00Z', userName: 'ada@example.com', kind: 'signin', method: 'GET', area: 'sign-in', path: '/api/auth-me', statusCode: 200, details: { roles: ['Admin'] } },
];

const USERS = { days: 30, users: [
  { userName: 'ada@example.com', actorType: 'user', total: 40, signins: 3, reads: 30, writes: 7, activeDays: 5, lastSeen: '2026-12-16T10:00:00Z' },
  { userName: 'API key: Power BI', actorType: 'readToken', total: 4, signins: 0, reads: 4, writes: 0, activeDays: 2, lastSeen: '2026-12-10T10:00:00Z' },
] };

// Routes by URL; `events` may be a function of the URL so a test can answer per page or filter.
function render({ events = { events: EVENTS, nextBefore: null }, users = USERS, settings = SETTINGS, put } = {}) {
  const authFetch = makeAuthFetch((url, opts) => {
    if (url.includes('/audit-log/settings')) return opts.method === 'PUT' ? put?.(opts) : settings;
    if (url.includes('/audit-log/users')) return users;
    if (url.includes('/api/admin/audit-log')) return typeof events === 'function' ? events(url) : events;
    return undefined;
  });
  renderWithProviders(h(AuditLogPage), { auth: { authFetch } });
  return authFetch;
}

const urls = (authFetch, part) => authFetch.mock.calls.map(([u]) => u).filter(u => u.includes(part));

describe('AuditLogPage timeline', () => {
  it('lists each event with who, what, the request and how it ended', async () => {
    render();
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('ada@example.com')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Added or ran tags')).toBeInTheDocument();
    expect(within(rows[0]).getByText('POST /api/tags')).toBeInTheDocument();
    expect(within(rows[0]).getByText('OK')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Deleted tags')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Refused (403)')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Changed')).toBeInTheDocument();             // the badge
    expect(within(rows[2]).getAllByText('Signed in')).toHaveLength(2); // the badge and the description
  });

  it('opens a row to show what was sent, and only offers that where something was', async () => {
    render();
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(within(rows[1]).queryByRole('button', { name: 'Details' })).toBeNull();
    await userEvent.click(within(rows[0]).getByRole('button', { name: 'Details' }));
    expect(screen.getByText(/"name": "VIP"/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Hide details' }));
    expect(screen.queryByText(/"name": "VIP"/)).toBeNull();
  });

  it('asks the API again for the kind and the search text chosen', async () => {
    const authFetch = render();
    await screen.findAllByRole('row');
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'write');
    await waitFor(() => expect(urls(authFetch, 'kind=write')).toHaveLength(1));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'tags');
    await waitFor(() => expect(urls(authFetch, 'kind=write&q=tags&limit=100')).toHaveLength(1));
  });

  it('filters on the person whose name is clicked, and stops when the filter is removed', async () => {
    const authFetch = render();
    const rows = (await screen.findAllByRole('row')).slice(1);
    await userEvent.click(within(rows[1]).getByRole('button', { name: 'bob@example.com' }));
    await waitFor(() => expect(urls(authFetch, 'user=bob%40example.com')).toHaveLength(1));
    expect(screen.getByText('Only bob@example.com')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stop filtering on bob@example.com' }));
    await waitFor(() => expect(screen.queryByText('Only bob@example.com')).toBeNull());
  });

  it('appends the older page from where the first one ended', async () => {
    const older = { id: 3, occurredAt: '2026-12-01T09:00:00Z', userName: 'cy@example.com', kind: 'read', method: 'GET', area: 'users', path: '/api/users', statusCode: 200, details: null };
    const authFetch = render({ events: url => (url.includes('before=10') ? { events: [older], nextBefore: null } : { events: EVENTS, nextBefore: 10 }) });
    await userEvent.click(await screen.findByRole('button', { name: 'Show older' }));
    expect(await screen.findByText('cy@example.com')).toBeInTheDocument();
    expect(screen.getByText('Viewed users')).toBeInTheDocument();
    expect(screen.getByText('Viewed')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
    expect(urls(authFetch, 'before=10')).toEqual(['/api/admin/audit-log?before=10&limit=100']);
  });

  it('says so when nothing was recorded', async () => {
    render({ events: { events: [], nextBefore: null } });
    expect(await screen.findByText('Nothing recorded for this selection')).toBeInTheDocument();
  });

  it('says so when the log cannot be read', async () => {
    render({ events: () => jsonResponse({ error: 'x' }, { ok: false, status: 500 }) });
    expect(await screen.findByText('Could not load the audit log (HTTP 500).')).toBeInTheDocument();
  });

  it('fetches again on Refresh', async () => {
    const authFetch = render();
    await screen.findAllByRole('row');
    const before = urls(authFetch, '/api/admin/audit-log?').length;
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(urls(authFetch, '/api/admin/audit-log?').length).toBe(before + 1));
  });
});

describe('AuditLogPage users', () => {
  it('lists people with their counts, and a name opens that person in the timeline', async () => {
    const authFetch = render();
    await userEvent.click(screen.getByRole('tab', { name: 'Users' }));
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getAllByRole('cell').map(c => c.textContent).slice(0, 6))
      .toEqual(['ada@example.com', '40', '3', '7', '30', '5']);
    expect(within(rows[1]).getByText('API key: Power BI')).toBeInTheDocument();
    expect(urls(authFetch, '/audit-log/users')).toEqual(['/api/admin/audit-log/users?days=30']);

    await userEvent.click(within(rows[0]).getByRole('button', { name: 'ada@example.com' }));
    expect(screen.getByRole('tab', { name: 'Timeline' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(urls(authFetch, 'user=ada%40example.com')).toHaveLength(1));
  });

  it('asks for the period chosen', async () => {
    const authFetch = render();
    await userEvent.click(screen.getByRole('tab', { name: 'Users' }));
    await userEvent.selectOptions(await screen.findByLabelText('Period'), '7');
    await waitFor(() => expect(urls(authFetch, 'days=7')).toHaveLength(1));
  });

  it('says so when nobody was recorded, and when the list cannot be read', async () => {
    render({ users: { days: 30, users: [] } });
    await userEvent.click(screen.getByRole('tab', { name: 'Users' }));
    expect(await screen.findByText('Nobody was recorded in this period')).toBeInTheDocument();
  });

  it('says so when the users cannot be read', async () => {
    render({ users: jsonResponse({ error: 'x' }, { ok: false, status: 500 }) });
    await userEvent.click(screen.getByRole('tab', { name: 'Users' }));
    expect(await screen.findByText('Could not load the users (HTTP 500).')).toBeInTheDocument();
  });
});

describe('AuditLogPage settings', () => {
  it('shows what is stored and saves the level and retention chosen', async () => {
    let sent;
    const authFetch = render({ put: (opts) => { sent = JSON.parse(opts.body); return { ...SETTINGS, ...sent }; } });
    const level = await screen.findByLabelText('Record');
    await waitFor(() => expect(level).toHaveValue('writes'));
    expect(screen.getByLabelText('Keep for (days)')).toHaveValue(180);
    expect(within(level).getAllByRole('option').map(o => o.textContent))
      .toEqual(['Nothing', 'Sign-ins and changes', 'Sign-ins, changes and everything people view']);
    expect(screen.getByText(/Who signed in, and everything that creates/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await userEvent.selectOptions(level, 'all');
    expect(screen.getByText(/Also every page and list people open/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Keep for (days)'));
    await userEvent.type(screen.getByLabelText('Keep for (days)'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Saved');
    expect(sent).toEqual({ level: 'all', retentionDays: 30 });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(authFetch.mock.calls.filter(([, o]) => o?.method === 'PUT')).toHaveLength(1);
  });

  it('does not offer to save a retention that is not a number of days', async () => {
    render();
    const days = await screen.findByLabelText('Keep for (days)');
    await waitFor(() => expect(days).toHaveValue(180));
    await userEvent.clear(days);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.type(days, '4000');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows why the server refused a save', async () => {
    render({ put: () => jsonResponse({ error: 'level must be one of: off, writes, all' }, { ok: false, status: 400 }) });
    const level = await screen.findByLabelText('Record');
    await waitFor(() => expect(level).toHaveValue('writes'));
    await userEvent.selectOptions(level, 'off');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('status')).toHaveTextContent('level must be one of: off, writes, all');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('says so when the settings cannot be read', async () => {
    render({ settings: jsonResponse({ error: 'x' }, { ok: false, status: 500 }) });
    expect(await screen.findByText('Could not load the settings (HTTP 500).')).toBeInTheDocument();
  });
});
