// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createElement as h } from 'react';
import { act, fireEvent } from '@testing-library/react';
import { renderWithProviders, screen } from '@ui/test-utils/renderWithProviders';
import AccessRoutesCard from './AccessRoutesCard';
import useAccessRoutes, { OPEN_DELAY_MS, CLOSE_DELAY_MS } from './useAccessRoutes';

const ROUTES = {
  resourceId: 'role1',
  principalId: 'u1',
  truncated: false,
  routes: [
    { kind: 'direct', grant: { assignmentType: 'Direct', governed: false }, governed: false, groups: [] },
    {
      kind: 'group', governed: true, eligible: false,
      grant: { assignmentType: 'Direct', governed: false },
      groups: [
        { id: 'gTeam', displayName: 'Team Enabling', assignmentType: 'Direct', governed: true },
        { id: 'gApp', displayName: 'APP-RoleMiners', assignmentType: 'Direct', governed: false, accessible: false },
      ],
    },
  ],
};

const okFetch = (body) => vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));

function Harness({ authFetch, onOpenDetail = vi.fn(), skip = null, rowType }) {
  const r = useAccessRoutes(authFetch, { rowType, skip });
  return h('div', null,
    h('div', { 'data-testid': 'grid', onMouseOver: r.onMouseOver, onMouseOut: r.onMouseOut, onScroll: r.onScroll },
      h('span', { 'data-explain-key': 'role1|u1', 'data-testid': 'badge' }, 'I'),
      h('span', { 'data-explain-key': 'gOuter__nested__role2|u1', 'data-testid': 'nested' }, 'I'),
      h('span', { 'data-testid': 'plain' }, 'D'),
      h('button', { type: 'button', onClick: (e) => r.pin('role1|u1', e.currentTarget) }, 'pin')),
    h(AccessRoutesCard, {
      card: r.card, onClose: r.close, onOpenDetail,
      onMouseEnter: r.onCardEnter, onMouseLeave: r.onCardLeave,
    }));
}

async function hover(el) {
  fireEvent.mouseOver(el);
  await act(async () => { vi.advanceTimersByTime(OPEN_DELAY_MS); });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('access-routes hover card', () => {
  it('shows every route with its group chain after the hover delay', async () => {
    const authFetch = okFetch(ROUTES);
    renderWithProviders(h(Harness, { authFetch }));

    fireEvent.mouseOver(screen.getByTestId('badge'));
    await act(async () => { vi.advanceTimersByTime(OPEN_DELAY_MS - 1); });
    expect(screen.queryByTestId('access-routes-card')).toBeNull();
    expect(authFetch).not.toHaveBeenCalled();

    await act(async () => { vi.advanceTimersByTime(1); });
    expect(authFetch).toHaveBeenCalledWith('/api/resources/role1/access-routes?principalId=u1');
    const card = screen.getByTestId('access-routes-card');
    expect(card).toHaveTextContent('Via 2 routes');
    expect(card).toHaveTextContent('Assigned to this person');
    expect(card).toHaveTextContent('(governed)');
    expect(screen.getByRole('button', { name: 'Team Enabling' })).toBeInTheDocument();
    // The owner may not open the role-holding group: named, not linked.
    expect(screen.queryByRole('button', { name: 'APP-RoleMiners' })).toBeNull();
    expect(screen.getByTestId('no-access-ref')).toHaveTextContent('APP-RoleMiners');
    expect(card).toHaveTextContent('holds the access');
    // A hover card has no close button; it closes when the pointer leaves.
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('opens a group from the card', async () => {
    const onOpenDetail = vi.fn();
    renderWithProviders(h(Harness, { authFetch: okFetch(ROUTES), onOpenDetail }));
    await hover(screen.getByTestId('badge'));
    fireEvent.click(screen.getByRole('button', { name: 'Team Enabling' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'gTeam', 'Team Enabling');
  });

  it('asks about the inner resource of a nested group row', async () => {
    const authFetch = okFetch({ routes: [] });
    renderWithProviders(h(Harness, { authFetch }));
    await hover(screen.getByTestId('nested'));
    expect(authFetch).toHaveBeenCalledWith('/api/resources/role2/access-routes?principalId=u1');
    expect(screen.getByTestId('access-routes-card')).toHaveTextContent('No route found');
  });

  it('closes when the pointer leaves, but not while it is on the card', async () => {
    renderWithProviders(h(Harness, { authFetch: okFetch(ROUTES) }));
    const badge = screen.getByTestId('badge');
    await hover(badge);
    fireEvent.mouseOut(badge);
    fireEvent.mouseEnter(screen.getByTestId('access-routes-card'));
    await act(async () => { vi.advanceTimersByTime(CLOSE_DELAY_MS * 2); });
    expect(screen.getByTestId('access-routes-card')).toBeInTheDocument();

    fireEvent.mouseLeave(screen.getByTestId('access-routes-card'));
    await act(async () => { vi.advanceTimersByTime(CLOSE_DELAY_MS); });
    expect(screen.queryByTestId('access-routes-card')).toBeNull();
  });

  it('fetches a cell once and answers the next hover from memory', async () => {
    const authFetch = okFetch(ROUTES);
    renderWithProviders(h(Harness, { authFetch }));
    const badge = screen.getByTestId('badge');
    await hover(badge);
    fireEvent.mouseOut(badge);
    await act(async () => { vi.advanceTimersByTime(CLOSE_DELAY_MS); });
    await hover(badge);
    expect(screen.getByTestId('access-routes-card')).toHaveTextContent('Via 2 routes');
    expect(authFetch).toHaveBeenCalledTimes(1);
  });

  it('cancels the open when the pointer leaves before the delay', async () => {
    const authFetch = okFetch(ROUTES);
    renderWithProviders(h(Harness, { authFetch }));
    const badge = screen.getByTestId('badge');
    fireEvent.mouseOver(badge);
    fireEvent.mouseOut(badge);
    await act(async () => { vi.advanceTimersByTime(OPEN_DELAY_MS * 2); });
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('ignores elements that name no cell, skipped cells, and a disabled matrix', async () => {
    const authFetch = okFetch(ROUTES);
    const { unmount } = renderWithProviders(h(Harness, { authFetch, skip: (k) => k === 'role1|u1' }));
    await hover(screen.getByTestId('plain'));
    await hover(screen.getByTestId('badge'));
    expect(authFetch).not.toHaveBeenCalled();
    unmount();

    renderWithProviders(h(Harness, { authFetch, rowType: 'identity' }));
    await hover(screen.getByTestId('nested'));
    fireEvent.click(screen.getByRole('button', { name: 'pin' }));
    await act(async () => {});
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('closes a hover card when the grid scrolls, but keeps a pinned one', async () => {
    renderWithProviders(h(Harness, { authFetch: okFetch(ROUTES) }));
    await hover(screen.getByTestId('badge'));
    fireEvent.scroll(screen.getByTestId('grid'));
    expect(screen.queryByTestId('access-routes-card')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'pin' }));
    await act(async () => {});
    fireEvent.scroll(screen.getByTestId('grid'));
    expect(screen.getByTestId('access-routes-card')).toBeInTheDocument();
  });

  it('pins on click: stays open on leave and closes with the button or Escape', async () => {
    renderWithProviders(h(Harness, { authFetch: okFetch(ROUTES) }));
    fireEvent.click(screen.getByRole('button', { name: 'pin' }));
    await act(async () => {});
    const card = screen.getByTestId('access-routes-card');
    fireEvent.mouseLeave(card);
    await act(async () => { vi.advanceTimersByTime(CLOSE_DELAY_MS * 2); });
    expect(screen.getByTestId('access-routes-card')).toBeInTheDocument();
    // Hovering another badge while pinned does not replace the pinned card.
    await hover(screen.getByTestId('nested'));
    expect(screen.getByTestId('access-routes-card')).toHaveTextContent('Via 2 routes');

    fireEvent.keyDown(screen.getByTestId('access-routes-card'), { key: 'Escape' });
    expect(screen.queryByTestId('access-routes-card')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'pin' }));
    await act(async () => {});
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('access-routes-card')).toBeNull();
  });

  it('says so when the routes cannot be loaded, and retries next time', async () => {
    const authFetch = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({}) })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ROUTES });
    renderWithProviders(h(Harness, { authFetch }));
    const badge = screen.getByTestId('badge');

    await hover(badge);
    expect(screen.getByTestId('access-routes-card')).toHaveTextContent('Could not load the routes (403)');
    fireEvent.mouseOut(badge);
    await act(async () => { vi.advanceTimersByTime(CLOSE_DELAY_MS); });

    await hover(badge);
    expect(screen.getByTestId('access-routes-card')).toHaveTextContent('offline');
    fireEvent.mouseOut(badge);
    await act(async () => { vi.advanceTimersByTime(CLOSE_DELAY_MS); });

    await hover(badge);
    expect(screen.getByTestId('access-routes-card')).toHaveTextContent('Via 2 routes');
  });

  it('warns when not every route may be listed, and marks eligible hops', async () => {
    const body = {
      truncated: true,
      routes: [{ kind: 'group', governed: false, eligible: true, grant: {}, groups: [{ id: 'g', displayName: 'PIM group', assignmentType: 'Eligible' }] }],
    };
    renderWithProviders(h(Harness, { authFetch: okFetch(body) }));
    await hover(screen.getByTestId('badge'));
    const card = screen.getByTestId('access-routes-card');
    expect(card).toHaveTextContent('Via 1 route');
    expect(card).toHaveTextContent('(eligible)');
    expect(card).toHaveTextContent('member, eligible');
    expect(card).toHaveTextContent('not every route may be listed');
  });
});
