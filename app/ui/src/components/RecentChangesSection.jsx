import { useState } from 'react';
import { formatDate } from '@ui/utils/formatters';
import { OP_STYLES, KIND_TO_TAB, renderSummaryWithLink } from './RecentChangesSection.helpers.jsx';

// ─── RecentChangesSection ────────────────────────────────────────────
// Collapsible timeline of relationship-level changes for the entity
// being viewed: assignments in/out, manager changes, containment shifts,
// identity-member links. Sits alongside the attribute-level Version
// History but reads the relationship tables so permission-debugging
// gets a single "what moved recently" surface.
//
// OP_STYLES / KIND_TO_TAB / renderSummaryWithLink live in
// RecentChangesSection.helpers.jsx so this file only exports the component
// (Vite fast-refresh requirement); the timeline tabs import them from there too.

export default function RecentChangesSection({
  events,
  addedCount,
  removedCount,
  sinceDays,
  loading,
  onOpenDetail,
}) {
  const [open, setOpen] = useState(false);
  const total = events?.length || 0;
  const hasData = total > 0;

  return (
    <div className="bg-surface border border-border rounded-lg overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-2.5 bg-canvas border-b border-border hover:bg-surface-raised"
      >
        <div className="flex items-center gap-2">
          <span className="text-text-muted text-xs">{open ? '▼' : '▶'}</span>
          <h3 className="text-sm font-semibold text-text">Recent Changes</h3>
          {sinceDays && <span className="text-xs text-text-muted">last {sinceDays} days</span>}
        </div>
        <div className="flex items-center gap-2 text-xs">
          {addedCount > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full font-medium bg-warning/10 text-warning border border-warning/30">
              +{addedCount}
            </span>
          )}
          {removedCount > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full font-medium bg-danger/10 text-danger border border-danger/30">
              −{removedCount}
            </span>
          )}
          {!hasData && !loading && (
            <span className="text-text-muted">No changes</span>
          )}
        </div>
      </button>

      {open && (
        <div className="max-h-[360px] overflow-y-auto">
          {loading ? (
            <div className="p-4 text-center text-sm text-text-muted">Loading…</div>
          ) : !hasData ? (
            <p className="p-4 text-sm text-text-muted italic">
              No relationship changes recorded in the last {sinceDays || 30} days.
            </p>
          ) : (
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {events.map((ev, i) => {
                  const style = OP_STYLES[ev.operation] || OP_STYLES.changed;
                  const target = KIND_TO_TAB[ev.counterpartyKind];
                  return (
                    <tr key={i} className="border-b border-border last:border-b-0">
                      <td className="px-4 py-2 align-top whitespace-nowrap text-xs text-text-muted w-44">
                        {formatDate(ev.at)}
                      </td>
                      <td className="px-2 py-2 align-top whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium border ${style.badge}`}>
                          {style.label}
                        </span>
                      </td>
                      <td className="px-4 py-2 align-top text-text">
                        {ev.counterpartyLabel && target && ev.counterpartyId ? (
                          <>
                            {renderSummaryWithLink(ev, target, onOpenDetail)}
                          </>
                        ) : (
                          <span>{ev.summary}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
