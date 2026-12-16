import { useFetch } from '@ui/hooks/useFetch';
import EntityLink from '@ui/components/EntityLink';
import { LinkRows, LinksError } from '@ui/components/links/LinksTable';
import LinkStrength from '@ui/components/links/LinkStrength';
import { holdersOf } from '@ui/components/links/linkFormat';
import { delayText, measuredNote, moveDay, moversSummary, placeText, shownExceptions } from './moverFormat';

// The Movers section of a unit of persons: who joined and who left, what the
// joiners gained and the leavers lost shortly after, against the people who did
// not move, and who differs from the pattern (GET /api/contexts/:id/movers).

const NOTE = 'text-sm text-gray-600 dark:text-gray-400';
const SUB = 'block text-xs text-gray-600 dark:text-gray-400';
const H3 = 'text-sm font-semibold text-gray-900 dark:text-gray-100';

function Exceptions({ pattern, onOpenDetail }) {
  if (pattern.exceptionsTotal === 0) return '—';
  const { names, more } = shownExceptions(pattern);
  return (
    <ul className="space-y-0.5">
      {names.map(p => (
        <li key={p.identityId}><EntityLink kind="identity" id={p.identityId} label={p.displayName} onOpenDetail={onOpenDetail} /></li>
      ))}
      {more > 0 && <li className="text-xs text-gray-600 dark:text-gray-400">and {more} more</li>}
    </ul>
  );
}

// One direction's columns: `who` names the movers, `exception` what the exceptions are.
function columns({ who, exception }, onOpenDetail) {
  return [
    {
      key: 'resource', label: 'Resource',
      render: p => (
        <>
          <EntityLink kind="resource" id={p.deleted ? null : p.resourceId} label={p.displayName} onOpenDetail={onOpenDetail} />
          <span className={SUB}>{[p.resourceType, p.system, p.deleted && 'deleted'].filter(Boolean).join(' · ')}</span>
        </>
      ),
    },
    { key: 'movers', label: who, align: 'right', render: p => holdersOf(p.changed, p.of, p.share) },
    { key: 'others', label: 'Others in the same period', align: 'right', render: p => holdersOf(p.otherChanged, p.others, p.otherShare) },
    { key: 'delay', label: 'Typically', render: p => delayText(p.medianDays) },
    { key: 'strength', label: 'Pattern', render: p => <LinkStrength strength={p.strength} level={p.level} /> },
    { key: 'exceptions', label: exception, render: p => <Exceptions pattern={p} onOpenDetail={onOpenDetail} /> },
  ];
}

const GAINED = { who: 'Joiners who gained it', exception: 'Joiners without it now' };
const LOST = { who: 'Leavers who lost it', exception: 'Leavers who still have it' };

function Direction({ id, title, side, wording, movers, empty, onOpenDetail }) {
  return (
    <section className="space-y-3" aria-labelledby={id}>
      <h3 id={id} className={H3}>{title}</h3>
      {movers.measured === 0
        ? <p className={NOTE}>{empty}</p>
        : (
          <LinkRows links={side.patterns} columns={columns(wording, onOpenDetail)} rowKey={p => p.resourceId} caption={title}
            empty="No two of them had the same change." />
        )}
      {side.truncated && <p className="text-xs text-gray-600 dark:text-gray-400">The strongest {side.patterns.length} of {side.total} are listed.</p>}
    </section>
  );
}

function People({ label, side, placeLabel, placeOf, none, onOpenDetail }) {
  if (side.total === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-blue-700 hover:underline dark:text-blue-300">{label} ({side.total})</summary>
      <ul className="mt-2 space-y-1 text-sm text-gray-700 dark:text-gray-300">
        {side.people.map(p => (
          <li key={p.identityId}>
            <EntityLink kind="identity" id={p.identityId} label={p.displayName} onOpenDetail={onOpenDetail} />
            <span className="text-gray-600 dark:text-gray-400"> · {moveDay(p)} · {placeLabel} {placeText(placeOf(p), none)}</span>
          </li>
        ))}
      </ul>
      {side.truncated && <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">Only the latest {side.people.length} are listed.</p>}
    </details>
  );
}

export default function ContextMovers({ contextId, authFetch, onOpenDetail }) {
  const { data, loading, error, reload } = useFetch(`/api/contexts/${encodeURIComponent(contextId)}/movers`, { authFetch });

  if (loading) return <p className={NOTE}>Comparing…</p>;
  if (error) return <LinksError error={error} reload={reload} />;
  if (!data) return null;

  const anyone = data.joiners.total + data.leavers.total > 0;
  return (
    <div className="space-y-5">
      <p className={NOTE}>{moversSummary(data)}{anyone && ` ${measuredNote(data)}`}</p>
      {anyone && (
        <>
          <div className="space-y-2">
            <People label="Who joined" side={data.joiners} placeLabel="from" placeOf={p => p.from} none="outside (new)" onOpenDetail={onOpenDetail} />
            <People label="Who left" side={data.leavers} placeLabel="to" placeOf={p => p.to} none="outside (left)" onOpenDetail={onOpenDetail} />
          </div>
          {data.window.logSince && (
            <>
              <Direction id="movers-gained" title="What joiners gained" side={data.gained} wording={GAINED} movers={data.joiners}
                empty="No recent joiner to measure." onOpenDetail={onOpenDetail} />
              <Direction id="movers-lost" title="What leavers lost" side={data.lost} wording={LOST} movers={data.leavers}
                empty="No recent leaver to measure." onOpenDetail={onOpenDetail} />
            </>
          )}
        </>
      )}
    </div>
  );
}
