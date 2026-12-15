// @vitest-environment jsdom
// The units under a grouping: loading, a failed read, none, a cut list, and a
// unit that is plain text where the page may not link.
import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import GroupedUnits from './GroupedUnits';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen } from '@ui/test-utils/renderWithProviders';

const URL = '/api/contexts/g-1/grouped-units';
const mount = (body, openContext) => renderWithProviders(h(GroupedUnits, { contextId: 'g-1', openContext }), { auth: { authFetch: makeAuthFetch((u) => (String(u) === URL ? body : jsonResponse({}, { ok: false, status: 404 }))) } });
const unit = (id, extra = {}) => ({ id, displayName: `Unit ${id}`, members: 2, accountable: [], responsible: [], roles: [], ...extra });

describe('GroupedUnits', () => {
  it('says so when no unit is in the group', async () => {
    mount({ data: [], truncated: false });
    expect(await screen.findByText('No units are in this group.')).toBeInTheDocument();
  });
  it('says so when the units cannot be read', async () => {
    mount(jsonResponse({ error: 'x' }, { ok: false, status: 500 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  });
  it('shows a unit as plain text where the page may not link, and says the list was cut', async () => {
    mount({ data: [unit('a'), unit('b')], truncated: true }, () => undefined);
    expect(await screen.findByText('Unit a')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unit a' })).toBeNull();
    expect(screen.getByText('Only the first 2 units are shown.')).toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(6);
  });
  it('without an opener, nothing is a link', async () => {
    mount({ data: [unit('a')], truncated: false });
    expect(await screen.findByText('Unit a')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
