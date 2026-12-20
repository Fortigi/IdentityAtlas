// One row of the Shared matrices table (#1166, #1202).
//
// Two cells carry the page: "shared with" names the people the link was
// addressed to (nobody else can open it), and "opened by" shows which of them
// actually did. A share nobody ever opened reads as "Never opened" rather than
// a blank or a zero buried in a column, so unused links are easy to spot and
// clean up.
//
// "Manage" expands the same SharePanel the matrix bar and the wizard use, so
// recipients can be adjusted and the link copied from here too — Admin is a
// third window onto one share, never a second mechanism.

import { formatDate, formatRelativeTime } from '@ui/utils/formatters';
import Badge from '@ui/components/ui/Badge';
import Button from '@ui/components/ui/Button';
import SharePanel from '@ui/components/matrix/SharePanel';

function RecipientsCell({ recipients }) {
  if (!recipients || recipients.length === 0) {
    // Pre-#1166 shares predate named recipients; say so rather than showing a
    // blank cell that reads like "shared with nobody".
    return <span className="text-text-muted">Anyone with the link</span>;
  }
  return (
    <div className="space-y-0.5">
      {recipients.map(r => (
        <div key={r.userKey} className="whitespace-nowrap text-text" title={r.userKey}>
          {r.displayName || r.userKey}
        </div>
      ))}
    </div>
  );
}

function UsageCell({ usage, accessCount }) {
  if (!usage || usage.length === 0) {
    return <span className="text-warning">Never opened</span>;
  }
  return (
    <div className="space-y-0.5">
      {usage.map(u => (
        <div key={u.userKey} className="whitespace-nowrap text-text">
          <span className="font-medium">{u.userKey}</span>
          <span className="text-text-muted">
            {' — '}{u.accessCount}×, last {formatRelativeTime(u.lastAccessAt)}
          </span>
        </div>
      ))}
      <div className="text-xs text-text-muted">
        {accessCount} view{accessCount === 1 ? '' : 's'} in total
      </div>
    </div>
  );
}

function StatusCell({ share }) {
  if (share.revokedAt) {
    return (
      <Badge title={`Revoked by ${share.revokedBy || 'unknown'} on ${formatDate(share.revokedAt)}`}>
        Revoked
      </Badge>
    );
  }
  return <Badge variant="success">Active</Badge>;
}

export default function SharedMatrixRow({ share, busy, expanded, onToggle, onRevoke, onChanged }) {
  return (
    <>
    <tr className="align-top">
      <td className="px-4 py-3">
        <span className="font-medium text-text">{share.name}</span>
      </td>
      <td className="whitespace-nowrap px-4 py-3 text-text">
        {share.createdBy || 'unknown'}
        <div className="text-xs text-text-muted">{formatDate(share.createdAt)}</div>
      </td>
      <td className="px-4 py-3 text-xs">
        <RecipientsCell recipients={share.recipients} />
      </td>
      <td className="px-4 py-3 text-xs">
        <UsageCell usage={share.usage} accessCount={share.accessCount} />
      </td>
      <td className="px-4 py-3"><StatusCell share={share} /></td>
      <td className="whitespace-nowrap px-4 py-3 text-right">
        {!share.revokedAt && (
          <>
            <Button variant="secondary" onClick={() => onToggle(share.id)} ariaExpanded={!!expanded} className="mr-2">
              {expanded ? 'Close' : 'Manage'}
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => onRevoke(share)}>
              {busy ? 'Revoking…' : 'Revoke'}
            </Button>
          </>
        )}
      </td>
    </tr>
    {expanded && !share.revokedAt && (
      <tr>
        <td colSpan={6} className="bg-surface-raised px-4 py-3">
          <SharePanel share={share} onChanged={onChanged} />
        </td>
      </tr>
    )}
    </>
  );
}
