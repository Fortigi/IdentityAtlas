// Access graph — the "Worth a look" notes about the drawn graph. Pure.
//
// Only things the graph itself shows, so each note can select the node it is
// about: an account that reaches the focus more than one way, non-human
// accounts that get it, eligible holders, and a long chain of nesting.

import { findPaths } from './accessGraphLayout';
import { isNonHumanAccount } from './accessGraphPresentation';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function accessGraphFindings(graph, layout, max = 4) {
  const { focus } = graph;
  const up = graph.nodes.filter(n => layout.side.get(n.key) === 'up');
  const out = [];

  const twice = up.filter(n => n.kind === 'principal')
    .map(n => ({ n, paths: findPaths(layout, focus, n.key, 3) }))
    .filter(x => x.paths.length > 1);
  for (const { n, paths } of twice.slice(0, 2)) {
    out.push({ key: n.key, text: `${n.label} gets it ${paths.length} ways.` });
  }

  const nonHuman = up.filter(isNonHumanAccount);
  if (nonHuman.length) {
    out.push({ key: nonHuman[0].key, text: `${plural(nonHuman.length, 'service principal or managed identity gets', 'service principals or managed identities get')} it.` });
  }

  const eligible = layout.edges.filter(e => e.rel === 'eligible' && layout.side.get(e.from) === 'up');
  if (eligible.length) {
    out.push({ key: eligible[0].from, text: `${plural(eligible.length, 'holder is', 'holders are')} only eligible (not active yet).` });
  }

  // A system card sits a column beyond what it holds but is no step on a route,
  // so the steps are the columns the other nodes take (every column between
  // them and the centre is taken: a node is one step past its neighbour).
  const onRoute = up.filter(n => n.kind !== 'system');
  const steps = new Set(onRoute.map(n => layout.pos.get(n.key).x)).size;
  if (steps >= 3) {
    const far = onRoute.find(n => layout.pos.get(n.key).x === Math.min(...onRoute.map(u => layout.pos.get(u.key).x)));
    out.push({ key: far.key, text: `The longest route is ${steps} steps, from ${far.label}.` });
  }
  return out.slice(0, max);
}
