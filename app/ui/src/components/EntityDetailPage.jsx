import { useState, useEffect, useReducer, useMemo } from 'react';
import EntityGraph from './EntityGraph';
import { AttributesTable } from './EntityDetailLayout';
import ExpandedItemsList from './ExpandedItemsList';
import TabBar from './TabBar';
import EntityTimeline from './EntityTimeline';
import EntityDiff from './EntityDiff';
import useExpandableGraph from '@ui/hooks/useExpandableGraph';
import useTimeline from '@ui/hooks/useTimeline';
import { useIsSharedView } from '@ui/contexts/SharedViewContext';
import { useContextOwnerScope } from '@ui/contexts/ContextOwnerScopeContext';
import { getRootNodes } from './entityGraphShape';
import AccessGraphView from './accessGraph/AccessGraphView';
import { API_KIND } from './accessGraph/accessGraphPresentation';
import { useFeatureFlags } from '@ui/contexts/FeaturesContext';

// Tabs a recipient of a share link sees (#1166). The analyst-only tabs — the
// change Timeline, the Diff and the Risk panel with its override controls — are dropped:
// a business user who followed a link to one matrix has no use for them, and
// the override actions inside Risk would 403 for a roleless recipient anyway.
// A context owner exploring their team keeps every tab: the API scopes what each
// one reads (docs/architecture/context-owner-access.md), and the Risk panel is
// read-only in their view (RiskScoreSection).
const SHARED_VIEW_TABS = new Set(['attributes', 'relationships']);
// The timelines that can show usage: the two ends of an activity observation.
const USAGE_TIMELINE_KINDS = new Set(['user', 'resource']);

// The timeline's usage switch: on an account or a resource, and not for a context
// owner (the API refuses usage there). Without these props the switch is not shown.
function usageSwitch(entityKind, ownerScope, usage, onUsageChange) {
  return USAGE_TIMELINE_KINDS.has(entityKind) && !ownerScope ? { usage, onUsageChange } : {};
}

// Error guard — shown when the detail fetch rejects. Retry/Close only when onRetry.
function DetailErrorState({ entityLabel, error, onRetry, onClose }) {
  return (
    <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-700 rounded-lg p-6">
      <h2 className="text-red-800 dark:text-red-300 font-semibold">Error loading {entityLabel}</h2>
      <p className="text-red-600 dark:text-red-400 mt-1 text-sm">{error}</p>
      {onRetry && (
        <div className="flex gap-3 mt-3">
          <button onClick={onRetry} className="text-sm text-red-700 dark:text-red-400 underline hover:text-red-900 dark:hover:text-red-200">Retry</button>
          <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 underline hover:text-gray-700 dark:hover:text-gray-200">Close</button>
        </div>
      )}
    </div>
  );
}

// Left-side header content + close button, optionally wrapped in a card.
function DetailHeader({ headerCard, renderHeader, data, onClose }) {
  const headerInner = (
    <>
      <div>{renderHeader(data)}</div>
      <button onClick={onClose}
        className="text-gray-600 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700"
        title="Close tab">
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </>
  );

  return headerCard ? (
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-6 mb-4">
      <div className="flex items-start justify-between">{headerInner}</div>
    </div>
  ) : (
    <div className="flex items-start justify-between mb-4">{headerInner}</div>
  );
}

// Attributes tab body — wraps the table with optional before/extra render slots.
function AttributesTab({ data, attributeEntries, renderAttributesBefore, renderAttributesExtra }) {
  if (renderAttributesBefore || renderAttributesExtra) {
    return (
      <div className="space-y-4">
        {renderAttributesBefore?.(data)}
        <AttributesTable entries={attributeEntries} />
        {renderAttributesExtra?.(data)}
      </div>
    );
  }
  return <AttributesTable entries={attributeEntries} />;
}

// Relationships tab body — the access graph when it is switched on for this
// reader (the accessGraph flag; not yet for a share recipient), else the radial graph plus the expanded-items list / empty state.
function RelationshipsTab({ data, graph, graphCenterLabel, getDisplayName, renderRelationshipsExtra, onOpenDetail, accessGraph }) {
  if (accessGraph) {
    return (
      <div className="space-y-4">
        <AccessGraphView key={`${accessGraph.entityKind}:${accessGraph.entityId}`} {...accessGraph}
          entityName={getDisplayName(data)} onOpenDetail={onOpenDetail} />
        {renderRelationshipsExtra?.(data, graph)}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-3">
        <EntityGraph
          centerLabel={graphCenterLabel}
          centerSubLabel={getDisplayName(data)}
          nodes={graph.nodesWithExpansion}
          expandedPath={graph.expandedPath}
          onNodeClick={graph.handleNodeClick}
        />
        {graph.pathDepth > 0 && (
          <div className="text-xs text-gray-600 dark:text-gray-500 text-center pb-2">
            <span className="font-medium text-gray-600 dark:text-gray-300">{graph.activeListLabel}</span>
            {' — '}
            <button onClick={graph.reset} className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 underline">collapse</button>
          </div>
        )}
      </div>
      {graph.pathDepth > 0 ? (
        <ExpandedItemsList
          label={graph.activeListLabel}
          items={graph.activeListItems}
          loading={graph.loading}
          onOpenDetail={onOpenDetail}
        />
      ) : (
        <div className="bg-white dark:bg-gray-800 border border-dashed border-gray-200 dark:border-gray-700 rounded-lg p-6 text-center">
          <p className="text-sm text-gray-600 dark:text-gray-500">Click a node in the graph to fan it out; click again to collapse.</p>
        </div>
      )}
      {renderRelationshipsExtra?.(data, graph)}
    </div>
  );
}

// The body of whichever tab is open.
function ActiveTabPanel({ tab, data, attributes, relationships, timeline, diff, renderRisk, renderCustomTab, openTab }) {
  if (tab === 'attributes') return <AttributesTab data={data} {...attributes} />;
  if (tab === 'relationships') return <RelationshipsTab data={data} {...relationships} />;
  if (tab === 'timeline') return <EntityTimeline {...timeline} />;
  if (tab === 'diff') return <EntityDiff {...diff} />;
  if (tab === 'risk') return renderRisk?.(data) ?? null;
  return renderCustomTab?.(tab, data, openTab) ?? null;
}

/**
 * Shared scaffold for entity detail pages (Resource, User, AccessPackage, Identity).
 *
 * Owns: data fetch, loading/error states, TabBar, all 4 tab panels.
 *
 * Props:
 *   entityKind            'resource' | 'user' | 'access-package' | 'identity'
 *   entityId              ID string used for fetching and hooks
 *   authFetch             from caller's useAuth()
 *   fetchData             async ({ entityId, authFetch }) => rawData
 *   cachedData            { core: rawData } — skip fetch when present (ignored when refreshKey > 0)
 *   onCacheData           optional: (id, kind, { core }) => void
 *   refreshKey            optional number; increment to force re-fetch ignoring cache
 *   getGraphRootExtras    (data) => extras object passed to getRootNodes + useExpandableGraph
 *   graphCenterLabel      string for EntityGraph center node label
 *   getDisplayName        optional: (data) => string for graph center sub-label
 *   getTabs               (data, attributeEntries) => [{key, label, count?}, ...]
 *   getAttributeEntries   (data) => [{key, label, value}, ...] — attribute table rows
 *   renderHeader          (data) => JSX — left-side header content only
 *   headerCard            optional bool — wraps header in a card (used by IdentityDetailPage)
 *   renderAttributesBefore optional: (data) => JSX — rendered above AttributesTable
 *   renderAttributesExtra optional: (data) => JSX — rendered below AttributesTable
 *   renderRelationshipsExtra optional: (data, graph) => JSX — rendered below ExpandedItemsList
 *   renderRisk            optional: (data) => JSX — risk tab content
 *   initialTab            optional: the tab to open on (default 'attributes'); a tab the
 *                         reader does not get falls back to Attributes
 *   renderCustomTab       optional: (key, data, openTab) => JSX — a tab of the caller's own
 *   onRetry               optional: () => void — shows Retry button in error state
 *   entityLabel           lowercase string for loading/error text
 *   onClose               () => void
 *   onOpenDetail          (kind, id, name) => void
 */
export default function EntityDetailPage({
  entityKind,
  entityId,
  authFetch,
  fetchData,
  cachedData,
  onCacheData,
  refreshKey = 0,
  getGraphRootExtras,
  graphCenterLabel,
  getDisplayName = (d) => d.attributes?.displayName,
  getTabs,
  getAttributeEntries,
  renderHeader,
  headerCard = false,
  renderAttributesBefore,
  renderAttributesExtra,
  renderRelationshipsExtra,
  renderRisk,
  initialTab = 'attributes',
  renderCustomTab,
  onRetry,
  entityLabel,
  onClose,
  onOpenDetail,
}) {
  const [data, setData] = useState(cachedData?.core || null);
  // loading/error are flipped synchronously inside the fetch effect; reducer
  // dispatches (not useState setters) keep that clear of set-state-in-effect.
  const [loading, setLoading] = useReducer((_, v) => v, !cachedData?.core);
  const [error, setError] = useReducer((_, v) => v, null);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [timelineDays, setTimelineDays] = useState(90);
  const [timelineUsage, setTimelineUsage] = useState(false);
  // The share recipient's narrowed tabs; not on a context owner's page.
  const sharedView = useIsSharedView();
  const ownerScope = useContextOwnerScope();
  const narrowTabs = sharedView && !ownerScope;
  // A context owner gets it too (the API marks what they may open); a share link's recipient not yet.
  const accessGraphOn = useFeatureFlags().accessGraph === true && !narrowTabs && Boolean(API_KIND[entityKind]);

  useEffect(() => {
    if (!refreshKey && cachedData?.core) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchData({ entityId, authFetch })
      .then(d => {
        if (!cancelled) {
          setData(d);
          onCacheData?.(entityId, entityKind, { core: d });
        }
      })
      .catch(e => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [entityId, authFetch, cachedData?.core, fetchData, onCacheData, entityKind, refreshKey]);

  const rootExtras = useMemo(
    () => (data ? getGraphRootExtras(data) : {}),
    [data, getGraphRootExtras],
  );

  const rootNodes = useMemo(
    () => (data ? getRootNodes(entityKind, data, rootExtras) : []),
    [data, entityKind, rootExtras],
  );

  const timeline = useTimeline(entityKind, entityId, authFetch, {
    sinceDays: timelineDays,
    enabled: activeTab === 'timeline',
    usage: timelineUsage,
  });

  const graph = useExpandableGraph({
    rootEntityKind: entityKind,
    rootEntityId: entityId,
    rootExtras,
    rootNodes,
    authFetch,
  });

  if (loading) {
    return <div className="flex items-center justify-center h-64 text-gray-500 dark:text-gray-400">Loading {entityLabel} details...</div>;
  }
  if (error) {
    return <DetailErrorState entityLabel={entityLabel} error={error} onRetry={onRetry} onClose={onClose} />;
  }
  if (!data) return null;

  const attributeEntries = getAttributeEntries(data);
  const allTabs = getTabs(data, attributeEntries);
  // getTabs callers emit `false`/`undefined` entries for feature-gated tabs;
  // filter those out before narrowing, so the shared view can't keep one.
  const tabs = narrowTabs
    ? allTabs.filter(t => t && SHARED_VIEW_TABS.has(t.key))
    : allTabs;
  // The share view narrows the tabs, so the one asked for may not be there.
  const shownTab = tabs.some(t => t && t.key === activeTab) ? activeTab : 'attributes';

  return (
    <div>
      <DetailHeader headerCard={headerCard} renderHeader={renderHeader} data={data} onClose={onClose} />

      <TabBar tabs={tabs} active={shownTab} onChange={setActiveTab} />

      <div className="mt-4">
        <ActiveTabPanel
          tab={shownTab}
          data={data}
          attributes={{ attributeEntries, renderAttributesBefore, renderAttributesExtra }}
          relationships={{ graph, graphCenterLabel, getDisplayName, renderRelationshipsExtra, onOpenDetail, accessGraph: accessGraphOn ? { entityKind, entityId, authFetch } : null }}
          timeline={{
            events: timeline.events, loading: timeline.loading, sinceDays: timelineDays, onSinceDaysChange: setTimelineDays, onOpenDetail,
            ...usageSwitch(entityKind, ownerScope, timelineUsage, setTimelineUsage),
          }}
          diff={{ entityKind, entityId, authFetch, onOpenDetail }}
          renderRisk={renderRisk}
          renderCustomTab={renderCustomTab}
          openTab={setActiveTab}
        />
      </div>
    </div>
  );
}
