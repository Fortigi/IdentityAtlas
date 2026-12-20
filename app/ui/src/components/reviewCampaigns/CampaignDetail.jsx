import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { formatDate, formatDateOnly, formatUtcDay } from '@ui/utils/formatters';
import { stepLabel } from '@ui/components/businessRoles/review/reviewSteps';
import Button from '@ui/components/ui/Button';
import { TH_CLS } from '@ui/components/ui/tableStyles';
import { CAMPAIGN_STATUS, STATUS_INFO, progressText, repeatText, splitRequests } from './campaigns';

// ─── One review campaign ─────────────────────────────────────────────────
// What it asks and when, and how every role of its newest round stands. The
// roles nobody is Accountable for are listed apart, first: they are in scope but
// outside the campaign, because there is nobody to ask.

const CARD = 'rounded-lg border border-border bg-surface p-4';
const MUTED = 'text-xs text-text-muted';
// campaigns.js names a request's tone; here is what each tone looks like.
const TONE = {
  green: 'border-success/30 bg-success/10 text-success',
  amber: 'border-warning/30 bg-warning/10 text-warning',
  red: 'border-danger/30 bg-danger/10 text-danger',
  gray: 'border-border bg-surface-raised text-text-muted',
};

export function StatusBadge({ status }) {
  const info = STATUS_INFO[status] ?? { label: status, tone: 'gray' };
  return <span className={`inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[info.tone]}`}>{info.label}</span>;
}

function Fact({ label, children }) {
  return (
    <div>
      <dt className={MUTED}>{label}</dt>
      <dd className="text-sm text-text">{children}</dd>
    </div>
  );
}

function Facts({ campaign }) {
  const { round, scope } = campaign;
  const names = [...scope.portfolios.map(p => `${p.displayName} (portfolio)`), ...scope.roles.map(r => r.displayName)];
  return (
    <dl className={`${CARD} grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
      <Fact label="Status">{CAMPAIGN_STATUS[campaign.status]}</Fact>
      <Fact label="Reviews">{campaign.steps.map(stepLabel).join(' · ')}</Fact>
      <Fact label="Asked of">The Accountable of each role</Fact>
      <Fact label="How often">{repeatText(campaign.intervalMonths)}, {campaign.dueDays} days per round</Fact>
      <Fact label={round ? `Round ${round.number}` : 'First round'}>
        {round ? `${formatUtcDay(round.startsAt)} – due ${formatUtcDay(round.dueAt)}` : `starts ${formatUtcDay(campaign.startsOn)}`}
      </Fact>
      <Fact label="Progress">{progressText(round)}</Fact>
      <Fact label="Next round">{campaign.nextRoundOn && round ? formatUtcDay(campaign.nextRoundOn) : '—'}</Fact>
      <Fact label="Scope">{names.length ? names.join(', ') : 'Nothing: the roles it was about are gone'}</Fact>
    </dl>
  );
}

function Outside({ requests }) {
  if (requests.length === 0) return null;
  return (
    <section aria-label="Outside the campaign" className="rounded-lg border border-danger/30 bg-danger/10 p-4">
      <h4 className="text-sm font-semibold text-danger">
        Outside the campaign: {requests.length} {requests.length === 1 ? 'role has' : 'roles have'} nobody Accountable
      </h4>
      <p className="mt-1 text-sm text-danger">
        Nobody is asked to review {requests.length === 1 ? 'this role' : 'these roles'}. Set an Accountable on the role and the request goes to them.
      </p>
      <ul className="mt-2 list-disc pl-5 text-sm text-danger">
        {requests.map(r => <li key={r.id}>{r.roleName}{r.portfolioName ? <span className="text-xs"> · {r.portfolioName}</span> : null}</li>)}
      </ul>
    </section>
  );
}

function Requests({ requests }) {
  if (requests.length === 0) return null;
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-sm" aria-label="Roles asked">
        <thead className="bg-surface-raised">
          <tr>
            <th scope="col" className={TH_CLS}>Business role</th>
            <th scope="col" className={TH_CLS}>Role portfolio</th>
            <th scope="col" className={TH_CLS}>Asked</th>
            <th scope="col" className={TH_CLS}>Status</th>
            <th scope="col" className={TH_CLS}>Reviewed</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {requests.map(r => (
            <tr key={r.id}>
              <td className="px-4 py-2 text-text">{r.roleName}{r.roleDeleted && <span className={`${MUTED} ml-1`}>(deleted in source)</span>}</td>
              <td className="px-4 py-2 text-text">{r.portfolioName || '—'}</td>
              <td className="px-4 py-2 text-text">{r.accountable || '—'}</td>
              <td className="px-4 py-2"><StatusBadge status={r.status} /></td>
              <td className="px-4 py-2 text-xs text-text">{r.reviewedAt ? `${r.reviewedByName || r.reviewedBy} · ${formatDate(r.reviewedAt)}` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A button that asks once more before it acts.
function ConfirmButton({ label, confirmLabel, onConfirm, busy, danger = false }) {
  const [asking, setAsking] = useState(false);
  const variant = danger ? 'danger' : 'secondary';
  if (!asking) return <Button variant={variant} size="toolbar" onClick={() => setAsking(true)} disabled={busy}>{label}</Button>;
  return (
    <span className="inline-flex items-center gap-2">
      <Button variant={variant} size="toolbar" onClick={() => { setAsking(false); onConfirm(); }} disabled={busy}>{confirmLabel}</Button>
      <Button variant="ghost" size="action" onClick={() => setAsking(false)}>Keep it</Button>
    </span>
  );
}

export default function CampaignDetail({ campaignId, askedCanOpen, onBack, onChanged }) {
  const { authFetch } = useAuth();
  const url = `/api/review-campaigns/${encodeURIComponent(campaignId)}`;
  const { data: campaign, loading, error, reload } = useFetch(url, { authFetch });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  async function act(path, method, after) {
    setBusy(true);
    setActionError(null);
    try {
      const r = await authFetch(`${url}${path}`, { method });
      if (!r.ok) { setActionError((await r.json().catch(() => ({}))).error || `That did not work (HTTP ${r.status})`); return; }
      after();
    } catch (err) {
      setActionError(err.message || 'That did not work');
    } finally {
      setBusy(false);
    }
  }

  const back = <Button variant="link" size="action" onClick={onBack}>← All campaigns</Button>;
  if (loading && !campaign) return <div className="space-y-3">{back}<p className={MUTED}>Loading the campaign…</p></div>;
  if (error || !campaign) return <div className="space-y-3">{back}<p role="alert" className="text-sm text-danger">The campaign could not be loaded.</p></div>;

  const { asked, outside } = splitRequests(campaign.requests);
  return (
    <div className="space-y-4" data-testid="campaign-detail">
      {back}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold text-text">{campaign.name}</h3>
        <div className="flex items-center gap-2">
          {campaign.status !== 'ended' && (
            <ConfirmButton label="End the campaign" confirmLabel="Yes, stop asking" busy={busy} onConfirm={() => act('/end', 'POST', () => { reload(); onChanged(); })} />
          )}
          <ConfirmButton label="Delete" confirmLabel="Yes, delete it" busy={busy} danger onConfirm={() => act('', 'DELETE', () => { onChanged(); onBack(); })} />
        </div>
      </div>
      {actionError && <p role="alert" className="text-sm text-danger">{actionError}</p>}
      {!askedCanOpen && (
        <p role="alert" className="rounded border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          An Accountable without an Identity Atlas role cannot open their business roles yet, so they cannot do the review.
          Tick View for Accountable on the Business roles row under Admin → Roles &amp; Permissions → Relative permissions.
        </p>
      )}
      <Facts campaign={campaign} />
      {!campaign.round && <p className={MUTED}>Nobody is asked yet: the first round starts on {formatUtcDay(campaign.startsOn)}.</p>}
      {campaign.status === 'ended' && <p className={MUTED}>Ended on {formatDateOnly(campaign.endedAt)}. Nobody is asked any more; this is how its last round stood.</p>}
      <Outside requests={outside} />
      <Requests requests={asked} />
      {campaign.round && campaign.requests.length === 0 && <p className={MUTED}>This round asked about no role: nothing was in scope when it started.</p>}
    </div>
  );
}
