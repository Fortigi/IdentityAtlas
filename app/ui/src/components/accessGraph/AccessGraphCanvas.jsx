import { useState } from 'react';
import { NODE_W, NODE_H, edgeGeometry, pathBetween } from './accessGraphLayout';
import { nodeLook, relStyle, edgeText, clusterLabel, sideCaptions, SYNC_ROLE_TEXT, holdsOf } from './accessGraphPresentation';

// The drawing: one SVG for the edges, a button per node on top. Hovering a node
// lights up its route to the focus (and names each step), the rest fades.
export default function AccessGraphCanvas({ graph, layout, selected, active, isDark, onSelect, onHover }) {
  const lit = active ? pathBetween(layout, active) : null;
  const labels = lit ? layout.edges.filter(lit.has) : [];
  const captions = sideCaptions(graph.focus, layout.edges);
  const byKey = new Map(graph.nodes.map(n => [n.key, n]));
  // A synced pair's line is drawn from its source to its copy, whichever way the walk crossed it.
  const geometry = (e) => {
    const [from, to] = layout.flipped?.has(e) ? [e.to, e.from] : [e.from, e.to];
    return edgeGeometry(layout.pos.get(from), layout.pos.get(to), layout.lane.get(e), layout.vertical?.has(e));
  };

  return (
    <div className="relative" style={{ width: layout.width, height: layout.height }}>
      {layout.captions.map(c => (
        <div key={c.key} className="absolute text-[11px] font-bold tracking-wider text-gray-600 dark:text-gray-400" style={{ left: c.x, top: c.y }}>{captions[c.key]}</div>
      ))}
      <svg aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-visible" width={layout.width} height={layout.height}>
        {layout.edges.map(e => {
          const a = layout.pos.get(e.from);
          const b = layout.pos.get(e.to);
          if (!a || !b) return null;
          const s = relStyle(e.rel);
          const on = lit?.has(e);
          return (
            <path key={`${e.from}>${e.to}>${e.rel}`} d={geometry(e).d} fill="none"
              stroke={isDark ? s.dark : s.light} strokeDasharray={s.dash === 'none' ? undefined : s.dash}
              strokeWidth={on ? 2.75 : 1.5} strokeLinecap="round" strokeLinejoin="round"
              opacity={lit ? (on ? 1 : 0.15) : 0.85} />
          );
        })}
      </svg>
      {graph.nodes.map(n => {
        const p = layout.pos.get(n.key);
        if (!p) return null;
        return (
          <GraphNode key={n.key} node={n} x={p.x} y={p.y} isFocus={n.key === graph.focus} syncRole={layout.syncRole?.get(n.key)}
            selected={selected === n.key} dim={Boolean(lit) && !lit.nodes.has(n.key) && n.key !== graph.focus}
            onSelect={onSelect} onHover={onHover} />
        );
      })}
      {labels.map(e => {
        const { mid } = geometry(e);
        const s = relStyle(e.rel);
        const color = isDark ? s.dark : s.light;
        return (
          <div key={`l:${e.from}>${e.to}>${e.rel}`} className="absolute -translate-x-1/2 whitespace-nowrap pointer-events-none"
            style={{ left: Math.round(mid.x), top: Math.round(mid.y - 9) }}>
            <span className="inline-block px-1.5 rounded-full bg-white dark:bg-gray-900 border text-[11px] leading-[14px] font-semibold"
              style={{ borderColor: color, color }}>{edgeText(e, byKey)}</span>
          </div>
        );
      })}
    </div>
  );
}

function GraphNode({ node, x, y, isFocus, syncRole, selected, dim, onSelect, onHover }) {
  const look = nodeLook(node);
  const label = node.kind === 'cluster' ? clusterLabel(node) : node.label;
  // A node may bring its own second line (the dashboard's counts); else its kind, or a cluster's hint.
  const sub = node.sub ?? (node.kind === 'cluster' ? (node.opened ? 'Open the list for the rest' : 'Click to show a few') : look.type + (node.system ? ` · ${node.system}` : ''));
  const badge = SYNC_ROLE_TEXT[syncRole];
  const base = isFocus
    ? 'bg-gray-900 border-gray-900 text-white dark:bg-gray-100 dark:border-gray-100 dark:text-gray-900'
    : 'bg-white border-gray-300 text-gray-900 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-100';
  const stack = node.kind === 'cluster' ? 'shadow-[3px_3px_0_-1px_#fff,3px_3px_0_0_#cbd5e1,6px_6px_0_-1px_#fff,6px_6px_0_0_#cbd5e1] dark:shadow-[3px_3px_0_-1px_#1f2937,3px_3px_0_0_#4b5563,6px_6px_0_-1px_#1f2937,6px_6px_0_0_#4b5563]' : 'shadow-sm';
  return (
    <button type="button" aria-label={`${label}, ${sub}${badge ? `, ${badge.toLowerCase()}` : ''}`} aria-pressed={selected} title={label}
      onClick={() => onSelect(node.key)} onMouseEnter={() => onHover(node.key)} onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(node.key)} onBlur={() => onHover(null)}
      className={`absolute flex items-center gap-2 px-2 rounded-lg border text-left transition-opacity hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 ${base} ${stack} ${selected ? 'ring-2 ring-blue-600 ring-offset-2 dark:ring-offset-gray-900' : ''}`}
      style={{ left: x, top: y, width: NODE_W, height: NODE_H, opacity: dim ? 0.3 : 1 }}>
      <NodeChip photo={node.photo} look={look} holds={holdsOf(node)} />
      {badge && (
        <span className="absolute -top-2 right-2 px-1.5 rounded-full border text-[10px] leading-[14px] font-semibold bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950 dark:text-blue-200 dark:border-blue-700">{badge}</span>
      )}
      <span className="min-w-0 flex flex-col">
        <span className="text-xs leading-4 font-semibold truncate">{label}</span>
        <span className={`text-[11px] leading-[14px] truncate ${isFocus ? 'text-gray-200 dark:text-gray-700' : 'text-gray-600 dark:text-gray-400'}`}>{sub}</span>
      </span>
    </button>
  );
}

// The profile photo of an account or person when there is one; otherwise, or
// when the image cannot be decoded, the icon of its kind. The failure is tied to
// the src, so a card that later gets another photo shows it. A context's icon
// carries a small badge of what its members are (`holds`, holdsOf).
function NodeChip({ photo, look, holds }) {
  const [failedSrc, setFailedSrc] = useState(null);
  if (photo && failedSrc !== photo) {
    return <img src={photo} alt="" onError={() => setFailedSrc(photo)} className="flex-none w-7 h-7 rounded-full object-cover bg-gray-100 dark:bg-gray-700" />;
  }
  return (
    <span className={`relative flex-none w-7 h-7 rounded-md flex items-center justify-center ${look.chip}`}>
      <Icon path={look.icon} size={16} />
      {holds && (
        <span data-testid="holds-badge" data-holds={holds.word}
          className={`absolute -bottom-1.5 -right-1.5 w-4 h-4 rounded-full ring-2 ring-white dark:ring-gray-800 flex items-center justify-center ${holds.look.chip}`}>
          <Icon path={holds.look.icon} size={10} />
        </span>
      )}
    </span>
  );
}

function Icon({ path, size }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
}
