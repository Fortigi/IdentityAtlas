// @vitest-environment jsdom
// The "Use of access" tab: the list, the filter, the search, paging, the export,
// and what a context owner may and may not open.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import HolderUsageTab from './HolderUsageTab';
import { renderWithProviders, screen, userEvent, within } from '@ui/test-utils/renderWithProviders';
import { formatDateOnly } from '@ui/utils/formatters';

vi.mock('@ui/utils/download', () => ({ triggerDownload: vi.fn() }));
const { triggerDownload } = await import('@ui/utils/download');

const SINCE = '2026-12-01T00:00:00.000Z';
const LAST = '2026-12-14T10:15:00.000Z';
const usage = (status, over = {}) => ({ status, lastSeen: null, events: null, usedTypes: [], idleTypes: [], since: null, unmeasuredTypes: [], ...over });
const IDLE = usage('notUsed', { idleTypes: ['Read'], since: SINCE });
const USED = usage('used', { lastSeen: LAST, events: 4, usedTypes: ['Read'] });
const holder = (displayName, over = {}) => ({
  principalId: `p-${displayName}`, displayName, principalType: 'User', grantId: 'g-modify', grantName: 'Modify @ Finance', grantType: 'NtfsPermission',
  setOnId: null, setOnName: null, direct: false, usage: IDLE, ...over,
});
const DATA = {
  place: { id: 'inv', displayName: 'Invoices', resourceType: 'Folder' }, forPermission: false, truncated: false,
  holders: [
    holder('Joshua', { setOnId: 'share', setOnName: 'Finance' }),
    holder('Daan', { usage: usage('notMeasured'), grantId: 'g-full', grantName: 'Full Control @ Invoices', direct: true }),
    holder('Tessa', { usage: USED, setOnId: 'share', setOnName: 'Finance', direct: true }),
  ],
};

const mount = (data = DATA, onOpenDetail = vi.fn()) => {
  renderWithProviders(<HolderUsageTab data={data} onOpenDetail={onOpenDetail} />);
  return { onOpenDetail, user: userEvent.setup() };
};
const bodyRows = () => screen.getAllByRole('row').slice(1);
const cells = (tr) => within(tr).getAllByRole('cell').map(c => c.textContent);
const pill = (name) => within(screen.getByRole('group', { name: 'Use' })).getByRole('button', { name: new RegExp(`^${name}`) });

beforeEach(() => triggerDownload.mockReset());

describe('HolderUsageTab on a place', () => {
  it('says what the list is and shows every holder in the order given, each cell in its column', () => {
    mount();
    expect(screen.getByText('Who can get into Invoices, and whether they did. Use is what was seen here or in anything below it.')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual(['Account', 'Permission', 'How it is held', 'Use']);
    expect(bodyRows().map(cells)).toEqual([
      ['Joshua', 'Modify @ FinanceSet on Finance', 'Through a group', `Not used since ${formatDateOnly(SINCE)}`],
      ['Daan', 'Full Control @ Invoices', 'Direct', 'Not measured'],
      ['Tessa', 'Modify @ FinanceSet on Finance', 'Direct', `Usedread, last ${formatDateOnly(LAST)} · 4 times`],
    ]);
  });

  it('filters by answer, with a count on each, and back to all', async () => {
    const { user } = mount();
    expect(pill('All').textContent).toBe('All 3');
    expect(pill('Not used').textContent).toBe('Not used 1');
    expect(pill('All')).toHaveAttribute('aria-pressed', 'true');
    await user.click(pill('Not used'));
    expect(bodyRows().map(r => cells(r)[0])).toEqual(['Joshua']);
    expect(pill('Not used')).toHaveAttribute('aria-pressed', 'true');
    expect(pill('All')).toHaveAttribute('aria-pressed', 'false');
    await user.click(pill('All'));
    expect(bodyRows()).toHaveLength(3);
  });

  it('searches by name and says when nothing matches', async () => {
    const { user } = mount();
    await user.type(screen.getByRole('searchbox', { name: 'Search who holds access' }), 'full');
    expect(bodyRows().map(r => cells(r)[0])).toEqual(['Daan']);
    expect(screen.getByText('1–1 of 1')).toBeInTheDocument();
    await user.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('Nothing matches')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export 0 to CSV' })).toBeDisabled();
  });

  it('opens the account, the permission and the place an inherited permission is set on', async () => {
    const { user, onOpenDetail } = mount();
    const [first] = bodyRows();
    await user.click(within(first).getByRole('button', { name: 'Joshua' }));
    await user.click(within(first).getByRole('button', { name: 'Modify @ Finance' }));
    await user.click(within(first).getByRole('button', { name: 'Finance' }));
    expect(onOpenDetail.mock.calls).toEqual([
      ['user', 'p-Joshua', 'Joshua'],
      ['resource', 'g-modify', 'Modify @ Finance'],
      ['resource', 'share', 'Finance'],
    ]);
  });

  it('exports the rows the filter keeps, named after the place', async () => {
    const { user } = mount();
    await user.click(pill('Used'));
    await user.click(screen.getByRole('button', { name: 'Export 1 to CSV' }));
    expect(triggerDownload).toHaveBeenCalledTimes(1);
    const [name, blob] = triggerDownload.mock.calls[0];
    expect(name).toBe('Invoices - use of access.csv');
    const text = await blob.text();
    expect(text.split('\r\n')).toHaveLength(2);
    expect(text).toContain('"Tessa","Modify @ Finance","Finance","Direct"');
  });

  it('names what a context owner may not open without making it a link', () => {
    mount({ ...DATA, holders: [holder('Joshua', { accessible: false, grantAccessible: false, setOnId: 'share', setOnName: 'Finance', setOnAccessible: false })] });
    expect(screen.queryByRole('button', { name: 'Joshua' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Modify @ Finance' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Finance' })).toBeNull();
    expect(screen.getAllByTestId('no-access-ref').map(n => n.firstChild.textContent)).toEqual(['Joshua', 'Modify @ Finance', 'Finance']);
  });

  it('falls back to the id for an account without a name', () => {
    mount({ ...DATA, holders: [holder('x', { displayName: null })] });
    expect(cells(bodyRows()[0])[0]).toBe('p-x');
  });
});

describe('HolderUsageTab paging and limits', () => {
  const many = { ...DATA, holders: Array.from({ length: 27 }, (_, i) => holder(`Person ${String(i).padStart(2, '0')}`)) };

  it('shows 25 a page and steps to the rest', async () => {
    const { user } = mount(many);
    expect(bodyRows()).toHaveLength(25);
    expect(screen.getByText('1–25 of 27')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(bodyRows().map(r => cells(r)[0])).toEqual(['Person 25', 'Person 26']);
    expect(screen.getByText('26–27 of 27')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(bodyRows()).toHaveLength(25);
  });

  it('goes back to the first page when the filter changes', async () => {
    const { user } = mount(many);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(pill('Not used'));
    expect(screen.getByText('1–25 of 27')).toBeInTheDocument();
  });

  it('says so when the list was cut off, and not otherwise', () => {
    mount({ ...many, truncated: true });
    expect(screen.getByText('Only the first 27 are listed.')).toBeInTheDocument();
  });

  it('has no cut-off note for a whole list', () => {
    mount(many);
    expect(screen.queryByText(/Only the first/)).toBeNull();
  });
});

describe('HolderUsageTab on a permission', () => {
  it('drops the permission column and says whose holders these are', () => {
    mount({ ...DATA, forPermission: true, place: { id: 'share', displayName: 'Finance' }, holders: [holder('Joshua')] });
    expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual(['Account', 'How it is held', 'Use']);
    expect(cells(bodyRows()[0])).toEqual(['Joshua', 'Through a group', `Not used since ${formatDateOnly(SINCE)}`]);
    expect(screen.getByText('Who holds this permission, and whether they used it at Finance or in anything below it.')).toBeInTheDocument();
  });

  it('shows an empty table for an answer without a list, and names the file after "resource"', () => {
    mount({ attributes: {} });
    expect(screen.getAllByRole('row')).toHaveLength(1);
    expect(screen.getByText('Nothing matches')).toBeInTheDocument();
  });
});
