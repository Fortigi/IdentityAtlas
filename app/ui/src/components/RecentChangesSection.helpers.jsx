// Shared operation badges + counterparty-link rendering for the Recent Changes
// timeline. Extracted from RecentChangesSection.jsx so that file only exports a
// component (Vite fast-refresh requirement) while the user Timeline tab
// (EntityTimeline.jsx / UserTimeline.jsx) still shares one source of truth.

import { NoAccessName } from './EntityLink';

// Exported so the timeline tabs share the exact same operation badges. The
// classes name the `op-*` entries of the categorical palette in index.css
// (#1906) — one theme-aware token each, so no `dark:` twin.
export const OP_STYLES = {
  added:   { badge: 'bg-op-added-soft text-op-added-ink border-op-added-edge',         label: 'Added' },
  removed: { badge: 'bg-op-removed-soft text-op-removed-ink border-op-removed-edge',   label: 'Removed' },
  changed: { badge: 'bg-op-changed-soft text-op-changed-ink border-op-changed-edge',   label: 'Changed' },
};

export const KIND_TO_TAB = {
  user:             'user',
  resource:         'resource',
  'access-package': 'access-package',
  identity:         'identity',
  context:          'context',
};

// Split the summary around the counterparty label so the label renders
// as a link. The summary format is consistent (backend controls it), so
// a simple first-occurrence split is reliable and keeps the rest of the
// phrasing intact. A counterparty the API marked as not openable for this
// reader (a context owner, `accessible: false`) is named without a link.
export function renderSummaryWithLink(ev, target, onOpenDetail) {
  const label = ev.counterpartyLabel;
  const summary = ev.summary;
  const name = ev.accessible === false
    ? <NoAccessName label={label} />
    : (
      <button onClick={() => onOpenDetail?.(target, ev.counterpartyId, label)}
              className="text-info hover:underline font-medium">
        {label}
      </button>
    );
  const idx = summary.indexOf(label);
  if (idx < 0) return <><span>{summary} — </span>{name}</>;
  return (
    <>
      <span>{summary.slice(0, idx)}</span>
      {name}
      <span>{summary.slice(idx + label.length)}</span>
    </>
  );
}
