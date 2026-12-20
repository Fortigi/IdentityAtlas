import { useFetch } from '@ui/hooks/useFetch';
import ExpandedItemsList from '@ui/components/ExpandedItemsList';
import { clusterListUrl, clusterListTitle, clusterListItems } from './accessGraphPresentation';

// Under the graph: every member of the selected stacked card, sortable and
// exportable, since the graph itself shows only a few of them. With no card
// selected, a hint that the list is there.
export default function ClusterList({ cluster, anchorLabel, hasClusters, authFetch, onOpenDetail }) {
  const { data, loading, error } = useFetch(cluster ? clusterListUrl(cluster) : null, { authFetch, enabled: Boolean(cluster) });
  if (!cluster) {
    if (!hasClusters) return null;
    return (
      <div className="bg-surface border border-dashed border-border rounded-lg p-4 text-center text-sm text-text-muted">
        Click a stacked card in the graph to list everything it holds here, with an export to CSV.
      </div>
    );
  }
  if (error) return <p className="text-sm text-danger">The list could not be loaded: {error.message}</p>;
  return (
    <div className="flex flex-col gap-2">
      {data?.truncated && (
        <p className="text-sm text-warning">Only the first {data.members.length.toLocaleString()} are listed.</p>
      )}
      <ExpandedItemsList label={clusterListTitle(cluster, anchorLabel)} items={data ? clusterListItems(data.members) : null}
        loading={loading} onOpenDetail={onOpenDetail} />
    </div>
  );
}
