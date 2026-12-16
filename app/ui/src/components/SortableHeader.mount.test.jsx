// @vitest-environment jsdom
// The one sortable column header every table uses: a button inside the <th>,
// aria-sort on the <th>, operable from the keyboard.
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { renderWithProviders, screen, within, userEvent } from '@ui/test-utils/renderWithProviders';
import SortableHeader from '@ui/components/SortableHeader';

// A two-column table that flips like the real ones: the sorted column toggles,
// another column starts ascending.
function Table({ onSortSpy = () => {} }) {
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' });
  const toggle = (key) => {
    onSortSpy(key);
    setSort(s => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  };
  return (
    <table>
      <thead>
        <tr>
          <SortableHeader label="Name" active={sort.key === 'name'} dir={sort.dir} onSort={() => toggle('name')} className="px-3" />
          <SortableHeader label="Count" active={sort.key === 'count'} dir={sort.dir} onSort={() => toggle('count')} align="right" />
        </tr>
      </thead>
    </table>
  );
}

const header = (name) => screen.getByRole('columnheader', { name });

describe('SortableHeader', () => {
  it('puts a named button inside a column header, keeping the table\'s classes and alignment', () => {
    renderWithProviders(<Table />);
    const name = header('Name');
    expect(name).toHaveAttribute('scope', 'col');
    expect(name).toHaveClass('px-3', 'text-left');
    expect(within(name).getByRole('button', { name: 'Name' })).toHaveAttribute('type', 'button');
    expect(header('Count')).toHaveClass('text-right');
  });

  it('marks the sorted column, flips it on a second press, and moves to another column ascending', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Table />);
    expect(header('Name')).toHaveAttribute('aria-sort', 'ascending');
    expect(header('Count')).toHaveAttribute('aria-sort', 'none');

    await user.click(within(header('Name')).getByRole('button'));
    expect(header('Name')).toHaveAttribute('aria-sort', 'descending');
    expect(within(header('Name')).getByText('▼')).toHaveAttribute('aria-hidden', 'true');

    await user.click(within(header('Count')).getByRole('button'));
    expect(header('Count')).toHaveAttribute('aria-sort', 'ascending');
    expect(header('Name')).toHaveAttribute('aria-sort', 'none');
  });

  it('sorts from the keyboard: Tab to the header, Enter and Space press it', async () => {
    const user = userEvent.setup();
    const spy = vi.fn();
    renderWithProviders(<Table onSortSpy={spy} />);
    await user.tab();
    expect(within(header('Name')).getByRole('button')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(header('Name')).toHaveAttribute('aria-sort', 'descending');
    await user.tab();
    expect(within(header('Count')).getByRole('button')).toHaveFocus();
    await user.keyboard(' ');
    expect(header('Count')).toHaveAttribute('aria-sort', 'ascending');
    expect(spy.mock.calls).toEqual([['name'], ['count']]);
  });

  it('shows the arrow in blue on the sorted column and muted on the others', () => {
    renderWithProviders(<Table />);
    const arrows = screen.getAllByText('▲');
    expect(arrows[0]).toHaveClass('text-blue-700');
    expect(arrows[1]).toHaveClass('text-gray-500');
    expect(arrows[1]).not.toHaveClass('text-blue-700');
  });

  it('passes span, style and title to the cell and keeps trailing controls beside the button', () => {
    renderWithProviders(
      <table><thead><tr>
        <SortableHeader label="Resource" active={false} onSort={() => {}} rowSpan={2} style={{ left: '24px' }}
          title="Sort by name" trailing={<button type="button">Legend</button>} />
      </tr></thead></table>,
    );
    const th = screen.getByRole('columnheader', { name: /Resource/ });
    expect(th).toHaveAttribute('rowspan', '2');
    expect(th.style.left).toBe('24px');
    expect(within(th).getByRole('button', { name: /Resource/ })).toHaveAttribute('title', 'Sort by name');
    expect(within(th).getByRole('button', { name: 'Legend' })).toBeInTheDocument();
  });
});
