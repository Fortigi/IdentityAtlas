import { useCallback, useMemo, useState } from 'react';
import {
  fetchCategoryItems,
  fetchEntityCore,
  getRootNodes,
  isExpandableItem,
  extrasFromCore,
  capItems,
} from '@ui/components/entityGraphShape';

// ─── useExpandableGraph ──────────────────────────────────────────────
// Drives the fanout-on-click behaviour shared by every entity detail
// page. Given the page's root entity (kind + id + extras) and the
// root-ring node spec, it exposes:
//
//   nodesWithExpansion    — the root-ring array with nested `children`
//                           arrays reflecting the current drill path
//   handleNodeClick(node) — toggles expansion for the clicked node
//                           (expand on first click, collapse on second,
//                           replace the open sibling when switching branches)
//   expandedPath          — keys of every node currently on the open
//                           branch, used by EntityGraph for styling
//   activeListItems / activeListLabel — the list rendered below the
//                           graph: the items of the deepest category
//                           drilled into, or null when only an item
//                           level is active
//   reset()               — drop the entire expansion (click "clear")
//
// Expansion is a stack of "steps". Each step records the node whose
// click triggered it, plus the children (items or categories) to
// attach under that node. Steps alternate kinds:
//   category-step  (kind='category') — fanout of items under a category
//   item-step      (kind='item')     — fanout of categories under an item

export default function useExpandableGraph({ rootEntityKind, rootEntityId, rootExtras, rootNodes, authFetch }) {
  const [path, setPath] = useState([]);
  const [loading, setLoading] = useState(false);

  const handleNodeClick = useCallback(async (node) => {
    if (!node || node.overflow) return;

    // The ring the clicked node sits on decides what stays open: everything
    // above it. So a second click on an open node collapses it, and a click on
    // one of its siblings replaces that branch instead of stacking under it.
    const level = levelOf(node, path, rootNodes);
    const base = path.slice(0, level);
    if (path[level]?.nodeKey === node.key) {
      setPath(base);
      return;
    }

    if (node.kind === 'item') {
      // An object the API marked as not openable for this reader stays a leaf.
      if (!isExpandableItem(node.entityKind) || node.accessible === false) return;
      setLoading(true);
      try {
        const core = await fetchEntityCore(node.entityKind, node.entityId, authFetch);
        if (!core) return;
        const extras = extrasFromCore(node.entityKind, core);
        const categoryNodes = getRootNodes(node.entityKind, core, extras);
        setPath([
          ...base,
          {
            nodeKey: node.key,
            kind: 'item',
            parent: { k: node.entityKind, id: node.entityId, label: node.label, extras },
            children: categoryNodes,
          },
        ]);
      } finally {
        setLoading(false);
      }
      return;
    }

    // Category click — fetch the list for this category under its parent
    // (root entity on the root ring, otherwise the item it hangs off).
    const parent = parentOf(base, { kind: rootEntityKind, id: rootEntityId, extras: rootExtras });
    setLoading(true);
    try {
      const items = await fetchCategoryItems(parent.kind, parent.id, node.key, authFetch, parent.extras || {});
      setPath([
        ...base,
        {
          nodeKey: node.key,
          kind: 'category',
          parent: { k: parent.kind, id: parent.id, extras: parent.extras },
          children: items,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }, [path, rootNodes, authFetch, rootEntityKind, rootEntityId, rootExtras]);

  // Turn the flat path into the nested tree EntityGraph wants. Each expanded
  // level is capped with capItems for the GRAPH ring only (too many orbiting
  // nodes is unreadable); the full list lives in activeListItems below.
  const nodesWithExpansion = useMemo(() => {
    function attach(level, remainingPath) {
      if (remainingPath.length === 0) return level;
      const [first, ...rest] = remainingPath;
      return level.map(n => {
        if (n.key === first.nodeKey) {
          return { ...n, children: capItems(attach(first.children, rest)) };
        }
        return n;
      });
    }
    return attach(rootNodes, path);
  }, [rootNodes, path]);

  const expandedPath = useMemo(() => path.map(p => p.nodeKey), [path]);

  // The list below mirrors the deepest *category* step — that's the
  // level where the user last asked "show me the list of things".
  // Depth 0 with no path means nothing is selected yet.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const [activeListItems, activeListLabel, activeListKind] = useMemo(() => {
    for (let i = path.length - 1; i >= 0; i--) {
      if (path[i].kind === 'category') {
        return [path[i].children, deriveLabel(rootNodes, path, i), path[i].nodeKey];
      }
    }
    return [null, null, null];
  }, [path, rootNodes]);

  const reset = useCallback(() => setPath([]), []);

  return {
    nodesWithExpansion,
    expandedPath,
    handleNodeClick,
    activeListItems,
    activeListLabel,
    activeListKind,
    loading,
    reset,
    pathDepth: path.length,
  };
}

// Which ring a clicked node sits on: 0 for the root ring, i + 1 for the
// children of step i. EntityGraph hands over laid-out nodes that carry their
// `depth`, which is exact. That matters because the same key can be open at
// two depths (a group's "Direct Members" → a nested group → its own "Direct
// Members"). A node without a depth is looked up by key, deepest ring first.
function levelOf(node, path, rootNodes) {
  if (Number.isInteger(node.depth)) return Math.min(node.depth, path.length);
  for (let i = path.length - 1; i >= 0; i--) {
    if (path[i].children.some(c => c.key === node.key)) return i + 1;
  }
  return rootNodes.some(n => n.key === node.key) ? 0 : path.length;
}

// The entity whose categories are on the ring below `steps`: the most recently
// drilled-into item, or the page's root entity when no item is open.
function parentOf(steps, root) {
  for (let i = steps.length - 1; i >= 0; i--) {
    if (steps[i].kind === 'item') {
      return { kind: steps[i].parent.k, id: steps[i].parent.id, extras: steps[i].parent.extras };
    }
  }
  return root;
}

// Build a breadcrumb-style label like "Business Roles" or
// "Business Roles → BR-Employee-Base → Resources" so the list header
// tells you exactly which category you drilled into. The parts come
// straight from the node labels supplied by entityGraphShape, so the
// breadcrumb inherits their source-neutral vocabulary.
function deriveLabel(rootNodes, path, upto) {
  const parts = [];
  let level = rootNodes;
  for (let i = 0; i <= upto; i++) {
    const step = path[i];
    const match = level.find(n => n.key === step.nodeKey);
    if (match) parts.push(match.label);
    level = step.children;
  }
  return parts.join(' → ');
}
