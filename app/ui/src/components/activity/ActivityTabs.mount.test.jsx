// @vitest-environment jsdom
//
// The two Activity tabs. Every fixture uses a different date per column (last
// seen, refused, counted from, measured on), so a cell that showed the wrong one
// of them would render a different string.

import { describe, it, expect } from 'vitest';
import {
  renderWithProviders, makeAuthFetch, jsonResponse, screen, within, waitFor,
} from '@ui/test-utils/renderWithProviders';
import { ContextOwnerScopeContext } from '@ui/contexts/ContextOwnerScopeContext';
import UserActivityTab from './UserActivityTab';
import ResourceActivityTab from './ResourceActivityTab';
import { formatDate, formatDateOnly } from '@ui/utils/formatters';

const LAST_SEEN = '2026-12-14T10:15:00.000Z';
const REFUSED = '2026-12-09T08:05:00.000Z';
const COUNTED_FROM = '2026-11-12T00:00:00.000Z';
const MEASURED = '2026-12-16T05:00:00.000Z';

const SIGN_INS = { aggregates: [], perApp: [] };

function fetcher(routes, seen = []) {
  return makeAuthFetch((url) => {
    const s = String(url);
    seen.push(s);
    for (const [suffix, body] of Object.entries(routes)) if (s.endsWith(suffix)) return body;
    return undefined;
  });
}

const cells = (row) => within(row).getAllByRole('cell').map(c => c.textContent);

describe('UserActivityTab', () => {
  const resourceRow = {
    resourceId: 'r1', displayName: 'Budget 2027', resourceType: 'Folder', systemName: 'File shares',
    activityType: 'Write', lastSeen: LAST_SEEN, lastRefused: REFUSED, events: 7, refused: 2,
    countedFrom: COUNTED_FROM, measuredAt: MEASURED,
  };

  function renderTab(resources, { ownerScope = null, seen = [], onOpenDetail } = {}) {
    const authFetch = fetcher({ '/activity/resources': resources, '/activity': SIGN_INS }, seen);
    return renderWithProviders(
      <ContextOwnerScopeContext.Provider value={ownerScope}>
        <UserActivityTab userId="user 1/a" authFetch={authFetch} onOpenDetail={onOpenDetail} />
      </ContextOwnerScopeContext.Provider>,
    );
  }

  it('shows the sign-ins and, below them, one row per resource and activity', async () => {
    const seen = [];
    renderTab({ resources: [resourceRow], truncated: false }, { seen });
    const link = await screen.findByText('Budget 2027');
    expect(screen.getByText('Sign-ins')).toBeInTheDocument();
    expect(cells(link.closest('tr'))).toEqual([
      'Budget 2027Folder · File shares',
      'Changed',
      formatDate(LAST_SEEN),
      `7 times since ${formatDateOnly(COUNTED_FROM)}`,
      `2 times, last ${formatDate(REFUSED)}`,
      formatDateOnly(MEASURED),
    ]);
    expect(seen).toContain('/api/user/user%201%2Fa/activity/resources');
    expect(screen.queryByText('Only the most recent rows are shown.')).toBeNull();
  });

  it('says "Not counted" for a source that keeps only the latest moment', async () => {
    renderTab({ resources: [{ ...resourceRow, events: null, countedFrom: null, lastRefused: null, refused: null, systemName: null }], truncated: true });
    const row = (await screen.findByText('Budget 2027')).closest('tr');
    expect(cells(row).slice(3, 5)).toEqual(['Not counted', '—']);
    expect(cells(row)[0]).toBe('Budget 2027Folder');
    expect(screen.getByText('Only the most recent rows are shown.')).toBeInTheDocument();
  });

  it('shows a refusal without a count as a moment only', async () => {
    renderTab({ resources: [{ ...resourceRow, refused: null, lastSeen: null, displayName: null, resourceType: null, systemName: null }], truncated: false });
    const row = (await screen.findByText('r1')).closest('tr');
    expect(cells(row)).toEqual(['r1', 'Changed', '—', `7 times since ${formatDateOnly(COUNTED_FROM)}`, `Last ${formatDate(REFUSED)}`, formatDateOnly(MEASURED)]);
  });

  it('opens the resource from its name', async () => {
    const opened = [];
    renderTab({ resources: [resourceRow], truncated: false }, { onOpenDetail: (...a) => opened.push(a) });
    (await screen.findByText('Budget 2027')).click();
    expect(opened).toEqual([['resource', 'r1', 'Budget 2027']]);
  });

  it('explains what an empty list does and does not mean', async () => {
    renderTab({ resources: [], truncated: false });
    expect(await screen.findByText(/No activity on resources recorded for this account/)).toBeInTheDocument();
  });

  it('falls back to the empty list when the request is refused or fails', async () => {
    renderTab(jsonResponse({ error: 'no' }, { ok: false, status: 500 }));
    expect(await screen.findByText(/No activity on resources recorded/)).toBeInTheDocument();
  });

  it('reads an answer without the list as none, instead of failing', async () => {
    renderTab({ unexpected: true });
    expect(await screen.findByText(/No activity on resources recorded/)).toBeInTheDocument();
  });

  it('does not ask for a colleague\'s activity on a context owner\'s page', async () => {
    const seen = [];
    renderTab({ resources: [resourceRow], truncated: false }, { ownerScope: { contextId: 'c1' }, seen });
    expect(await screen.findByText('No sign-ins recorded.')).toBeInTheDocument();
    expect(seen).toEqual(['/api/user/user%201%2Fa/activity']);
    expect(screen.queryByText('On resources')).toBeNull();
  });
});

describe('ResourceActivityTab', () => {
  const actor = {
    principalId: 'p1', displayName: 'Tessa Jacobs', actorRef: null, activityType: 'Read',
    lastSeen: LAST_SEEN, lastRefused: null, events: 1, refused: null, countedFrom: COUNTED_FROM,
    measuredAt: MEASURED, below: false, resourceCount: 1,
  };
  const coverage = {
    activityType: 'Read', observationKind: 'Events', coveredFrom: COUNTED_FROM, actorsKnown: true,
    scope: 'above', declaredOnName: 'Finance share', note: 'Object access auditing',
  };

  function renderTab(body, { seen = [], onOpenDetail } = {}) {
    const authFetch = fetcher({ '/activity': body }, seen);
    return renderWithProviders(<ResourceActivityTab resourceId="res 1" authFetch={authFetch} onOpenDetail={onOpenDetail} />);
  }

  it('states what is measured before it lists who was active', async () => {
    const seen = [];
    renderTab({ actors: [actor], coverage: [coverage], truncated: false }, { seen });
    const item = await screen.findByText(/Read: measured since/);
    expect(item.textContent).toBe(
      `Read: measured since ${formatDateOnly(COUNTED_FROM)}, counted per day, as part of Finance share (Object access auditing)`,
    );
    expect(cells(screen.getByText('Tessa Jacobs').closest('tr'))).toEqual([
      'Tessa Jacobs', 'Read', formatDate(LAST_SEEN), `once since ${formatDateOnly(COUNTED_FROM)}`, '—', formatDateOnly(MEASURED),
    ]);
    expect(seen).toEqual(['/api/resources/res%201/activity']);
    const headings = screen.getAllByRole('heading').map(h => h.textContent);
    expect(headings.findIndex(h => h.startsWith('What is measured here')))
      .toBeLessThan(headings.findIndex(h => h.startsWith('Who was active')));
  });

  it('says where below the resource the activity was', async () => {
    renderTab({
      actors: [
        { ...actor, below: true, resourceCount: 3 },
        { ...actor, principalId: 'p2', displayName: 'Omar', below: true, resourceCount: 1 },
      ],
      coverage: [{ ...coverage, note: null }],
      truncated: true,
    });
    expect(cells((await screen.findByText('Tessa Jacobs')).closest('tr'))[0]).toBe('Tessa Jacobsin 3 places below');
    expect(cells(screen.getByText('Omar').closest('tr'))[0]).toBe('Omarfurther down');
    expect(screen.getByText('Only the most recent rows are shown.')).toBeInTheDocument();
    expect(screen.getByText(/Read: measured since/).textContent).not.toContain('(');
  });

  it('shows a logged name without an account as text, not as a link', async () => {
    renderTab({
      actors: [
        { ...actor, principalId: null, displayName: null, actorRef: 'LAB\\ghost' },
        { ...actor, principalId: null, displayName: null, actorRef: null, activityType: 'Write' },
      ],
      coverage: [coverage],
      truncated: false,
    });
    const ghost = await screen.findByText('LAB\\ghost');
    expect(ghost.tagName).toBe('SPAN');
    expect(ghost.title).toMatch(/no account with this name/);
    expect(screen.getByText('Unknown account').title).toBe('The source does not say who.');
  });

  it('opens the account from its name', async () => {
    const opened = [];
    renderTab({ actors: [actor], coverage: [coverage], truncated: false }, { onOpenDetail: (...a) => opened.push(a) });
    (await screen.findByText('Tessa Jacobs')).click();
    expect(opened).toEqual([['user', 'p1', 'Tessa Jacobs']]);
  });

  it('calls an empty measured resource unused since measuring started', async () => {
    renderTab({ actors: [], coverage: [coverage], truncated: false });
    expect(await screen.findByText(`No activity seen since ${formatDateOnly(COUNTED_FROM)}, when measuring started.`)).toBeInTheDocument();
  });

  it('does not call an unmeasured resource unused, also when the request fails', async () => {
    renderTab(jsonResponse({ error: 'no' }, { ok: false, status: 403 }));
    expect(await screen.findByText(/No source reports which usage/)).toBeInTheDocument();
    expect(screen.getByText(/this does not mean it is unused/)).toBeInTheDocument();
  });

  it('reads an answer without the lists as nothing measured, instead of failing', async () => {
    renderTab({ unexpected: true });
    expect(await screen.findByText(/No source reports which usage/)).toBeInTheDocument();
    expect(screen.getByText(/this does not mean it is unused/)).toBeInTheDocument();
  });

  it('shows nothing while loading', async () => {
    const authFetch = makeAuthFetch(() => new Promise(() => {}));
    const { container } = renderWithProviders(<ResourceActivityTab resourceId="r" authFetch={authFetch} />);
    await waitFor(() => expect(authFetch).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
