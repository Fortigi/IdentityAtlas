// @vitest-environment jsdom
//
// A role portfolio's members — every one a business role — read like the
// Business Roles list: the role's type, its last review, users and resources,
// instead of the resource type, the enabled flag and the roles a role is in.

import { describe, it, expect, vi } from 'vitest';
import { visibleMemberColumns } from './ContextRelationshipsTab.helpers';
import { MembersPanel } from './ContextRelationshipsTab';
import { renderWithProviders, screen, userEvent, within } from '@ui/test-utils/renderWithProviders';

const MANUAL = { waysIn: ['Request'], waysOut: ['Review'], control: 'Manual', reviewRequired: true, reviewGap: false };
const AUTOMATIC = { waysIn: ['Rule'], waysOut: ['Rule'], control: 'Automatic', reviewRequired: false, reviewGap: false };
const NO_REVIEW = { complianceStatus: null, reviewDeadline: null, daysOverdue: 0, hasReviewConfigured: false };

const role = (id, displayName, { accessModel = MANUAL, review = NO_REVIEW, userCount = 0, resourceCount = 0, ...extra } = {}) => ({
  id, displayName, resourceType: 'BusinessRole', description: `${displayName} text`, enabled: true,
  holderCount: 99, businessRoles: [], ownerDisplayName: null,
  businessRole: { accessModel, review, userCount, resourceCount }, ...extra,
});
const group = (id, displayName) => ({
  id, displayName, resourceType: 'Group', description: null, enabled: true, holderCount: 4, businessRoles: [],
});

const labels = (members) => visibleMemberColumns('Resource', members).map(c => c.label);

function Panel({ members, onOpenDetail = vi.fn() }) {
  return (
    <MembersPanel
      contextId="c1" attrs={{ targetType: 'Resource', totalMemberCount: members.length, directMemberCount: members.length }}
      canEditMembers={false} includeDescendants={false} onIncludeDescendantsChange={() => {}}
      memberSearch="" onMemberSearchChange={() => {}} members={members} memberTotal={members.length}
      membersLoading={false} membersError={null} memberPage={0} onMemberPageChange={() => {}} pageSize={50}
      authFetch={vi.fn()} onMembersChanged={() => {}} onOpenDetail={onOpenDetail}
    />
  );
}

describe('role portfolio columns', () => {
  it('shows type, description, review status, users and resources — no status or business roles', () => {
    expect(labels([role('a', 'A'), role('b', 'B')])).toEqual(['Type', 'Description', 'Review Status', 'Users', 'Resources']);
  });

  it('shows the owner column once a role on the page has an owner', () => {
    expect(labels([role('a', 'A', { ownerDisplayName: 'Olivia Owner' }), role('b', 'B')]))
      .toEqual(['Type', 'Description', 'Review Status', 'Owner', 'Users', 'Resources']);
  });

  it('keeps the resource columns on a page that mixes roles and other resources', () => {
    expect(labels([role('a', 'A'), group('g', 'G')])).toEqual(['Type', 'Description', 'Status', 'Business roles', 'Users']);
  });

  it('keeps the resource columns when the rows carry no role facts', () => {
    expect(labels([{ ...role('a', 'A'), businessRole: undefined }])).not.toContain('Review Status');
  });
});

describe('role portfolio rows', () => {
  const rowOf = (name) => screen.getByText(name).closest('tr');

  it('shows each role as the Business Roles list does', () => {
    renderWithProviders(<Panel members={[
      role('a', 'Architect', { userCount: 14, resourceCount: 1085, review: { ...NO_REVIEW, complianceStatus: 'Compliant', reviewDeadline: '2026-11-01' } }),
      role('b', 'Data Steward', { accessModel: AUTOMATIC, userCount: 0, resourceCount: 3 }),
    ]} />);

    const architect = rowOf('Architect');
    expect(within(architect).getByText('Manual')).toBeInTheDocument();
    expect(within(architect).getByText('Compliant')).toBeInTheDocument();
    // The role's own holder count, not the resource member's holderCount (99).
    expect(within(architect).getByText('14')).toBeInTheDocument();
    expect(within(architect).getByText('1,085')).toBeInTheDocument();
    expect(within(architect).queryByText('99')).toBeNull();
    expect(within(architect).queryByText('BusinessRole')).toBeNull();
    expect(within(architect).queryByText('Active')).toBeNull();

    const steward = rowOf('Data Steward');
    expect(within(steward).getByText('Rule based')).toBeInTheDocument();
    expect(within(steward).getByText('Not required')).toBeInTheDocument();
    expect(within(steward).getByText('0')).toBeInTheDocument();
  });

  it('marks a role with people deciding but no review set up', () => {
    renderWithProviders(<Panel members={[role('a', 'Architect', { accessModel: { ...MANUAL, waysOut: ['Manual'], reviewGap: true } })]} />);
    expect(within(rowOf('Architect')).getByText('no review set up')).toBeInTheDocument();
  });

  it('opens the role from its row', async () => {
    const onOpenDetail = vi.fn();
    renderWithProviders(<Panel members={[role('a', 'Architect')]} onOpenDetail={onOpenDetail} />);
    await userEvent.click(screen.getByText('Architect'));
    expect(onOpenDetail).toHaveBeenCalledWith('access-package', 'a', 'Architect');
  });
});
