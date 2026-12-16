// @vitest-environment jsdom
// The History tab of a person: employment as HR states it, and the access
// periods of their accounts as the source's log records them.
import { describe, it, expect, vi } from 'vitest';
import PersonHistory from './PersonHistory';
import { formatDateOnly } from '@ui/utils/formatters';
import { renderWithProviders, screen, within, userEvent, makeAuthFetch, jsonResponse } from '@ui/test-utils/renderWithProviders';

const URL = '/api/identities/id%2F1/history';
const D = (day) => `2026-12-${day}T12:00:00.000Z`;
const access = (over) => ({
  resource: { id: 'r-fin', displayName: 'SG-Finance', resourceType: 'Group', deleted: false, known: true },
  principalId: 'p-work', assignmentType: 'Direct', from: D('01'), to: null, startKnown: true, endKnown: false, current: true,
  startedBy: 'Identity Governance', endedBy: null, ...over,
});
const ANSWER = {
  person: { id: 'id/1', displayName: 'Ann Example' },
  accounts: [{ id: 'p-admin', displayName: 'Ann admin', system: 'Entra ID' }, { id: 'p-work', displayName: 'Ann work', system: 'Entra ID' }],
  employment: [
    { validFrom: '2026-01-01', validTo: null, department: 'Marketing', contextId: 'c-mkt', jobTitle: 'Lead', system: 'HR',
      manager: { id: 'id-boss', displayName: 'Bo Boss' } },
    { validFrom: '2024-03-01', validTo: '2026-01-01', department: 'Development', contextId: null, jobTitle: null, system: 'HR', manager: null },
  ],
  access: [
    access({ resource: { id: 'r-prj', displayName: 'SG-Project', resourceType: 'Group', deleted: true, known: true },
      from: D('02'), to: D('05'), endKnown: true, current: false, endedBy: 'Cleanup job' }),
    access({ resource: { id: 'r-adm', displayName: 'SG-Admins', resourceType: 'Group', deleted: false, known: true },
      principalId: 'p-admin', assignmentType: 'Eligible', from: D('04'), startedBy: null }),
    access({ resource: { id: 'r-old', displayName: 'Old share', resourceType: null, deleted: true, known: false },
      from: null, to: D('03'), startKnown: false, endKnown: true, current: false, startedBy: null, endedBy: 'ann.admin@example.com' }),
    access(),
    access({ resource: { id: 'r-all', displayName: 'SG-Everyone', resourceType: 'Group', deleted: false, known: true },
      from: null, startKnown: false, startedBy: null }),
  ],
  counts: { current: 3, ended: 2, startKnown: 3 }, sourcedSince: D('01'), truncated: false,
};

function mount(answer = ANSWER, onOpenDetail = vi.fn()) {
  const authFetch = makeAuthFetch((url) => (url === URL ? answer : undefined));
  renderWithProviders(<PersonHistory identityId="id/1" authFetch={authFetch} onOpenDetail={onOpenDetail} />);
  return { onOpenDetail, authFetch, user: userEvent.setup() };
}

describe('PersonHistory', () => {
  it('lists the employment periods and opens the department and the manager', async () => {
    const { onOpenDetail, user } = mount();
    const rows = within(await screen.findByRole('table', { name: 'Employment history' })).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent(/– now/);
    expect(rows[1]).toHaveTextContent('Lead');
    expect(rows[2]).toHaveTextContent('Development');
    expect(rows[2]).not.toHaveTextContent(/– now/);
    await user.click(within(rows[1]).getByRole('button', { name: 'Marketing' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('context', 'c-mkt', 'Marketing');
    await user.click(within(rows[1]).getByRole('button', { name: 'Bo Boss' }));
    expect(onOpenDetail).toHaveBeenLastCalledWith('identity', 'id-boss', 'Bo Boss');
    // A department that no longer has a context is named, not linked.
    expect(within(rows[2]).queryByRole('button')).toBeNull();
  });

  it('lists the dated access periods with account, dates and who changed them', async () => {
    mount();
    const rows = within(await screen.findByRole('table', { name: 'Access history' })).getAllByRole('row');
    expect(rows).toHaveLength(5); // header + 4 dated; the undated one waits
    expect(within(rows[0]).getAllByRole('columnheader').map(c => c.textContent)).toEqual(['Resource', 'Account', 'From', 'Until']);
    expect(rows[1]).toHaveTextContent('SG-Project');
    expect(rows[1]).toHaveTextContent('Deleted');
    expect(rows[1]).toHaveTextContent('Ann work');
    expect(rows[1]).toHaveTextContent(`${formatDateOnly(D('02'))}by Identity Governance`);
    expect(rows[1]).toHaveTextContent(`${formatDateOnly(D('05'))}by Cleanup job`);
    expect(rows[2]).toHaveTextContent('SG-Admins');
    expect(rows[2]).toHaveTextContent('Eligible');
    expect(rows[2]).toHaveTextContent('Ann admin');
    expect(rows[2]).toHaveTextContent('Now');
    expect(rows[2]).not.toHaveTextContent('Deleted');
    expect(rows[3]).toHaveTextContent('Before the log starts');
    expect(rows[4]).not.toHaveTextContent('Eligible');
    expect(screen.getByText(/^5 access periods: 3 held now, 2 ended\. 3 have a start date from the source\. The earliest change on record is of /)).toBeInTheDocument();
  });

  it('links a resource we hold and only names one known from the log', async () => {
    const { onOpenDetail, user } = mount();
    const table = await screen.findByRole('table', { name: 'Access history' });
    await user.click(within(table).getByRole('button', { name: 'SG-Finance' }));
    expect(onOpenDetail).toHaveBeenCalledWith('resource', 'r-fin', 'SG-Finance');
    expect(within(table).getByText('Old share')).toBeInTheDocument();
    expect(within(table).queryByRole('button', { name: 'Old share' })).toBeNull();
  });

  it('keeps what is held without any date behind a button', async () => {
    const { user } = mount();
    const table = await screen.findByRole('table', { name: 'Access history' });
    expect(within(table).queryByText('SG-Everyone')).toBeNull();
    const more = screen.getByRole('button', { name: 'Show 1 held without a start date' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await user.click(more);
    const rows = within(screen.getByRole('table', { name: 'Access history' })).getAllByRole('row');
    expect(rows).toHaveLength(6);
    expect(rows[5]).toHaveTextContent('SG-Everyone');
    await user.click(screen.getByRole('button', { name: 'Hide what has no dates' }));
    expect(screen.queryByText('SG-Everyone')).toBeNull();
  });

  it('drops the Account column for a person with one account', async () => {
    mount({ ...ANSWER, accounts: [ANSWER.accounts[1]] });
    const table = await screen.findByRole('table', { name: 'Access history' });
    expect(within(table).getAllByRole('columnheader').map(c => c.textContent)).toEqual(['Resource', 'From', 'Until']);
  });

  it('says so when no change is on record, and offers what is held', async () => {
    const held = access({ from: null, startKnown: false, startedBy: null });
    mount({ ...ANSWER, employment: [], access: [held], counts: { current: 1, ended: 0, startKnown: 0 }, sourcedSince: null });
    expect(await screen.findByText('No HR source has delivered an employment history for this person.')).toBeInTheDocument();
    expect(screen.getByText('No source has recorded a change to this person’s access yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText(/earliest change on record/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Show 1 held without a start date' })).toBeInTheDocument();
  });

  it('shows neither table nor button for a person without accounts', async () => {
    mount({ ...ANSWER, accounts: [], employment: [], access: [], counts: { current: 0, ended: 0, startKnown: 0 }, sourcedSince: null });
    expect(await screen.findByText('No access is recorded for this person’s accounts.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/No source has recorded a change/)).toBeNull();
  });

  it('says when the list was cut off', async () => {
    mount({ ...ANSWER, truncated: true });
    expect(await screen.findByText('Only the latest 5 periods are listed.')).toBeInTheDocument();
  });

  it('reports a failed read and reads again on Retry', async () => {
    let fail = true;
    const authFetch = makeAuthFetch(() => (fail ? jsonResponse({ error: 'x' }, { ok: false, status: 500 }) : ANSWER));
    renderWithProviders(<PersonHistory identityId="id/1" authFetch={authFetch} onOpenDetail={() => {}} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load the history (HTTP 500).');
    fail = false;
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'Employment history' })).toBeInTheDocument();
  });
});
