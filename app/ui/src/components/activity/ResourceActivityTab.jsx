// The Activity tab of a resource, in three parts:
//   - what the source was able to see here;
//   - who holds access here, and what was seen of them (usage/HolderUsageSection);
//   - who was active on the resource and on what it contains, also without access.
//
// A context owner gets the middle part only: the API refuses the other two, which
// are the activity of named colleagues. The page decides whether the tab is offered
// (ResourceDetailPage.jsx) and hands over the holder list it already asked for.
//
// Coverage comes first on purpose. A list of activity means nothing until the
// reader knows what was measured: an empty list on a measured resource is "not
// used", on an unmeasured one it is nothing at all.

import { Section } from '@ui/components/DetailSection';
import EntityLink from '@ui/components/EntityLink';
import ActivityTable, { TruncatedNote } from './ActivityTable';
import { actorOf, coverageText, emptyResourceText } from './activity.helpers';
import useActivity from './useActivity';
import HolderUsageSection from '@ui/components/usage/HolderUsageSection';
import { holdersOf } from '@ui/components/usage/holderUsage.helpers';

const EMPTY = { actors: [], coverage: [], truncated: false };

function ActorCell({ row, onOpenDetail }) {
  const actor = actorOf(row);
  const below = row.below && (
    <div className="text-xs text-gray-600 dark:text-gray-400">
      {row.resourceCount > 1 ? `in ${row.resourceCount} places below` : 'further down'}
    </div>
  );
  if (actor.kind === 'account') {
    return (
      <>
        <EntityLink kind="user" id={row.principalId} label={actor.label} onOpenDetail={onOpenDetail} />
        {below}
      </>
    );
  }
  return (
    <>
      <span className="text-gray-700 dark:text-gray-300"
        title={actor.kind === 'unmatched' ? 'The name the source logged; no account with this name is loaded.' : 'The source does not say who.'}>
        {actor.label}
      </span>
      {below}
    </>
  );
}

function Coverage({ coverage }) {
  return (
    <Section title="What is measured here">
      {coverage.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Nothing. No source reports which usage of this resource it can see.
        </p>
      ) : (
        <ul className="space-y-1 text-sm text-gray-700 dark:text-gray-300">
          {coverage.map(c => (
            <li key={`${c.activityType}|${c.observationKind}`}>
              {coverageText(c)}
              {c.note && <span className="text-gray-600 dark:text-gray-400"> ({c.note})</span>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export default function ResourceActivityTab({ resourceId, authFetch, onOpenDetail, holders = null, ownerScope = false }) {
  const data = useActivity(authFetch, ownerScope ? null : `/api/resources/${encodeURIComponent(resourceId)}/activity`, EMPTY);
  if (!data) return null;
  // An answer without the lists (an older server, a proxy's error page) reads as none.
  const actors = data.actors || [];
  const coverage = data.coverage || [];
  const withHolders = holdersOf(holders).length > 0;
  return (
    <div className="space-y-4">
      {!ownerScope && <Coverage coverage={coverage} />}
      {withHolders && <HolderUsageSection data={holders} onOpenDetail={onOpenDetail} />}
      {!ownerScope && <Section title="Who was active" count={actors.length || undefined}>
        {actors.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">{emptyResourceText(coverage)}</p>
        ) : (
          <>
            <ActivityTable rows={actors} firstColumn="Account"
              renderFirst={row => <ActorCell row={row} onOpenDetail={onOpenDetail} />} />
            <TruncatedNote truncated={data.truncated} />
          </>
        )}
      </Section>}
    </div>
  );
}
