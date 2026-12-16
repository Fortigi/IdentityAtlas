// Shared render helper for the context members table mount tests: a read-only
// MembersPanel with one page of the given members. Kept here (not in a
// *.test.jsx) so the member-table tests use ONE wrapper rather than copies that
// drift when MembersPanel gains a prop.

import { vi } from 'vitest';
import { MembersPanel } from '@ui/components/ContextRelationshipsTab';
import { visibleMemberColumns } from '@ui/components/ContextRelationshipsTab.helpers';
import { renderWithProviders } from './renderWithProviders';

/**
 * Renders the members of a `targetType` context; `onOpenDetail` defaults to a
 * spy. `authFetch` answers the field catalogue the Columns dialog reads;
 * `extraColumns` / `onExtraColumnsChange` and `memberSort` / `onMemberSortChange`
 * stand in for the page's members read.
 */
export function renderMembersPanel(members, {
  targetType = 'Resource', onOpenDetail = vi.fn(), authFetch = vi.fn(), extraColumns, onExtraColumnsChange,
  memberSort, onMemberSortChange,
} = {}) {
  return renderWithProviders(
    <MembersPanel
      contextId="c1" attrs={{ targetType, totalMemberCount: members.length, directMemberCount: members.length }}
      canEditMembers={false} includeDescendants={false} onIncludeDescendantsChange={() => {}}
      memberSearch="" onMemberSearchChange={() => {}} members={members} memberTotal={members.length}
      membersLoading={false} membersError={null} memberPage={0} onMemberPageChange={() => {}} pageSize={50}
      authFetch={authFetch} onMembersChanged={() => {}} onOpenDetail={onOpenDetail}
      extraColumns={extraColumns} onExtraColumnsChange={onExtraColumnsChange}
      memberSort={memberSort} onMemberSortChange={onMemberSortChange}
    />,
  );
}

/** The column headings the members table shows for this page of members. */
export const memberColumnLabels = (members, targetType = 'Resource') =>
  visibleMemberColumns(targetType, members).map(c => c.label);
