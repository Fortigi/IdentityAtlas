import { useMemo, useState } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import { useIsDark } from '@ui/contexts/ThemeContext';
import { useContextOwnerScope } from '@ui/contexts/ContextOwnerScopeContext';
import AccessGraphCanvas from './AccessGraphCanvas';
import GraphZoomPane from './GraphZoomPane';
import AccessGraphPanel from './AccessGraphPanel';
import AccessGraphToolbar from './AccessGraphToolbar';
import ClusterList from './ClusterList';
import HoldingsList from './HoldingsList';
import { useAccountHoldings } from './useAccountHoldings';
import { ALL_HOLDINGS } from './accessGraphHoldings';
import { AccessGraphNotices, GraphBox } from './AccessGraphNotices';
import { viewOf } from './accessGraphViewModel';
import { API_KIND, detailTarget, accessGraphUrl } from './accessGraphPresentation';

// A context opens one step out (its members, sub-units and people); anything else two.
const depthFor = (kind) => (kind === 'context' ? 1 : 2);
// A context owner's graph stops two steps out (the API refuses more: routes/accessGraph.js OWNER_MAX_DEPTH).
const OWNER_MAX_DEPTH = 2;

const toggle = (set, value) => {
  const next = new Set(set);
  if (next.has(value)) next.delete(value); else next.add(value);
  return next;
};

/**
 * Under the graph: everything the account holds (when it is an account), or the
 * members of the selected card when that card is not one the holdings list answers.
 */
function ListsBelow({ holdings, listed, anchorLabel, hasClusters, name, authFetch, onOpenDetail, onClearSelection }) {
  return (
    <>
      {holdings.on && (
        <HoldingsList data={holdings.data} error={holdings.error} filter={holdings.filter} onFilter={holdings.choose}
          name={name} fromCard={holdings.fromCard} onOpenDetail={onOpenDetail}
          onShowAll={() => { onClearSelection(); holdings.choose(ALL_HOLDINGS); }} />
      )}
      <ClusterList cluster={holdings.fromCard ? null : listed} anchorLabel={anchorLabel} authFetch={authFetch}
        hasClusters={hasClusters && !holdings.on} onOpenDetail={onOpenDetail} />
    </>
  );
}

/**
 * The access graph of one entity (the Relationships tab, behind the accessGraph flag).
 * Clicking "Centre the graph here" re-centres it on another node in place;
 * "Back to …" returns to the page's own entity.
 */
export default function AccessGraphView({ entityKind, entityId, entityName, authFetch, onOpenDetail }) {
  const isDark = useIsDark();
  const maxDepth = useContextOwnerScope() ? OWNER_MAX_DEPTH : undefined;
  const home = useMemo(() => ({ kind: API_KIND[entityKind], id: entityId, label: entityName }), [entityKind, entityId, entityName]);
  const [focus, setFocus] = useState(home);
  const [opts, setOpts] = useState(() => ({ depth: depthFor(home.kind), direction: 'both', persons: false }));
  const [selected, setSelected] = useState(null);
  const [hover, setHover] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set());

  const { data, loading, error } = useFetch(accessGraphUrl(focus, opts), { authFetch });
  const view = useMemo(() => (data ? viewOf(data, open, hidden) : null), [data, open, hidden]);

  const reset = (next) => {
    setSelected(null); setHover(null); setOpen(new Set());
    if ((next.kind === 'context') !== (focus.kind === 'context')) setOpts(o => ({ ...o, depth: depthFor(next.kind) }));
    setFocus(next);
  };
  const setOpt = (key) => (value) => { setSelected(null); setOpts(o => ({ ...o, [key]: value })); };
  const atHome = focus.kind === home.kind && focus.id === home.id;
  const nodeAt = (key) => view?.graph.nodes.find(n => n.key === key);
  const selectedNode = nodeAt(selected) || null;
  const listed = selectedNode?.kind === 'cluster' ? selectedNode : null;
  const holdings = useAccountHoldings({ focus, authFetch, card: listed, graphFocus: view?.graph.focus });

  return (
    <div className="flex flex-col gap-4">
      <AccessGraphToolbar {...opts} maxDepth={maxDepth} rels={view?.rels || []} hidden={hidden} isDark={isDark}
        onDirection={setOpt('direction')} onDepth={setOpt('depth')} onPersons={setOpt('persons')}
        onToggleRel={(rel) => setHidden(h => toggle(h, rel))} />
      <AccessGraphNotices focus={focus} home={home} atHome={atHome} owned={view?.owned}
        truncated={Boolean(view && data.truncated)} onBack={() => reset(home)} />
      <div className="flex flex-wrap gap-4 items-start">
        <GraphBox error={error} loading={loading}>
          {view && (
            <GraphZoomPane width={view.layout.width} height={view.layout.height}>
              <AccessGraphCanvas graph={view.graph} layout={view.layout} selected={selected} active={hover || selected}
                isDark={isDark} onSelect={(k) => setSelected(s => (s === k ? null : k))} onHover={setHover} />
            </GraphZoomPane>
          )}
        </GraphBox>
        {view && (
          <AccessGraphPanel graph={view.graph} layout={view.layout} selectedNode={selectedNode} isDark={isDark}
            summary={atHome ? data.summary : null} holdings={holdings.summary} findings={view.findings} onPick={setSelected}
            onPickHoldings={(what) => { setSelected(null); holdings.pick(what); }}
            onClear={() => setSelected(null)}
            onToggleCluster={(key) => setOpen(o => toggle(o, key))}
            onFocus={(node) => reset({ kind: node.kind, id: node.id, label: node.label })}
            onOpen={(node) => onOpenDetail?.(detailTarget(node), node.id, node.label)} />
        )}
      </div>
      {view && (
        <ListsBelow holdings={holdings} listed={listed} anchorLabel={nodeAt(listed?.anchor)?.label} hasClusters={view.hasClusters}
          name={focus.label} authFetch={authFetch} onOpenDetail={onOpenDetail} onClearSelection={() => setSelected(null)} />
      )}
    </div>
  );
}
