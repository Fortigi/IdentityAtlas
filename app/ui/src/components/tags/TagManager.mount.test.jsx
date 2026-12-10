// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderWithProviders, screen, fireEvent, within } from '@ui/test-utils/renderWithProviders';
import TagManager from '@ui/components/tags/TagManager';

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString();

const TAGS = [
  { id: 't1', name: 'Finance', color: '#3b82f6', assignmentCount: 12, mine: true, createdBy: 'ann@example.com',
    createdAt: '2026-01-10T09:00:00Z', lastChangedAt: daysAgo(2), lastChangedBy: 'ann@example.com',
    lastUsedAt: daysAgo(3), lastUsedBy: 'bob@example.com',
    usedIn: [{ kind: 'matrix', id: 'm1', name: 'Finance matrix' }, { kind: 'reportView', id: 'v1', name: 'Finance review' }] },
  { id: 't2', name: 'Adobe', color: '#ef4444', assignmentCount: 0, mine: false, createdBy: 'bob@example.com',
    createdAt: '2026-03-01T09:00:00Z', lastChangedAt: null, lastUsedAt: null, usedIn: [] },
  { id: 't3', name: 'Old', color: '#10b981', assignmentCount: 5, mine: false, createdBy: null,
    createdAt: '2025-06-01T09:00:00Z', lastChangedAt: daysAgo(40), lastUsedAt: null, usedIn: [] },
];

function renderManager(props = {}) {
  const handlers = { onDelete: vi.fn(), onClose: vi.fn() };
  renderWithProviders(<TagManager tags={TAGS} label="resources" busy={false} {...handlers} {...props} />);
  return handlers;
}
// The tag names in table order (the first cell of every body row).
const rowNames = () => screen.getAllByRole('row').slice(1).map(r => within(r).getAllByRole('cell')[0].textContent);
const rowOf = (name) => screen.getAllByRole('row').find(r => within(r).queryByText(name));

describe('TagManager', () => {
  it('lists every tag with who made it, how many rows carry it, when it was used and where', () => {
    renderManager();
    expect(rowNames()).toEqual(['Adobe', 'Finance', 'Old']);

    const finance = within(rowOf('Finance'));
    expect(finance.getByText('ann@example.com')).toBeInTheDocument();
    expect(finance.getByText('you')).toBeInTheDocument();
    expect(finance.getByText('12')).toBeInTheDocument();
    expect(finance.getByText('2d ago')).toBeInTheDocument();
    expect(finance.getByText('3d ago').title).toMatch(/ by bob@example\.com$/);
    const usedIn = finance.getByText('1 saved matrix, 1 report view');
    expect(usedIn.title).toBe('Finance matrix\nFinance review');

    const adobe = within(rowOf('Adobe'));
    expect(adobe.getByText('never')).toBeInTheDocument();      // last used
    expect(adobe.getAllByText('—')).toHaveLength(2);            // last changed, used in
    expect(adobe.queryByText('you')).toBeNull();

    expect(within(rowOf('Old')).getByText('unknown')).toBeInTheDocument();
  });

  it('says how many tags there are and what "last used" means', () => {
    renderManager();
    expect(screen.getByText(/^3 tags on resources\. "Last used" counts filtering/)).toBeInTheDocument();
  });

  it('searches by name or creator', () => {
    renderManager();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search tags' }), { target: { value: 'bob' } });
    expect(rowNames()).toEqual(['Adobe']);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search tags' }), { target: { value: 'zzz' } });
    expect(screen.getByText('No tags match.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('quick filters show their count and keep only their tags', () => {
    renderManager();
    expect(screen.getByRole('button', { name: 'All (3)' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Never used (2)' }));
    expect(rowNames()).toEqual(['Adobe', 'Old']);
    expect(screen.getByRole('button', { name: 'Never used (2)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All (3)' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Empty (1)' }));
    expect(rowNames()).toEqual(['Adobe']);
    fireEvent.click(screen.getByRole('button', { name: 'Mine (1)' }));
    expect(rowNames()).toEqual(['Finance']);
    fireEvent.click(screen.getByRole('button', { name: 'By others (2)' }));
    expect(rowNames()).toEqual(['Adobe', 'Old']);
  });

  it('sorts by a column on click, and reverses on the second click', () => {
    renderManager();
    const header = (name) => screen.getByRole('columnheader', { name: new RegExp(`^${name}[▲▼]?$`) });
    expect(header('Tag')).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(screen.getByRole('button', { name: 'Tagged' }));
    expect(rowNames()).toEqual(['Adobe', 'Old', 'Finance']);
    expect(header('Tagged')).toHaveAttribute('aria-sort', 'ascending');
    expect(header('Tag')).toHaveAttribute('aria-sort', 'none');

    fireEvent.click(screen.getByRole('button', { name: /^Tagged/ }));
    expect(rowNames()).toEqual(['Finance', 'Old', 'Adobe']);
    expect(header('Tagged')).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(screen.getByRole('button', { name: 'Last used' }));
    expect(rowNames()).toEqual(['Adobe', 'Old', 'Finance']);
  });

  it('deletes any tag, and not while busy', () => {
    const h = renderManager();
    fireEvent.click(screen.getByRole('button', { name: 'Delete tag Adobe' }));
    expect(h.onDelete).toHaveBeenCalledWith('t2');
  });

  it('disables delete while a tag operation runs, and closes on the cross', () => {
    const h = renderManager({ busy: true });
    expect(screen.getByRole('button', { name: 'Delete tag Adobe' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(h.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('TagManager — convert', () => {
  it('offers Convert per tag when the page can convert, and hands over the tag', () => {
    const onConvert = vi.fn();
    renderManager({ onConvert });
    fireEvent.click(screen.getByRole('button', { name: 'Convert tag Finance' }));
    expect(onConvert).toHaveBeenCalledWith(TAGS[0]);
  });

  it('offers no Convert without a handler, and disables it while busy', () => {
    renderManager();
    expect(screen.queryByRole('button', { name: 'Convert tag Finance' })).toBeNull();
  });

  it('disables Convert while a tag operation runs', () => {
    renderManager({ onConvert: vi.fn(), busy: true });
    expect(screen.getByRole('button', { name: 'Convert tag Finance' })).toBeDisabled();
  });
});
