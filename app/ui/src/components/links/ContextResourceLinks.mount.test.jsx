// @vitest-environment jsdom
// The "typical access" of a unit: its strong and moderate resource links, the
// weak ones behind a button, and what the table says when it has nothing.
import { describe, it, expect, vi } from 'vitest';
import ContextResourceLinks from './ContextResourceLinks';
import { renderWithProviders, screen, within, userEvent, makeAuthFetch, jsonResponse } from '@ui/test-utils/renderWithProviders';

const URL = '/api/contexts/ctx%2F1/resource-links?limit=200';
const link = (over) => ({
  resourceId: 'r-zen', displayName: 'APP-Zendesk-Agent', resourceType: 'Group', system: 'Entra ID',
  holders: 142, share: 1, otherHolders: 11, otherShare: 0.008, lift: 121.2, strength: 0.959, level: 'strong', ...over,
});
const ANSWER = {
  context: { id: 'ctx/1', displayName: 'Support', targetType: 'Identity' }, tree: { id: 'root', displayName: 'Contoso' },
  members: 142, others: 1333, total: 3, truncated: false, candidatesTruncated: false,
  links: [
    link(),
    link({ resourceId: 'r-l1', displayName: 'Service Desk L1', system: null, holders: 49, share: 0.345, otherHolders: 0, otherShare: 0, strength: 0.269, level: 'moderate' }),
    link({ resourceId: 'r-all', displayName: 'All Employees', holders: 142, otherHolders: 1300, otherShare: 0.975, strength: 0, level: 'weak' }),
  ],
};

function mount(answer = ANSWER) {
  const onOpenDetail = vi.fn();
  const authFetch = makeAuthFetch((url) => (url === URL ? answer : undefined));
  renderWithProviders(<ContextResourceLinks contextId="ctx/1" authFetch={authFetch} onOpenDetail={onOpenDetail} />);
  return { onOpenDetail, authFetch, user: userEvent.setup() };
}

describe('ContextResourceLinks', () => {
  it('lists the strong and moderate links with both shares and opens a resource', async () => {
    const { onOpenDetail, user } = mount();
    const table = await screen.findByRole('table', { name: 'Resources linked to this context' });
    expect(screen.getByText('Its 142 members, sub-units included, compared with the 1333 others in Contoso.')).toBeInTheDocument();
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3); // the header, strong, moderate: the weak one waits
    expect(rows[1]).toHaveTextContent('APP-Zendesk-Agent');
    expect(rows[1]).toHaveTextContent('Group · Entra ID');
    expect(rows[1]).toHaveTextContent('142 of 142 (100%)');
    expect(rows[1]).toHaveTextContent('11 of 1333 (1%)');
    expect(rows[1]).toHaveTextContent('0.96');
    expect(rows[1]).toHaveTextContent('Strong');
    expect(rows[2]).toHaveTextContent('49 of 142 (35%)');
    expect(rows[2]).toHaveTextContent('0.27');
    expect(rows[2]).toHaveTextContent('Moderate');
    // A resource without a system shows its type alone.
    expect(within(rows[2]).getByText('Group')).toBeInTheDocument();
    await user.click(within(rows[1]).getByRole('button', { name: 'APP-Zendesk-Agent' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'r-zen', 'APP-Zendesk-Agent');
  });

  it('keeps the weak links behind a button that shows and hides them', async () => {
    const { user } = mount();
    const toggle = await screen.findByRole('button', { name: 'Show 1 weak link' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('All Employees')).toBeNull();
    await user.click(toggle);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows[3]).toHaveTextContent('All Employees');
    expect(rows[3]).toHaveTextContent('Weak');
    const hide = screen.getByRole('button', { name: 'Hide the weak links' });
    expect(hide).toHaveAttribute('aria-expanded', 'true');
    await user.click(hide);
    expect(screen.queryByText('All Employees')).toBeNull();
  });

  it('says so when every link is weak, and counts them in the plural', async () => {
    const weak = [link({ level: 'weak', strength: 0.1 }), link({ resourceId: 'r-2', displayName: 'Other', level: 'weak', strength: 0 })];
    mount({ ...ANSWER, links: weak, total: 2 });
    expect(await screen.findByText('Nothing stands out: every link is weak.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show 2 weak links' })).toBeInTheDocument();
  });

  it('says there is nothing to compare when no resource is a candidate', async () => {
    mount({ ...ANSWER, links: [], total: 0 });
    expect(await screen.findByText('No resource is held by enough of its members to compare.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: /weak/ })).toBeNull();
    expect(screen.queryByText(/every link is weak/)).toBeNull();
  });

  it('explains the top of a tree, whose resources have no strength', async () => {
    mount({ ...ANSWER, tree: { id: 'ctx/1', displayName: 'Contoso' }, others: 0, links: [link({ strength: null, level: null, otherHolders: 0, otherShare: null, lift: null })] });
    expect(await screen.findByText('This is the top of its tree: there is nobody to compare its 142 members with.')).toBeInTheDocument();
    const row = within(screen.getByRole('table')).getAllByRole('row')[1];
    expect(row).toHaveTextContent('No comparison');
    expect(row).toHaveTextContent('0 of 0 (—)');
  });

  it('treats a context without a tree as the top too', async () => {
    mount({ ...ANSWER, tree: null, links: [] });
    expect(await screen.findByText(/This is the top of its tree/)).toBeInTheDocument();
  });

  it('says when the list was cut off and when not everything was compared', async () => {
    mount({ ...ANSWER, total: 412, truncated: true, candidatesTruncated: true });
    expect(await screen.findByText(/The strongest 3 of 412 are listed\./)).toBeInTheDocument();
    expect(screen.getByText(/Not everything could be compared/)).toBeInTheDocument();
  });

  it('says only what applies when the list alone was cut off', async () => {
    mount({ ...ANSWER, total: 412, truncated: true });
    expect(await screen.findByText(/The strongest 3 of 412/)).toBeInTheDocument();
    expect(screen.queryByText(/Not everything could be compared/)).toBeNull();
  });

  it('says nothing about cutting off when the answer is complete', async () => {
    mount();
    await screen.findByRole('table');
    expect(screen.queryByText(/The strongest/)).toBeNull();
    expect(screen.queryByText(/Not everything/)).toBeNull();
  });

  it('shows a failed read with Retry, and reads again', async () => {
    let fail = true;
    const authFetch = makeAuthFetch(() => (fail ? jsonResponse({ error: 'x' }, { ok: false, status: 500 }) : ANSWER));
    renderWithProviders(<ContextResourceLinks contextId="ctx/1" authFetch={authFetch} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load the comparison (HTTP 500).');
    fail = false;
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledTimes(2);
    // Without an opener the resource is named, not linked.
    expect(screen.queryByRole('button', { name: 'APP-Zendesk-Agent' })).toBeNull();
    expect(screen.getByText('APP-Zendesk-Agent')).toBeInTheDocument();
  });

  it('says a read that took too long did, in words', async () => {
    const authFetch = makeAuthFetch(() => jsonResponse({ error: 'slow' }, { ok: false, status: 503 }));
    renderWithProviders(<ContextResourceLinks contextId="ctx/1" authFetch={authFetch} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This comparison took too long. Try again, or look at a smaller unit.');
  });

  it('says it is comparing while the read is under way', () => {
    const authFetch = vi.fn(() => new Promise(() => {}));
    renderWithProviders(<ContextResourceLinks contextId="ctx/1" authFetch={authFetch} />);
    expect(screen.getByText('Comparing…')).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledWith(URL);
  });
});
