import ConfidenceBar from './ConfidenceBar';
import EntityLink from './EntityLink';
import DeletedBadge from './DeletedBadge';
import Button from '@ui/components/ui/Button';
import { isSourceLinkedMember, memberAccountEnabled, groupSyncedMembers, isSyncedCopy } from '@ui/utils/linkedMembers';

const EM_DASH = '—';

const TH = 'px-2 py-1.5 text-left font-medium text-text-muted';
const TD = 'px-2 py-2 align-top text-text';

function EnabledCell({ enabled }) {
  if (enabled == null) return <span className="text-text-muted">{EM_DASH}</span>;
  return (
    <span className={`px-2 py-0.5 rounded-full ${enabled
      ? 'bg-success/10 text-success'
      : 'bg-danger/10 text-danger'}`}>
      {enabled ? 'Yes' : 'No'}
    </span>
  );
}

function MemberActions({ member, busy, onOverride }) {
  const ov = member.analystOverride;
  if (isSourceLinkedMember(member)) {
    return <span className="text-xs text-text-muted italic">Linked from source</span>;
  }
  return (
    <>
      <ConfidenceBar confidence={member.linkConfidence} />
      {ov && (
        <span className={`text-xs px-2 py-0.5 rounded-full border ${
          ov === 'confirmed' ? 'bg-success/10 text-success border-success/30'
            : ov === 'rejected' ? 'bg-danger/10 text-danger border-danger/30'
              : 'bg-surface-raised text-text border-border'
        }`}>{ov}</span>
      )}
      {/* No override buttons in a read-only view (onOverride absent): a reader cannot change a link. */}
      {onOverride && (ov ? (
        <Button variant="secondary" size="filter" disabled={busy}
          onClick={() => onOverride(member.principalId, 'clear')}>Undo</Button>
      ) : (
        <>
          <Button variant="success" size="filter" disabled={busy}
            onClick={() => onOverride(member.principalId, 'confirmed')}>Confirm</Button>
          <Button variant="danger" size="filter" disabled={busy}
            onClick={() => onOverride(member.principalId, 'rejected')}>Remove</Button>
        </>
      ))}
    </>
  );
}

// The line under a half of a synced account (see groupSyncedMembers): the source
// names the directories it is synced to, a copy the directory it comes from.
function SyncedNote({ member, group }) {
  if (group.length < 2) return null;
  const others = group.filter((g) => g !== member).map((g) => g.systemDisplayName).filter(Boolean);
  const where = [...new Set(others)].join(', ');
  const text = isSyncedCopy(member)
    ? `Same account, synced from ${where || 'another directory'}`
    : `Same account, synced to ${where || 'another directory'}`;
  return <div className="text-xs text-info">{text}</div>;
}

function MemberRow({ member, group = [member], busyMember, onOverride, onOpenDetail }) {
  const synced = group.length > 1;
  return (
    <tr className={synced ? 'bg-info/5' : undefined}>
      <td className={`${TD} ${synced ? 'border-l-4 border-info/40' : ''}`}>{member.systemDisplayName || EM_DASH}</td>
      <td className={`${TD} min-w-0`}>
        <EntityLink kind="user" id={member.principalId} label={member.displayName} accessible={member.accessible}
          onOpenDetail={onOpenDetail} className="font-medium text-info hover:underline text-left truncate block max-w-full" />
        {member.deleted && <DeletedBadge at={member.deletedAt} label="Deleted in source" />}
        {(member.userPrincipalName || member.isPrimary) && (
          <div className="text-xs text-text-muted truncate">
            {member.userPrincipalName || ''}
            {member.userPrincipalName && member.isPrimary ? ' · ' : ''}
            {member.isPrimary ? 'primary' : ''}
          </div>
        )}
        <SyncedNote member={member} group={group} />
      </td>
      <td className={TD}><EnabledCell enabled={memberAccountEnabled(member)} /></td>
      <td className={TD}>{member.accountType || EM_DASH}</td>
      <td className={`${TD} text-right`}>
        <div className="flex items-center justify-end gap-2">
          <MemberActions member={member} busy={busyMember === member.principalId} onOverride={onOverride} />
        </div>
      </td>
    </tr>
  );
}

// One line under the heading once an account is kept in two directories, so the
// row count is not read as the number of accounts.
function SyncedSummary({ groups }) {
  const syncedGroups = groups.filter((g) => g.length > 1).length;
  if (!syncedGroups) return null;
  return (
    <p className="text-xs text-text-muted -mt-2 mb-3">
      {groups.length} {groups.length === 1 ? 'account' : 'accounts'}; {syncedGroups === 1 ? 'one is' : `${syncedGroups} are`} kept in two directories (marked in blue).
    </p>
  );
}

export default function LinkedAccountsPanel({ members, busyMember, onOverride, onOpenDetail }) {
  const groups = groupSyncedMembers(members);
  return (
    <div className="bg-surface border border-border rounded-lg p-4">
      <h3 className="text-sm font-semibold text-text mb-3">Linked Accounts</h3>
      <SyncedSummary groups={groups} />
      {members.length === 0 ? (
        <p className="text-xs text-text-muted py-2">No linked accounts.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-surface-raised">
            <tr>
              <th scope="col" className={TH}>System</th>
              <th scope="col" className={TH}>Account</th>
              <th scope="col" className={TH}>Enabled</th>
              <th scope="col" className={TH}>Type</th>
              <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          {groups.map(group => (
            <tbody key={group[0].principalId} className="divide-y divide-border border-t border-border">
              {group.map(m => (
                <MemberRow key={m.principalId} member={m} group={group} busyMember={busyMember}
                  onOverride={onOverride} onOpenDetail={onOpenDetail} />
              ))}
            </tbody>
          ))}
        </table>
      )}
    </div>
  );
}
