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
      <div className="bg-white dark:bg-gray-800 border border-dashed border-gray-200 dark:border-gray-700 rounded-lg p-4 text-center text-sm text-gray-600 dark:text-gray-400">
        Click a stacked card in the graph to list everything it holds here, with an export to CSV.
      </div>
    );
  }
  if (error) return <p className="text-sm text-red-700 dark:text-red-300">The list could not be loaded: {error.message}</p>;
  return (
    <div className="flex flex-col gap-2">
      {data?.truncated && (
        <p className="text-sm text-amber-800 dark:text-amber-300">Only the first {data.members.length.toLocaleString()} are listed.</p>
      )}
      <ExpandedItemsList label={clusterListTitle(cluster, anchorLabel)} items={data ? clusterListItems(data.members) : null}
        loading={loading} onOpenDetail={onOpenDetail} />
    </div>
  );
}
