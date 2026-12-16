// The Activity tab of an account: its sign-ins, and what it did on resources.
//
// A context owner sees the sign-ins only (as before this tab existed): what a
// colleague did where, over time, is not theirs to read, and the API refuses it.
// So that part is not even asked for on an owner's page.

import { Section } from '@ui/components/DetailSection';
import EntityLink from '@ui/components/EntityLink';
import UserActivitySection from '@ui/components/UserActivitySection';
import { useContextOwnerScope } from '@ui/contexts/ContextOwnerScopeContext';
import ActivityTable, { TruncatedNote } from './ActivityTable';
import useActivity from './useActivity';

const EMPTY = { resources: [], truncated: false };

function ResourceCell({ row, onOpenDetail }) {
  const details = [row.resourceType, row.systemName].filter(Boolean).join(' · ');
  return (
    <>
      <EntityLink kind="resource" id={row.resourceId} label={row.displayName || row.resourceId} onOpenDetail={onOpenDetail} />
      {details && <div className="text-xs text-gray-600 dark:text-gray-400">{details}</div>}
    </>
  );
}

function OnResources({ userId, authFetch, onOpenDetail }) {
  const data = useActivity(authFetch, `/api/user/${encodeURIComponent(userId)}/activity/resources`, EMPTY);
  if (!data) return null;
  // An answer without the list (an older server, a proxy's error page) reads as none.
  const resources = data.resources || [];
  return (
    <Section title="On resources" count={resources.length || undefined}>
      {resources.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          No activity on resources recorded for this account. That only means "not used" for resources whose usage is measured.
        </p>
      ) : (
        <>
          <ActivityTable rows={resources} firstColumn="Resource"
            renderFirst={row => <ResourceCell row={row} onOpenDetail={onOpenDetail} />} />
          <TruncatedNote truncated={data.truncated} />
        </>
      )}
    </Section>
  );
}

export default function UserActivityTab({ userId, authFetch, onOpenDetail }) {
  const ownerScope = useContextOwnerScope();
  return (
    <div className="space-y-4">
      <UserActivitySection userId={userId} authFetch={authFetch} onOpenDetail={onOpenDetail} />
      {!ownerScope && <OnResources userId={userId} authFetch={authFetch} onOpenDetail={onOpenDetail} />}
    </div>
  );
}
