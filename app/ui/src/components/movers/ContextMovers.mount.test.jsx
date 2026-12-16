// @vitest-environment jsdom
// The Movers section of a unit of persons: who joined and left, what joiners
// gained and leavers lost after, and who differs from the pattern.
import { describe, it, expect, vi } from 'vitest';
import ContextMovers from './ContextMovers';
import { renderWithProviders, screen, within, userEvent, makeAuthFetch, jsonResponse } from '@ui/test-utils/renderWithProviders';

const URL = '/api/contexts/ctx%2F1/movers';
const pattern = (over) => ({
  resourceId: 'r-dev', displayName: 'SG-Dev', resourceType: 'Group', system: 'Entra ID', deleted: false,
  changed: 9, of: 9, otherChanged: 245, others: 1466, share: 1, otherShare: 0.167, lift: 6, strength: 0.514, level: 'strong', medianDays: 37,
  exceptions: [], exceptionsTotal: 0, ...over,
});
const ANSWER = {
  context: { id: 'ctx/1', displayName: 'Development' }, tree: { id: 'root', displayName: 'Departments' }, other: null,
  window: { days: 90, since: 365, logSince: '2026-12-09T10:39:23.102Z' },
  joiners: { total: 2, measured: 2, truncated: false, people: [
    { identityId: 'id-hire', displayName: 'Hana Hire', date: '2026-11-03', from: null },
    { identityId: 'id-ann', displayName: 'Ann Mover', date: '2026-11-02', from: { department: 'Platform', contextId: 'c-plat', managerIdentityId: null, managerName: null } },
  ] },
  leavers: { total: 1, measured: 1, truncated: false, people: [
    { identityId: 'id-lee', displayName: 'Lee Leaver', date: '2026-11-02', to: null },
  ] },
  gained: { total: 3, truncated: false, others: 1466, patterns: [
    pattern(),
    pattern({ resourceId: 'r-tool', displayName: 'SG-Tool', changed: 6, share: 0.667, otherChanged: 73, otherShare: 0.05, strength: 0.292, level: 'moderate', medianDays: 0,
      exceptions: [{ identityId: 'id-ann', displayName: 'Ann Mover' }], exceptionsTotal: 1 }),
    pattern({ resourceId: 'r-all', displayName: 'SG-All', otherChanged: 1464, otherShare: 0.999, strength: 0, level: 'weak' }),
  ] },
  lost: { total: 1, truncated: false, others: 1471, patterns: [
    pattern({ resourceId: 'r-old', displayName: 'SG-Old', resourceType: null, system: null, deleted: true, changed: 1, of: 1, otherChanged: 0, otherShare: 0, strength: 0.3, level: 'moderate',
      medianDays: 3, exceptions: Array.from({ length: 6 }, (_, i) => ({ identityId: `id-x${i}`, displayName: `Still ${i}` })), exceptionsTotal: 8 }),
  ] },
};

function mount(answer = ANSWER, onOpenDetail = vi.fn()) {
  const authFetch = makeAuthFetch((url) => (url === URL ? answer : undefined));
  renderWithProviders(<ContextMovers contextId="ctx/1" authFetch={authFetch} onOpenDetail={onOpenDetail} />);
  return { onOpenDetail, authFetch, user: userEvent.setup() };
}

describe('ContextMovers', () => {
  it('sums up who moved and what the log reaches', async () => {
    mount();
    expect(await screen.findByText(/^2 people joined and 1 person left in the last 365 days, according to the HR source\. The log of access changes starts on .*; changes within 90 days after a move are counted\.$/)).toBeInTheDocument();
  });

  it('lists what joiners gained: shares against the others, the typical delay, the pattern and the exceptions', async () => {
    const { onOpenDetail, user } = mount();
    const table = await screen.findByRole('table', { name: 'What joiners gained' });
    expect(within(table).getAllByRole('columnheader').map(c => c.textContent)).toEqual(
      ['Resource', 'Joiners who gained it', 'Others in the same period', 'Typically', 'Pattern', 'Joiners without it now']);
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3); // header + strong + moderate; the weak one waits
    expect(rows[1]).toHaveTextContent('SG-Dev');
    expect(rows[1]).toHaveTextContent('Group · Entra ID');
    expect(rows[1]).toHaveTextContent('9 of 9 (100%)');
    expect(rows[1]).toHaveTextContent('245 of 1466 (17%)');
    expect(rows[1]).toHaveTextContent('After 37 days');
    expect(rows[2]).toHaveTextContent('6 of 9 (67%)');
    expect(rows[2]).toHaveTextContent('The same day');
    await user.click(within(rows[2]).getByRole('button', { name: 'Ann Mover' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('identity', 'id-ann', 'Ann Mover');
    await user.click(within(rows[1]).getByRole('button', { name: 'SG-Dev' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('resource', 'r-dev', 'SG-Dev');
    expect(within(rows[1]).queryByRole('list')).toBeNull();
  });

  it('keeps what everybody got behind the weak-links button', async () => {
    const { user } = mount();
    const section = (await screen.findByRole('heading', { name: 'What joiners gained' })).closest('section');
    expect(within(section).queryByText('SG-All')).toBeNull();
    await user.click(within(section).getByRole('button', { name: 'Show 1 weak link' }));
    expect(within(section).getByText('SG-All')).toBeInTheDocument();
  });

  it('lists what leavers lost with who still has it: five by name, the rest counted; a deleted resource is no link', async () => {
    mount();
    const table = await screen.findByRole('table', { name: 'What leavers lost' });
    expect(within(table).getAllByRole('columnheader').map(c => c.textContent)).toEqual(
      ['Resource', 'Leavers who lost it', 'Others in the same period', 'Typically', 'Pattern', 'Leavers who still have it']);
    const row = within(table).getAllByRole('row')[1];
    expect(row).toHaveTextContent('1 of 1 (100%)');
    expect(row).toHaveTextContent('After 3 days');
    expect(row).toHaveTextContent('deleted');
    expect(within(row).queryByRole('button', { name: 'SG-Old' })).toBeNull();
    expect(within(row).getAllByRole('button').map(b => b.textContent)).toEqual(['Still 0', 'Still 1', 'Still 2', 'Still 3', 'Still 4']);
    expect(row).toHaveTextContent('and 3 more');
  });

  it('names who joined and who left, with the day and where from or to', async () => {
    const { onOpenDetail, user } = mount();
    const joined = (await screen.findByText('Who joined (2)')).closest('details');
    const items = within(joined).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent(/^Hana Hire · .* · from outside \(new\)$/);
    expect(items[1]).toHaveTextContent(/^Ann Mover · .* · from Platform$/);
    await user.click(within(joined).getByRole('button', { name: 'Hana Hire' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('identity', 'id-hire', 'Hana Hire');
    const left = screen.getByText('Who left (1)').closest('details');
    expect(within(left).getByRole('listitem')).toHaveTextContent(/^Lee Leaver · .* · to outside \(left\)$/);
  });

  it('says so when nobody moved, and shows nothing else', async () => {
    const side = { total: 0, measured: 0, truncated: false, people: [] };
    mount({ ...ANSWER, joiners: side, leavers: side, gained: { total: 0, truncated: false, others: 0, patterns: [] }, lost: { total: 0, truncated: false, others: 0, patterns: [] } });
    expect(await screen.findByText('Nobody joined or left in the last 365 days, according to the HR source.')).toBeInTheDocument();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByText(/Who joined/)).toBeNull();
    expect(screen.queryByText(/log of access changes/)).toBeNull();
  });

  it('lists the movers but no comparison when there is no log', async () => {
    mount({ ...ANSWER, window: { ...ANSWER.window, logSince: null }, joiners: { ...ANSWER.joiners, measured: 0 }, leavers: { ...ANSWER.leavers, measured: 0 } });
    expect(await screen.findByText(/No source has delivered a log of access changes yet/)).toBeInTheDocument();
    expect(screen.getByText('Who joined (2)')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What joiners gained' })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says when one side has nobody to measure, and when no two movers share a change', async () => {
    mount({ ...ANSWER, leavers: { ...ANSWER.leavers, measured: 0 }, lost: { total: 0, truncated: false, others: 0, patterns: [] },
      gained: { total: 0, truncated: false, others: 1466, patterns: [] } });
    expect(await screen.findByText('No recent leaver to measure.')).toBeInTheDocument();
    expect(screen.getByText('No two of them had the same change.')).toBeInTheDocument();
    expect(screen.queryByText('No recent joiner to measure.')).toBeNull();
    expect(screen.queryByText(/No source has delivered/)).toBeNull();
  });

  it('says when the lists were cut off', async () => {
    mount({ ...ANSWER, gained: { ...ANSWER.gained, total: 80, truncated: true }, joiners: { ...ANSWER.joiners, total: 600, truncated: true } });
    expect(await screen.findByText('The strongest 3 of 80 are listed.')).toBeInTheDocument();
    expect(screen.getByText('Only the latest 2 are listed.')).toBeInTheDocument();
    expect(screen.getByText('Who joined (600)')).toBeInTheDocument();
  });

  it('reports a failed read and reads again on Retry', async () => {
    let fail = true;
    const authFetch = makeAuthFetch(() => (fail ? jsonResponse({ error: 'x' }, { ok: false, status: 503 }) : ANSWER));
    renderWithProviders(<ContextMovers contextId="ctx/1" authFetch={authFetch} onOpenDetail={() => {}} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This comparison took too long.');
    fail = false;
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'What joiners gained' })).toBeInTheDocument();
  });
});
