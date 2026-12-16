import EntityLink from '@ui/components/EntityLink';
import { friendlyLabel } from '@ui/utils/formatters';
import LinksTable from './LinksTable';
import LinkStrength from './LinkStrength';
import { holdersOf, holdersSentence, percent } from './linkFormat';

// Which contexts explain a resource: the units of persons or accounts, in every
// tree, whose members hold it far more often than the rest of their tree
// (GET /api/resources/:id/context-links).

const LIMIT = 200;

function Best() {
  return (
    <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
      title="The strongest context of its tree">
      Best in its tree
    </span>
  );
}

function columns(onOpenDetail) {
  return [
    {
      key: 'context', label: 'Context',
      render: l => (
        <>
          <EntityLink kind="context" id={l.contextId} label={l.displayName} onOpenDetail={onOpenDetail} />
          {l.bestInTree && <Best />}
          <span className="block text-xs text-gray-600 dark:text-gray-400">{friendlyLabel(l.contextType)} · in {l.tree.displayName}</span>
        </>
      ),
    },
    { key: 'members', label: 'Members holding it', align: 'right', render: l => holdersOf(l.holders, l.members, l.share) },
    { key: 'others', label: 'Others in the tree', align: 'right', render: l => holdersOf(l.otherHolders, l.others, l.otherShare) },
    { key: 'coverage', label: 'Of all holders', align: 'right', render: l => percent(l.coverage) },
    { key: 'strength', label: 'Link strength', render: l => <LinkStrength strength={l.strength} level={l.level} /> },
  ];
}

function Intro({ data }) {
  const who = holdersSentence(data.holders);
  return (
    <p className="text-sm text-gray-600 dark:text-gray-400">
      {who ? `Held by ${who}. ` : 'Nobody holds this resource. '}
      Each context is compared with the rest of its own tree; “Of all holders” says which part of the holders it accounts for.
    </p>
  );
}

export default function ResourceContextLinks({ resourceId, authFetch, onOpenDetail }) {
  return (
    <LinksTable
      url={`/api/resources/${encodeURIComponent(resourceId)}/context-links?limit=${LIMIT}`}
      authFetch={authFetch}
      caption="Contexts linked to this resource"
      rowKey={l => l.contextId}
      columns={() => columns(onOpenDetail)}
      intro={data => <Intro data={data} />}
      empty="No context holds enough of its holders to compare."
    />
  );
}
