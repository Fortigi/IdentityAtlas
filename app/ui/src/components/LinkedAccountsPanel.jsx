import ConfidenceBar from './ConfidenceBar';
import EntityLink from './EntityLink';
import DeletedBadge from './DeletedBadge';
import { isSourceLinkedMember, memberAccountEnabled, groupSyncedMembers, isSyncedCopy } from '@ui/utils/linkedMembers';

const EM_DASH = '—';

const TH = 'px-2 py-1.5 text-left font-medium text-gray-600 dark:text-gray-400';
const TD = 'px-2 py-2 align-top text-gray-700 dark:text-gray-300';

function EnabledCell({ enabled }) {
  if (enabled == null) return <span className="text-gray-600 dark:text-gray-400">{EM_DASH}</span>;
  return (
    <span className={`px-2 py-0.5 rounded-full ${enabled
      ? 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300'
      : 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300'}`}>
      {enabled ? 'Yes' : 'No'}
    </span>
  );
}

function MemberActions({ member, busy, onOverride }) {
  const ov = member.analystOverride;
  if (isSourceLinkedMember(member)) {
    return <span className="text-xs text-gray-600 dark:text-gray-400 italic">Linked from source</span>;
  }
  return (
    <>
      <ConfidenceBar confidence={member.linkConfidence} />
      {ov && (
        <span className={`text-xs px-2 py-0.5 rounded-full border ${
          ov === 'confirmed' ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/20 dark:text-green-300 dark:border-green-700'
            : ov === 'rejected' ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-300 dark:border-red-700'
              : 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600'
        }`}>{ov}</span>
      )}
      {/* No override buttons in a read-only view (onOverride absent): a reader cannot change a link. */}
      {onOverride && (ov ? (
        <button disabled={busy} onClick={() => onOverride(member.principalId, 'clear')}
          className="text-xs px-2 py-1 rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50">Undo</button>
      ) : (
        <>
          <button disabled={busy} onClick={() => onOverride(member.principalId, 'confirmed')}
            className="text-xs px-2 py-1 rounded border border-green-300 dark:border-green-700 text-green-700 dark:text-green-300 hover:bg-green-50 dark:hover:bg-green-900/30 disabled:opacity-50">Confirm</button>
          <button disabled={busy} onClick={() => onOverride(member.principalId, 'rejected')}
            className="text-xs px-2 py-1 rounded border border-red-300 dark:border-red-700 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/30 disabled:opacity-50">Remove</button>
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
  return <div className="text-xs text-blue-700 dark:text-blue-300">{text}</div>;
}

function MemberRow({ member, group = [member], busyMember, onOverride, onOpenDetail }) {
  const synced = group.length > 1;
  return (
    <tr className={synced ? 'bg-blue-50/40 dark:bg-blue-900/10' : undefined}>
      <td className={`${TD} ${synced ? 'border-l-4 border-blue-300 dark:border-blue-700' : ''}`}>{member.systemDisplayName || EM_DASH}</td>
      <td className={`${TD} min-w-0`}>
        <EntityLink kind="user" id={member.principalId} label={member.displayName} accessible={member.accessible}
          onOpenDetail={onOpenDetail} className="font-medium text-blue-700 dark:text-blue-300 hover:underline text-left truncate block max-w-full" />
        {member.deleted && <DeletedBadge at={member.deletedAt} label="Deleted in source" />}
        {(member.userPrincipalName || member.isPrimary) && (
          <div className="text-xs text-gray-600 dark:text-gray-400 truncate">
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
    <p className="text-xs text-gray-600 dark:text-gray-400 -mt-2 mb-3">
      {groups.length} {groups.length === 1 ? 'account' : 'accounts'}; {syncedGroups === 1 ? 'one is' : `${syncedGroups} are`} kept in two directories (marked in blue).
    </p>
  );
}

export default function LinkedAccountsPanel({ members, busyMember, onOverride, onOpenDetail }) {
  const groups = groupSyncedMembers(members);
  return (
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-4">
      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">Linked Accounts</h3>
      <SyncedSummary groups={groups} />
      {members.length === 0 ? (
        <p className="text-xs text-gray-600 dark:text-gray-400 py-2">No linked accounts.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-700/50">
            <tr>
              <th scope="col" className={TH}>System</th>
              <th scope="col" className={TH}>Account</th>
              <th scope="col" className={TH}>Enabled</th>
              <th scope="col" className={TH}>Type</th>
              <th scope="col" className={TH}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          {groups.map(group => (
            <tbody key={group[0].principalId} className="divide-y divide-gray-100 dark:divide-gray-700 border-t border-gray-200 dark:border-gray-700">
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
