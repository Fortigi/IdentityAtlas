import EntityLink from '@ui/components/EntityLink';
import LinksTable from './LinksTable';
import LinkStrength from './LinkStrength';
import { holdersOf } from './linkFormat';

// What belongs to a unit of people: the resources its members hold far more
// often than everyone else in the same tree (GET /api/contexts/:id/resource-links).

const LIMIT = 200;

function columns(onOpenDetail, data) {
  return [
    {
      key: 'resource', label: 'Resource',
      render: l => (
        <>
          <EntityLink kind="resource" id={l.resourceId} label={l.displayName} onOpenDetail={onOpenDetail} />
          <span className="block text-xs text-gray-600 dark:text-gray-400">{[l.resourceType, l.system].filter(Boolean).join(' · ')}</span>
        </>
      ),
    },
    { key: 'members', label: 'Members holding it', align: 'right', render: l => holdersOf(l.holders, data.members, l.share) },
    { key: 'others', label: 'Others in the tree', align: 'right', render: l => holdersOf(l.otherHolders, data.others, l.otherShare) },
    { key: 'strength', label: 'Link strength', render: l => <LinkStrength strength={l.strength} level={l.level} /> },
  ];
}

function Intro({ data }) {
  if (!data.tree || data.others === 0) {
    return <p className="text-sm text-gray-600 dark:text-gray-400">This is the top of its tree: there is nobody to compare its {data.members} members with.</p>;
  }
  return (
    <p className="text-sm text-gray-600 dark:text-gray-400">
      Its {data.members} members, sub-units included, compared with the {data.others} others in {data.tree.displayName}.
    </p>
  );
}

export default function ContextResourceLinks({ contextId, authFetch, onOpenDetail }) {
  return (
    <LinksTable
      url={`/api/contexts/${encodeURIComponent(contextId)}/resource-links?limit=${LIMIT}`}
      authFetch={authFetch}
      caption="Resources linked to this context"
      rowKey={l => l.resourceId}
      columns={data => columns(onOpenDetail, data)}
      intro={data => <Intro data={data} />}
      empty="No resource is held by enough of its members to compare."
    />
  );
}
