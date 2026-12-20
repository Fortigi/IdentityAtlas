import { useMemo, useState, useRef, useEffect } from 'react';
import Button from '@ui/components/ui/Button';
import { useThemeTokens } from '@ui/contexts/ThemeContext';

// The graph's pulsing rings/edges use SVG SMIL <animate>, which the global
// prefers-reduced-motion CSS rule can't reach. Subscribe to the media query so
// we can drop those animations for users who ask for reduced motion.
function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    const handler = (e) => setReduce(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduce;
}

// ─── EntityGraph ──────────────────────────────────────────────────────
// Radial graph: the current entity sits in the middle, relationship nodes
// orbit around it. Clicking a node can "fan out" children — those render
// as a sub-ring arcing outward from the clicked node. The caller drives
// expansion by populating `children` on any node; the component itself
// only handles layout + rendering.
//
// props:
//   centerLabel   — short label for the center node ("User", "Resource", …)
//   centerSubLabel— optional second line under the label (entity name)
//   nodes         — root-ring [{ key, label, count, children? }]
//                   Any node may recursively carry `children: [...]`.
//   activeKey     — key of the currently selected leaf (optional)
//   onNodeClick   — (nodePathOrNode) => void   caller decides click semantics

// The graph's colours live in `src/index.css` as the `--viz-radial-*` tokens
// (#1905); these name them. An SVG `stroke=` / `fill=` / `stopColor=` is a
// presentation attribute and does not resolve `var()`, so the render pass
// resolves a name through `useThemeTokens()` into the literal colour.
const C = {
  edgeSelected:  '--viz-radial-edge-selected',
  edgeActive:    '--viz-radial-edge-active',
  edgeInactive:  '--viz-radial-edge-inactive',
  nodeDim:       '--viz-radial-node-dim',
  nodeDimText:   '--viz-radial-node-dim-text',
  pulse:         '--viz-radial-pulse',
  centreLabel:   '--viz-radial-centre-label',
  centreSub:     '--viz-radial-centre-sub',
  gradAccentFrom:  '--viz-radial-grad-accent-from',
  gradAccentMid:   '--viz-radial-grad-accent-mid',
  gradAccentTo:    '--viz-radial-grad-accent-to',
  gradAddedFrom:   '--viz-radial-grad-added-from',
  gradAddedMid:    '--viz-radial-grad-added-mid',
  gradAddedTo:     '--viz-radial-grad-added-to',
  gradRemovedFrom: '--viz-radial-grad-removed-from',
  gradRemovedMid:  '--viz-radial-grad-removed-mid',
  gradRemovedTo:   '--viz-radial-grad-removed-to',
  gradDimFrom:     '--viz-radial-grad-dim-from',
  gradDimTo:       '--viz-radial-grad-dim-to',
  gradCentreFrom:  '--viz-radial-grad-centre-from',
  gradCentreTo:    '--viz-radial-grad-centre-to',
};

const LIME_ACCENT     = { fill: 'url(#eg-grad-lime)',    stroke: '--viz-radial-accent-stroke', text: '--viz-radial-accent-text', label: '--viz-radial-accent-label' };
// Yellow-amber "fresh" tint for nodes that represent a relationship
// added inside the recent-changes window. Reads clearly against the
// green palette without screaming for attention.
const ADDED_ACCENT    = { fill: 'url(#eg-grad-added)',   stroke: '--viz-radial-added-stroke', text: '--viz-radial-added-text', label: '--viz-radial-added-label' };
// Muted rose for removed relationships — still legible but clearly
// different from any "healthy" node.
const REMOVED_ACCENT  = { fill: 'url(#eg-grad-removed)', stroke: '--viz-radial-removed-stroke', text: '--viz-radial-removed-text', label: '--viz-radial-removed-label' };

// Recent-change → styling lookups. A discriminant lookup keeps the render
// path flat instead of a ternary ladder over `recent`.
const ACCENT_BY_RECENT = { added: ADDED_ACCENT, removed: REMOVED_ACCENT };
const PULSE_BY_RECENT = { added: '--viz-radial-added-pulse', removed: '--viz-radial-removed-pulse' };

// Edge visual tiers, in priority order. `edgeTier` picks one and the render
// pass reads its opacity/stroke/width straight from here.
const EDGE_STYLE = {
  selected: { opacity: 0.95, stroke: C.edgeSelected, strokeWidth: 2.5 },
  onPath:   { opacity: 0.8,  stroke: C.edgeSelected, strokeWidth: 1.8 },
  active:   { opacity: 0.65, stroke: C.edgeActive,   strokeWidth: 1.4 },
  inactive: { opacity: 0.4,  stroke: C.edgeInactive, strokeWidth: 1 },
};

// Layout tuning — tweaked to keep 3 expansion levels readable.
const ROOT_RADIUS_MIN  = 80;
const ROOT_RADIUS_STEP = 8;
const ROOT_RADIUS_MAX  = 160;
const BRANCH_DISTANCE  = 100;     // px from parent to child fanout
const BRANCH_ARC_DEG   = 120;     // total arc fanned children occupy (capped)
const BRANCH_ARC_PER_CHILD_DEG = 24;

function formatCount(n) {
  if (n == null) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

// Base node radius shrinks one step per nesting level so the layout
// doesn't run off the viewbox when the user drills deep.
function radiusFor(count, depth) {
  const base = !count ? 18 : Math.min(32, 20 + Math.log10(count + 1) * 4);
  return Math.max(9, base - depth * 5);
}

// Walk the node tree, attaching {x, y, angle, depth} to each node so the
// render pass can stay dumb. Root ring sits evenly around the center; each
// expansion places its children on an arc extending outward from the parent.
function layoutTree(rootNodes, cx, cy) {
  const n = rootNodes.length;
  if (n === 0) return [];
  const rootR = Math.min(ROOT_RADIUS_MAX, ROOT_RADIUS_MIN + n * ROOT_RADIUS_STEP);

  const positioned = rootNodes.map((node, i) => {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    return layNode(node, cx + rootR * Math.cos(angle), cy + rootR * Math.sin(angle), angle, 0);
  });

  function layNode(node, x, y, outwardAngle, depth) {
    const laidChildren = [];
    if (node.children && node.children.length > 0) {
      const kids = node.children;
      const count = kids.length;
      const arcDeg = Math.min(BRANCH_ARC_DEG, Math.max(BRANCH_ARC_PER_CHILD_DEG * count, 30));
      const arcRad = (arcDeg * Math.PI) / 180;
      const step = count > 1 ? arcRad / (count - 1) : 0;
      const start = outwardAngle - arcRad / 2;
      const distance = Math.max(60, BRANCH_DISTANCE - depth * 10);
      for (let i = 0; i < count; i++) {
        const a = count === 1 ? outwardAngle : start + i * step;
        const cxx = x + distance * Math.cos(a);
        const cyy = y + distance * Math.sin(a);
        laidChildren.push(layNode(kids[i], cxx, cyy, a, depth + 1));
      }
    }
    return { ...node, x, y, depth, children: laidChildren };
  }

  return positioned;
}

// Flatten the tree into lists we can render in z-order: edges first,
// satellites second. Each entry carries its parent position for edge
// drawing.
function flatten(tree, parent) {
  const edges = [];
  const nodes = [];
  for (const node of tree) {
    nodes.push({ ...node, parentX: parent.x, parentY: parent.y, parentDepth: parent.depth ?? -1 });
    edges.push({ from: parent, to: node, depth: node.depth });
    if (node.children && node.children.length > 0) {
      const sub = flatten(node.children, node);
      edges.push(...sub.edges);
      nodes.push(...sub.nodes);
    }
  }
  return { edges, nodes };
}

// Priority-ranked visual tier for an edge, keyed into EDGE_STYLE.
function edgeTier({ selected, isOnPath, active }) {
  if (selected) return 'selected';
  if (isOnPath) return 'onPath';
  if (active) return 'active';
  return 'inactive';
}

// The main satellite circle's paint props. Green glow only suits the green
// palette, so amber/rose recent nodes skip it to keep the colour clean.
function nodeCircleProps(active, accent, recent, tokens) {
  return {
    fill: active ? accent.fill : 'url(#eg-grad-dim)',
    stroke: tokens[active ? accent.stroke : C.nodeDim],
    strokeWidth: active ? 1.75 : 1.25,
    filter: active && !recent ? 'url(#eg-glow)' : undefined,
  };
}

// ─── Render sub-parts ────────────────────────────────────────────────
// Each satellite/edge is its own tiny component so the map callbacks that
// place them stay trivial.

function GraphEdge({ edge: e, index, selected, isOnPath, reduceMotion }) {
  const tokens = useThemeTokens();
  const active = (e.to.count || 0) > 0 || e.to.kind === 'item';
  const style = EDGE_STYLE[edgeTier({ selected, isOnPath, active })];
  const animate = active && !selected && !isOnPath && !reduceMotion;
  return (
    <line
      x1={e.from.x}
      y1={e.from.y}
      x2={e.to.x}
      y2={e.to.y}
      stroke={tokens[style.stroke]}
      strokeWidth={style.strokeWidth}
      strokeDasharray={active ? '' : '3,3'}
      opacity={style.opacity}
    >
      {animate && (
        <animate attributeName="stroke-opacity" values="0.45;0.8;0.45"
          dur={`${4 + (index % 3)}s`} repeatCount="indefinite"
          begin={`${(index * 0.29) % 3}s`} />
      )}
    </line>
  );
}

// Soft pulsing halo around an active, unselected node.
function PulseRing({ n, r, index, onPath, reduceMotion }) {
  const tokens = useThemeTokens();
  const stroke = tokens[PULSE_BY_RECENT[n.recent] || C.pulse];
  return (
    <circle cx={n.x} cy={n.y} r={r + 4} fill="none"
      stroke={stroke} strokeWidth={1.1} opacity={onPath ? 0.6 : 0.35}>
      {!reduceMotion && (
        <>
          <animate attributeName="r" values={`${r + 4};${r + 8};${r + 4}`} dur={`${3.5 + index * 0.25}s`} repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.4;0.05;0.4" dur={`${3.5 + index * 0.25}s`} repeatCount="indefinite" />
        </>
      )}
    </circle>
  );
}

// The glyph inside a node: item nodes show an initial letter, category
// nodes show their formatted count.
function NodeGlyph({ n, isItem, accent, active }) {
  const tokens = useThemeTokens();
  if (isItem) {
    return (
      <text x={n.x} y={n.y + 4} textAnchor="middle" style={{ fontSize: '12px', fontWeight: 700, pointerEvents: 'none', fill: tokens[accent.text] }}>
        {(n.label || '?')[0]}
      </text>
    );
  }
  return (
    <text x={n.x} y={n.y + 4} textAnchor="middle" style={{ fontSize: Math.max(10, 13 - n.depth) + 'px', fontWeight: 800, pointerEvents: 'none', fill: tokens[active ? accent.text : C.nodeDimText] }}>
      {formatCount(n.count)}
    </text>
  );
}

// The caption drawn under a node circle.
function NodeLabel({ n, r, accent, active }) {
  const tokens = useThemeTokens();
  return (
    <text
      x={n.x}
      y={n.y + r + 13}
      textAnchor="middle"
      style={{
        fontSize: (10 - Math.min(2, n.depth)) + 'px',
        fontWeight: 600,
        fill: tokens[active ? accent.label : C.nodeDimText],
        letterSpacing: '0.02em',
        pointerEvents: 'none',
      }}
    >
      {truncate(n.label, 22)}
    </text>
  );
}

// A single satellite node: selection ring, pulse halo, circle, glyph, label.
function GraphNode({ node: n, index, selected, onPath, reduceMotion, onNodeClick }) {
  const tokens = useThemeTokens();
  const isItem = n.kind === 'item';
  const active = isItem || (n.count || 0) > 0;
  const accent = ACCENT_BY_RECENT[n.recent] || LIME_ACCENT;
  const r = radiusFor(isItem ? 1 : n.count, n.depth);
  const clickable = Boolean((active || isItem) && onNodeClick);
  const circle = nodeCircleProps(active, accent, n.recent, tokens);
  return (
    <g
      style={{ cursor: clickable ? 'pointer' : 'default' }}
      onClick={() => clickable && onNodeClick(n)}
    >
      {selected && (
        <circle cx={n.x} cy={n.y} r={r + 6} fill="none" stroke={tokens[accent.stroke]} strokeWidth={2} opacity={0.7} />
      )}
      {active && !selected && (
        <PulseRing n={n} r={r} index={index} onPath={onPath} reduceMotion={reduceMotion} />
      )}
      <circle cx={n.x} cy={n.y} r={r} {...circle} />
      <NodeGlyph n={n} isItem={isItem} accent={accent} active={active} />
      <NodeLabel n={n} r={r} accent={accent} active={active} />
    </g>
  );
}

export default function EntityGraph({
  centerLabel,
  centerSubLabel,
  nodes = [],
  activeKey,
  onNodeClick,
  // Path of expanded keys from root down, used to style the expansion chain
  // differently from the dormant branches. Caller tracks this state.
  expandedPath = [],
}) {
  const tokens = useThemeTokens();
  const baseWidth  = 520;
  const baseHeight = 420;
  // Tree expansions can push children well past the viewbox — scale up the
  // viewBox instead of clipping so deep drill-ins stay readable.
  const depth = expandedPath.length;
  const width  = baseWidth  + (depth >= 2 ? 220 : depth === 1 ? 120 : 0);
  const height = baseHeight + (depth >= 2 ? 200 : depth === 1 ? 100 : 0);
  const cx = width / 2;
  const cy = height / 2;
  const centerR = 40;

  const layout = useMemo(() => {
    const tree = layoutTree(nodes, cx, cy);
    return { tree, ...flatten(tree, { x: cx, y: cy, depth: -1 }) };
  }, [nodes, cx, cy]);

  const expandedSet = useMemo(() => new Set(expandedPath), [expandedPath]);

  // ─── Pan + zoom on the workspace ─────────────────────────────────────
  // Deep expansions can run past the viewBox edges. Wrap the contents in
  // a translatable/scalable group; allow pointer drag for pan, wheel for
  // zoom. A Reset button restores 1× / centered.
  const [pan, setPan]     = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const svgRef = useRef(null);
  const dragRef = useRef(null);     // { startX, startY, panX, panY, moved }

  // Convert a pixel delta on the rendered SVG to a viewBox-coordinate
  // delta. The SVG scales `width`/`height` to its rendered box, so one
  // CSS pixel == (width / boundingClientRect.width) viewBox units.
  function toViewBoxScale() {
    const svg = svgRef.current;
    if (!svg) return 1;
    const rect = svg.getBoundingClientRect();
    return rect.width > 0 ? width / rect.width : 1;
  }

  // Plain functions — React Compiler memoizes them automatically. Manual
  // useCallback() wrappers here were confusing the compiler (one of the
  // handlers closes over `toViewBoxScale`, a helper redefined on every
  // render, which made "existing memoization could not be preserved").
  function onPointerDown(e) {
    // Only the primary button initiates a pan; right-click and middle
    // pass through.
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragRef.current = {
      startX: e.clientX, startY: e.clientY,
      panX: pan.x, panY: pan.y,
      moved: false,
    };
  }

  function onPointerMove(e) {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    // Tiny twitches between mousedown and mouseup shouldn't be treated
    // as drags — they'd swallow legitimate node clicks. Only commit a
    // pan once the pointer has actually travelled.
    if (!dragRef.current.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    dragRef.current.moved = true;
    const k = toViewBoxScale();
    setPan({
      x: dragRef.current.panX + dx * k,
      y: dragRef.current.panY + dy * k,
    });
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  // Suppress the click that immediately follows a drag. Otherwise a long
  // drag that ends over a node would pop the node detail.
  function onClickCapture(e) {
    if (dragRef.current?.moved) {
      e.stopPropagation();
      e.preventDefault();
    }
  }

  function onWheel(e) {
    if (!svgRef.current) return;
    e.preventDefault();
    setScale(prev => {
      const next = Math.max(0.4, Math.min(3, prev * (e.deltaY > 0 ? 0.9 : 1.1)));
      return Number(next.toFixed(2));
    });
  }

  function resetView() {
    setPan({ x: 0, y: 0 });
    setScale(1);
  }

  const isDirty = pan.x !== 0 || pan.y !== 0 || scale !== 1;
  const reduceMotion = usePrefersReducedMotion();

  return (
    <div className="relative">
      {isDirty && (
        <Button
          variant="secondary"
          size="sm"
          onClick={resetView}
          className="absolute top-2 right-2 z-10 backdrop-blur-sm shadow-sm"
          title="Reset graph view to default position and zoom"
        >Reset view</Button>
      )}
      <span className="absolute bottom-2 left-2 z-10 text-3xs text-text-muted select-none pointer-events-none">
        drag to pan · wheel to zoom{scale !== 1 ? ` · ${Math.round(scale * 100)}%` : ''}
      </span>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto cursor-grab active:cursor-grabbing"
        style={{ maxHeight: '560px', touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerUp}
        onClickCapture={onClickCapture}
        onWheel={onWheel}
      >
      <defs>
        <radialGradient id="eg-grad-lime" cx="35%" cy="30%">
          <stop offset="0%" stopColor={tokens[C.gradAccentFrom]} />
          <stop offset="45%" stopColor={tokens[C.gradAccentMid]} />
          <stop offset="100%" stopColor={tokens[C.gradAccentTo]} />
        </radialGradient>
        {/* Recent-added — pale yellow fading into amber. Light enough
            that it doesn't shout, distinct enough to pop against green. */}
        <radialGradient id="eg-grad-added" cx="35%" cy="30%">
          <stop offset="0%"  stopColor={tokens[C.gradAddedFrom]} />
          <stop offset="45%" stopColor={tokens[C.gradAddedMid]} />
          <stop offset="100%" stopColor={tokens[C.gradAddedTo]} />
        </radialGradient>
        {/* Recent-removed — rose-pink so strikethrough/gone reads
            instantly without any danger-red alarm. */}
        <radialGradient id="eg-grad-removed" cx="35%" cy="30%">
          <stop offset="0%"  stopColor={tokens[C.gradRemovedFrom]} />
          <stop offset="45%" stopColor={tokens[C.gradRemovedMid]} />
          <stop offset="100%" stopColor={tokens[C.gradRemovedTo]} />
        </radialGradient>
        <radialGradient id="eg-grad-dim" cx="35%" cy="30%">
          <stop offset="0%" stopColor={tokens[C.gradDimFrom]} />
          <stop offset="100%" stopColor={tokens[C.gradDimTo]} />
        </radialGradient>
        <radialGradient id="eg-grad-center" cx="30%" cy="30%">
          <stop offset="0%" stopColor={tokens[C.gradCentreFrom]} />
          <stop offset="100%" stopColor={tokens[C.gradCentreTo]} />
        </radialGradient>
        <filter id="eg-glow" x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feColorMatrix in="blur" type="matrix"
            values="0 0 0 0 0.64  0 0 0 0 0.90  0 0 0 0 0.21  0 0 0 0.55 0" />
          <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>

      {/* Pan + zoom transform wraps every visual layer so they move
          together. Origin of scale is the centre of the viewBox so a
          symmetric zoom doesn't drag content off to one corner. */}
      <g transform={`translate(${pan.x} ${pan.y}) translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})`}>

      {/* Edges — parent to each child, drawn behind the nodes */}
      <g>
        {layout.edges.map((e, i) => (
          <GraphEdge
            key={`edge-${i}-${e.to.key}`}
            edge={e}
            index={i}
            selected={activeKey === e.to.key}
            isOnPath={expandedSet.has(e.to.key)}
            reduceMotion={reduceMotion}
          />
        ))}
      </g>

      {/* Nodes */}
      <g>
        {layout.nodes.map((n, i) => (
          <GraphNode
            key={`node-${n.key}`}
            node={n}
            index={i}
            selected={activeKey === n.key}
            onPath={expandedSet.has(n.key)}
            reduceMotion={reduceMotion}
            onNodeClick={onNodeClick}
          />
        ))}
      </g>

      {/* Center node — drawn on top so edges terminate inside it visually */}
      <g>
        <circle cx={cx} cy={cy} r={centerR + 3} fill="none" stroke={tokens[C.edgeSelected]} strokeWidth={1.25} opacity={0.5} />
        <circle cx={cx} cy={cy} r={centerR} fill="url(#eg-grad-center)" stroke={tokens[C.edgeSelected]} strokeWidth={1.75} />
        <text x={cx} y={cy - 2} textAnchor="middle" style={{ fontSize: '11px', fontWeight: 700, fill: tokens[C.centreLabel], letterSpacing: '0.04em', textTransform: 'uppercase' }}>
          {centerLabel}
        </text>
        {centerSubLabel && (
          <text x={cx} y={cy + 14} textAnchor="middle" style={{ fontSize: '11px', fontWeight: 600, fill: tokens[C.centreSub] }}>
            {truncate(centerSubLabel, 18)}
          </text>
        )}
      </g>
      </g>{/* end pan/zoom wrapper */}
    </svg>
    </div>
  );
}

function truncate(s, n) {
  if (!s) return '';
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
