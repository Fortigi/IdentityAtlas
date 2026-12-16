// @vitest-environment jsdom
// The old path of the sortable column header. The component itself moved to
// components/ui/TableHeader (#1894) — and its full contract is pinned by
// components/ui/TableHeader.mount.test.jsx — so this file's job is the shim:
// the five callers that still import `@ui/components/SortableHeader` get the
// same working header until they are renamed in slice 4i (#1904).
import { describe, it, expect } from 'vitest';
import { renderWithProviders, screen, within } from '@ui/test-utils/renderWithProviders';
import SortableHeader from '@ui/components/SortableHeader';
import TableHeader from '@ui/components/ui/TableHeader';

describe('SortableHeader (shim)', () => {
  it('is TableHeader under its old name', () => {
    expect(SortableHeader).toBe(TableHeader);
  });

  it('still renders a sortable header from the old import path', () => {
    renderWithProviders(
      <table><thead><tr>
        <SortableHeader label="Name" active dir="desc" onSort={() => {}} className="px-3" />
      </tr></thead></table>,
    );
    const header = screen.getByRole('columnheader', { name: 'Name' });
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(header).toHaveClass('px-3');
    expect(within(header).getByRole('button', { name: 'Name' })).toHaveAttribute('type', 'button');
  });
});
