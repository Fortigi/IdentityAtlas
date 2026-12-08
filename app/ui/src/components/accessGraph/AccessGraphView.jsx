import { useMemo, useState } from 'react';
import { useFetch } from '@ui/hooks/useFetch';
import { useIsDark } from '@ui/contexts/ThemeContext';
import AccessGraphCanvas from './AccessGraphCanvas';
import AccessGraphPanel from './AccessGraphPanel';
import AccessGraphToolbar from './AccessGraphToolbar';
import ClusterList from './ClusterList';
import { layoutGraph, openClusters, hideRelations } from './accessGraphLayout';
import { accessGraphFindings } from './accessGraphFindings';
import { API_KIND, detailTarget, accessGraphUrl, typeLabel } from './accessGraphPresentation';

const toggle = (set, value) => {
  const next = new Set(set);
  if (next.has(value)) next.delete(value); else next.add(value);
  return next;
};

/**
 * The access graph of one entity (the Relationships tab, behind the accessGraph flag).
 * Clicking "Centre the graph here" re-centres it on another node in place;
 * "Back to …" returns to the page's own entity.
 */
export default function AccessGraphView({ entityKind, entityId, entityName, authFetch, onOpenDetail }) {
  const isDark = useIsDark();
  const home = useMemo(() => ({ kind: API_KIND[entityKind], id: entityId, label: entityName }), [entityKind, entityId, entityName]);
  const [focus, setFocus] = useState(home);
  const [opts, setOpts] = useState({ depth: 2, direction: 'both', persons: false });
  const [selected, setSelected] = useState(null);
  const [hover, setHover] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set());

  const { data, loading, error } = useFetch(accessGraphUrl(focus, opts), { authFetch });

  const view = useMemo(() => {
    if (!data) return null;
    const rels = [...new Set(data.edges.map(e => e.rel))];
    const graph = hideRelations(openClusters(data, open), hidden);
    const layout = layoutGraph(graph);
    // Asked for an ownership record, the API centres on the resource it is about.
    const owned = data.ownershipRecord ? data.nodes.find(n => n.key === data.focus) : null;
    return { rels, graph, layout, owned, findings: accessGraphFindings(graph, layout) };
  }, [data, open, hidden]);

  const reset = (next) => { setSelected(null); setHover(null); setOpen(new Set()); setFocus(next); };
  const setOpt = (key) => (value) => { setSelected(null); setOpts(o => ({ ...o, [key]: value })); };
  const atHome = focus.kind === home.kind && focus.id === home.id;
  const selectedNode = view?.graph.nodes.find(n => n.key === selected) || null;
  const listed = selectedNode?.kind === 'cluster' ? selectedNode : null;
  const labelOf = (key) => view?.graph.nodes.find(n => n.key === key)?.label;

  return (
    <div className="flex flex-col gap-4">
      <AccessGraphToolbar {...opts} rels={view?.rels || []} hidden={hidden} isDark={isDark}
        onDirection={setOpt('direction')} onDepth={setOpt('depth')} onPersons={setOpt('persons')}
        onToggleRel={(rel) => setHidden(h => toggle(h, rel))} />
      {!atHome && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-700 dark:text-gray-300">
          <span>Centred on <b className="text-gray-900 dark:text-gray-100">{focus.label}</b></span>
          <button type="button" onClick={() => reset(home)} className="underline text-blue-700 hover:text-blue-900 dark:text-blue-300 dark:hover:text-blue-200">Back to {home.label}</button>
        </div>
      )}
      {view?.owned && (
        <div className="px-3 py-2 rounded-lg text-sm bg-blue-50 text-blue-900 dark:bg-blue-900/30 dark:text-blue-200">
          <b>{focus.label}</b> is the ownership of <b>{view.owned.label}</b>. The graph is centred on that {typeLabel(view.owned).toLowerCase()}: its owners are drawn with an Owner line, next to its members and what it gives.
        </div>
      )}
      {view?.graph && data.truncated && (
        <div className="px-3 py-2 rounded-lg text-sm bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
          This graph is too large to draw whole; the first 300 objects are shown. Use fewer steps, or one direction.
        </div>
      )}
      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_560px] min-w-0 overflow-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#374151_1px,transparent_1px)] bg-[size:20px_20px]">
          {error && <p className="p-6 text-sm text-red-700 dark:text-red-300">The access graph could not be loaded: {error.message}</p>}
          {!error && loading && <p className="p-6 text-sm text-gray-600 dark:text-gray-400">Loading the access graph…</p>}
          {!error && !loading && view && (
            <AccessGraphCanvas graph={view.graph} layout={view.layout} selected={selected} active={hover || selected}
              isDark={isDark} onSelect={(k) => setSelected(s => (s === k ? null : k))} onHover={setHover} />
          )}
        </div>
        {view && (
          <AccessGraphPanel graph={view.graph} layout={view.layout} selectedNode={selectedNode} isDark={isDark}
            summary={atHome ? data.summary : null} findings={view.findings} onPick={setSelected}
            onClear={() => setSelected(null)}
            onToggleCluster={(key) => setOpen(o => toggle(o, key))}
            onFocus={(node) => reset({ kind: node.kind, id: node.id, label: node.label })}
            onOpen={(node) => onOpenDetail?.(detailTarget(node), node.id, node.label)} />
        )}
      </div>
      {view && (
        <ClusterList cluster={listed} anchorLabel={labelOf(listed?.anchor)} authFetch={authFetch}
          hasClusters={view.graph.nodes.some(n => n.kind === 'cluster')}
          onOpenDetail={onOpenDetail} />
      )}
    </div>
  );
}
