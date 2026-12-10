// What the view draws for one API answer: the graph after opening the chosen
// clusters and hiding the switched-off relations, its layout, the notes, and
// for an ownership record the resource the API centred on instead.

import { layoutGraph, openClusters, hideRelations } from './accessGraphLayout';
import { layoutContextGraph } from './accessGraphContextLayout';
import { accessGraphFindings } from './accessGraphFindings';

export function viewOf(data, open, hidden) {
  const rels = [...new Set(data.edges.map(e => e.rel))];
  const graph = hideRelations(openClusters(data, open), hidden);
  // A context at the centre is laid out around it: parent left, who answers for
  // it above, sub-units below, members right.
  const layout = graph.focus.startsWith('context:') ? layoutContextGraph(graph) : layoutGraph(graph);
  const owned = data.ownershipRecord ? data.nodes.find(n => n.key === data.focus) : null;
  return {
    rels, graph, layout, owned,
    findings: accessGraphFindings(graph, layout),
    hasClusters: graph.nodes.some(n => n.kind === 'cluster'),
  };
}
