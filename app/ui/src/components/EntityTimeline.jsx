import { pillClass } from '@ui/utils/pillStyles';
import { useMemo, useState } from 'react';
import { formatDate, formatDateOnly, friendlyLabel } from '@ui/utils/formatters';
import { OP_STYLES, KIND_TO_TAB, renderSummaryWithLink } from './RecentChangesSection.helpers.jsx';
import { CATEGORY_LABELS, categoriesIn, categoryDayLabel, foldBursts, withoutHidden } from './EntityTimeline.helpers';

// ─── EntityTimeline ────────────────────────────────────────────────────
// Horizontal timeline for the user-detail Timeline tab. Each "moment" (a
// distinct point in time from the _history audit) is a dot on a line,
// oldest on the left (e.g. the initial load) → newest on the right. A dot
// is coloured + labelled with what kind of change it was and how many
// (e.g. "2 attr · 1 rel"); clicking it expands the full detail below the
// line — attribute updates shown as before → after, relationship changes
// linked to their counterparty. Reuses RecentChangesSection's badges +
// link rendering so the two surfaces stay consistent.

const RANGES = [
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
  { days: 1095, label: 'All' },
];

const REL_KINDS = new Set(['assignment', 'relationship', 'identity-member', 'manager', 'review']);

// A context's interviews (uploads, extraction, claim decisions, roles set from a
// claim — GET /contexts/:id/timeline) count as their own kind.
function summarize(moment) {
  let attr = 0, rel = 0, interview = 0, created = false;
  for (const ev of moment.events) {
    if (ev.summary === 'Account created') created = true;
    if (ev.eventKind === 'attribute') attr += 1;
    else if (REL_KINDS.has(ev.eventKind)) rel += 1;
    else if (ev.eventKind === 'interview') interview += 1;
    else attr += 1;
  }
  return { attr, rel, interview, created };
}

// Dot border colour by kind, from the tokens (#1903): created = success (the
// start), relationship-involving = warning (access changed — the notable
// ones), an interview = violet, attribute-only = info. The dot
// itself is the surface with the change count in the text token inside it, so
// the number stays WCAG-readable regardless of the kind colour.
function dotBorder(moment) {
  const { rel, interview, created } = summarize(moment);
  if (created) return 'border-success';
  if (rel > 0) return 'border-warning';
  // The four kinds must stay apart, and `brand` is a green that sits next to
  // `success` (in dark mode #a3e635 vs #86efac), so the interview dot keeps a
  // violet of its own — now a theme-aware entry of the categorical palette
  // in index.css rather than a raw tier (#1906).
  if (interview > 0) return 'border-moment-interview-edge';
  return 'border-info';
}

function contextLabel(moment) {
  const byCategory = categoryDayLabel(moment.events);
  if (byCategory) return byCategory;
  const { attr, rel, interview, created } = summarize(moment);
  if (created) return 'Created';
  return [attr && `${attr} attr`, rel && `${rel} rel`, interview && `${interview} interview`].filter(Boolean).join(' · ');
}

// An attribute value as the rest of the app shows it: an ISO timestamp as a
// readable date and time, anything else as recorded.
function readableValue(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? formatDate(v) : v;
}

// `hideFields`: attribute names a page does not want on its timeline
// (bookkeeping stamps such as lastCalculatedAt); their events are skipped.
function visibleEvents(events, hideFields) {
  if (!hideFields?.length) return events || [];
  const hide = new Set(hideFields);
  return (events || []).filter(ev => !(ev.eventKind === 'attribute' && hide.has(ev.attribute?.field)));
}

function AttributeDiff({ attribute }) {
  return (
    <span className="text-xs">
      <span className="font-medium text-text">{friendlyLabel(attribute.field)}</span>
      <span className="text-text-muted mx-1">:</span>
      <span className="text-danger line-through mr-1">{readableValue(attribute.from)}</span>
      <span className="text-text-muted mr-1">&rarr;</span>
      <span className="text-success">{readableValue(attribute.to)}</span>
    </span>
  );
}

// One line of a day's detail: the time, what kind of change, and what happened.
function EventLine({ ev, onOpenDetail }) {
  const style = OP_STYLES[ev.operation] || OP_STYLES.changed;
  const target = KIND_TO_TAB[ev.counterpartyKind];
  const linkable = onOpenDetail && ev.counterpartyLabel && target && ev.counterpartyId;
  let body = <span>{ev.summary}</span>;
  if (ev.eventKind === 'attribute' && ev.attribute) body = <AttributeDiff attribute={ev.attribute} />;
  else if (linkable) body = renderSummaryWithLink(ev, target, onOpenDetail);
  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 text-xs text-text-muted tabular-nums shrink-0 w-12" title={formatDate(ev.at)}>
        {new Date(ev.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </span>
      <span className={`mt-0.5 inline-block px-2 py-0.5 rounded-full text-xs font-medium border shrink-0 ${style.badge}`}>
        {style.label}
      </span>
      <div className="text-sm text-text">
        {body}
        {ev.detail && <span className="block text-xs italic text-text-muted">{ev.detail}</span>}
      </div>
    </li>
  );
}

// A burst of like events (a list upload adding 40 people), folded to one line.
function BurstLine({ line, onOpenDetail }) {
  return (
    <li data-testid="timeline-burst">
      <details>
        <summary className="cursor-pointer text-sm text-text">{line.label}</summary>
        <ul className="mt-1 space-y-1 pl-4">
          {line.events.map((ev, i) => <EventLine key={i} ev={ev} onOpenDetail={onOpenDetail} />)}
        </ul>
      </details>
    </li>
  );
}

// People · Roles · Structure · Knowledge — shown when the events carry a category (a unit's timeline).
function CategoryFilter({ categories, hidden, onToggle }) {
  if (categories.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-1 px-4 pt-2" role="group" aria-label="Show">
      {categories.map(c => {
        const on = !hidden.has(c);
        return (
          <button key={c} type="button" aria-pressed={on} onClick={() => onToggle(c)}
            className={`px-2 py-0.5 rounded-full text-xs border ${on
              ? 'border-info/40 bg-info/10 text-info'
              : 'border-border text-text-muted'}`}>
            {CATEGORY_LABELS[c]}
          </button>
        );
      })}
    </div>
  );
}

export default function EntityTimeline({ events, loading, sinceDays, onSinceDaysChange, onOpenDetail, hideFields }) {
  const [hidden, setHidden] = useState(() => new Set());
  const categories = useMemo(() => categoriesIn(events), [events]);
  const toggleCategory = (c) => setHidden(prev => {
    const next = new Set(prev);
    if (next.has(c)) next.delete(c); else next.add(c);
    return next;
  });

  // Group events into one dot per DAY, oldest → newest (left → right). A day's
  // dot bundles everything that changed that day; clicking it lists them all.
  const moments = useMemo(() => {
    const byDay = new Map();
    for (const ev of withoutHidden(visibleEvents(events, hideFields), hidden)) {
      const d = new Date(ev.at);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (!byDay.has(key)) byDay.set(key, { at: ev.at, events: [] });
      const m = byDay.get(key);
      m.events.push(ev);
      if (new Date(ev.at) > new Date(m.at)) m.at = ev.at; // representative = latest that day
    }
    const arr = [...byDay.values()];
    for (const m of arr) m.events.sort((a, b) => new Date(a.at) - new Date(b.at));
    arr.sort((a, b) => new Date(a.at) - new Date(b.at));
    return arr;
  }, [events, hideFields, hidden]);

  // Default selection = the most recent moment (no effect needed, so it also
  // renders correctly server-side). Clicking a dot overrides it.
  const [sel, setSel] = useState(null);
  const selIdx = (sel != null && sel >= 0 && sel < moments.length) ? sel : moments.length - 1;

  const RangeSelector = (
    <div className="flex gap-1" role="group" aria-label="Time range">
      {RANGES.map(r => {
        const active = r.days === sinceDays;
        return (
          <button
            key={r.days}
            type="button"
            onClick={() => onSinceDaysChange?.(r.days)}
            aria-pressed={active}
            className={pillClass(active)}
          >
            {r.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="bg-surface border border-border rounded-lg">
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-border">
        <h3 className="text-sm font-semibold text-text">Timeline</h3>
        {RangeSelector}
      </div>
      <CategoryFilter categories={categories} hidden={hidden} onToggle={toggleCategory} />

      {loading ? (
        <div className="p-6 text-center text-sm text-text-muted">Loading timeline…</div>
      ) : moments.length === 0 ? (
        <p className="p-6 text-sm text-text-muted italic">No changes recorded in this period.</p>
      ) : (
        <>
          {/* Horizontal axis of dots */}
          <div className="overflow-x-auto pb-1">
            <div className="relative flex gap-8 px-6 pt-3 min-w-max">
              <div className="absolute left-6 right-6 top-[24px] h-0.5 bg-surface-raised" aria-hidden="true" />
              {moments.map((m, i) => {
                const isSel = i === selIdx;
                return (
                  <button
                    key={m.at}
                    type="button"
                    onClick={() => setSel(i)}
                    aria-pressed={isSel}
                    title={`${formatDateOnly(m.at)} — ${contextLabel(m)}`}
                    className="group relative z-10 flex w-20 shrink-0 flex-col items-center focus:outline-none"
                  >
                    <span
                      className={`flex items-center justify-center w-6 h-6 rounded-full bg-surface border-2 text-3xs font-bold tabular-nums text-text transition-transform ${dotBorder(m)} ${isSel ? 'scale-110 ring-2 ring-info' : 'group-hover:scale-105'}`}
                      title={`${m.events.length} change${m.events.length === 1 ? '' : 's'}`}
                    >
                      {m.events.length}
                    </span>
                    <span className="mt-2 text-3xs leading-tight text-center text-text-muted">{formatDateOnly(m.at)}</span>
                    <span className={`text-3xs leading-tight text-center ${isSel ? 'text-text font-medium' : 'text-text-muted'}`}>
                      {contextLabel(m)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detail of the selected day */}
          <div className="border-t border-border px-4 py-3">
            <h4 className="text-xs font-semibold text-text mb-2">
              {formatDateOnly(moments[selIdx].at)}
              <span className="ml-2 font-normal text-text-muted">{contextLabel(moments[selIdx])}</span>
            </h4>
            <ul className="space-y-2">
              {foldBursts(moments[selIdx].events).map((line, i) => (line.kind === 'burst'
                ? <BurstLine key={line.key} line={line} onOpenDetail={onOpenDetail} />
                : <EventLine key={i} ev={line.event} onOpenDetail={onOpenDetail} />))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
