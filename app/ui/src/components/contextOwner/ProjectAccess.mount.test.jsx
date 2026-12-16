// @vitest-environment jsdom
// The project access matrix: people down with their project role, the project's
// resources across, how each is held, and how many outside the project hold it.
// Invented names.
import { describe, it, expect, vi } from 'vitest';
import { createElement as h } from 'react';
import ProjectAccess from './ProjectAccess';
import { renderWithProviders, makeAuthFetch, jsonResponse, screen, within, userEvent } from '@ui/test-utils/renderWithProviders';

const DATA = {
  resourceContexts: [{ id: 'c-r', displayName: 'Harbour Move · Resources' }],
  people: [
    { id: 'i-1', kind: 'identity', displayName: 'Dana Said', roleNames: ['Accountable', 'Developer'] },
    { id: 'u-2', kind: 'user', displayName: 'Bob Sample', roleNames: [] },
  ],
  resources: [
    { id: 'r-1', displayName: 'SG-Harbour', resourceType: 'Group', system: 'Entra ID' },
    { id: 'r-2', displayName: 'Harbour Site', resourceType: 'Site', system: null, accessible: false },
  ],
  holdings: { 'i-1': { 'r-1': { how: 'Direct', governed: true }, 'r-2': { how: 'Eligible', governed: false } }, 'u-2': { 'r-1': { how: 'Indirect', governed: false } } },
  others: { 'r-1': 3 },
  truncated: false,
};

function mount(body = DATA, extra = {}) {
  const authFetch = makeAuthFetch({ '/api/contexts/c-p/unit-access': body });
  const onOpenDetail = vi.fn();
  renderWithProviders(h(ProjectAccess, { contextId: 'c-p', onOpenDetail, fallback: h('p', null, 'the team overview'), ...extra }, h('p', null, 'the people list')), { auth: { authFetch } });
  return { onOpenDetail, user: userEvent.setup() };
}

describe('ProjectAccess', () => {
  it('shows each person with their role and how they hold each resource', async () => {
    mount();
    const card = await screen.findByRole('region', { name: 'Project access' });
    expect(card).toHaveTextContent('2 people · 2 resources');
    expect(card).toHaveTextContent('(Harbour Move · Resources)');
    const rows = within(card).getAllByRole('row');
    expect(within(rows[1]).getByRole('cell', { name: 'Accountable, Developer' })).toBeInTheDocument();
    expect(within(rows[2]).getByRole('cell', { name: 'No role' })).toBeInTheDocument();
    expect(within(rows[1]).getByRole('img', { name: 'Dana Said holds SG-Harbour directly, through a business role' })).toBeInTheDocument();
    expect(within(rows[1]).getByRole('img', { name: 'Dana Said holds Harbour Site as eligible (can activate it)' })).toBeInTheDocument();
    expect(within(rows[2]).getByRole('img', { name: 'Bob Sample holds SG-Harbour through a group' })).toBeInTheDocument();
    expect(within(rows[2]).getByText('Bob Sample does not hold Harbour Site')).toBeInTheDocument();
  });

  it('counts the people outside the project per resource', async () => {
    mount();
    expect(await screen.findByLabelText('3 people outside the project hold SG-Harbour')).toHaveTextContent('3');
    expect(screen.getByLabelText('Nobody outside the project holds Harbour Site')).toHaveTextContent('0');
  });

  it('opens a person or a resource, and names a resource the reader may not open without a link', async () => {
    const { onOpenDetail, user } = mount();
    await user.click(await screen.findByRole('button', { name: 'Dana Said' }));
    expect(onOpenDetail).toHaveBeenCalledWith('identity', 'i-1', 'Dana Said');
    await user.click(screen.getByRole('button', { name: 'SG-Harbour' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'r-1', 'SG-Harbour');
    expect(screen.queryByRole('button', { name: 'Harbour Site' })).toBeNull();
    expect(screen.getByTitle('Harbour Site')).toBeInTheDocument();
  });

  it('keeps the people list under it, open or folded as the page says', async () => {
    const onOpenChange = vi.fn();
    const { user } = mount(DATA, { open: true, onOpenChange });
    expect(await screen.findByText('the people list')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /People details/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('says so when nobody is in it, when it has no resources, and when the overview is partial', async () => {
    mount({ ...DATA, people: [], truncated: true });
    expect(await screen.findByText('Nobody is in this project right now.')).toBeInTheDocument();
    expect(screen.getByText(/This overview is partial/)).toBeInTheDocument();
  });

  it('notes the resources nobody holds, which the API left out', async () => {
    mount({ ...DATA, unheld: 2 });
    expect(await screen.findByText('2 resources nobody holds are not shown.')).toBeInTheDocument();
  });

  it('a project whose resources nobody holds says so', async () => {
    mount({ ...DATA, resources: [], unheld: 1 });
    expect(await screen.findByText("Nobody holds the project's resources yet.")).toBeInTheDocument();
    expect(screen.queryByText(/not shown/)).toBeNull();
  });

  it('a project without resources says so', async () => {
    mount({ ...DATA, resources: [] });
    expect(await screen.findByText('The project has no resources yet.')).toBeInTheDocument();
    expect(screen.queryByText(/This overview is partial/)).toBeNull();
  });

  it('falls back to the team overview without a resource half, or when the overview fails', async () => {
    mount({ ...DATA, resourceContexts: [] });
    expect(await screen.findByText('the team overview')).toBeInTheDocument();
  });

  it('falls back when the request fails', async () => {
    mount(jsonResponse({ error: 'x' }, { ok: false, status: 500 }));
    expect(await screen.findByText('the team overview')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Project access' })).toBeNull();
  });
});
