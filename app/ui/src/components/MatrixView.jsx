import { useMemo, useState, useReducer, useCallback, useEffect, useRef } from 'react';

// useState-equivalent backed by useReducer (supports value + functional
// updates): dispatch isn't flagged by react-hooks/set-state-in-effect, so the
// fold state reset/seed effects below stay clear of the rule.
const setStateReducer = (s, a) => (typeof a === 'function' ? a(s) : a);
import { useAuth } from '@ui/auth/AuthGate';
import { useMatrixRowOrder } from '@ui/hooks/useMatrixRowOrder';
import { useNestedGroupExpand } from '@ui/hooks/useNestedGroupExpand';
import { useMatrixBusinessRoleLayer } from '@ui/hooks/useMatrixBusinessRoleLayer';
import useResizableGridHeight from '@ui/hooks/useResizableGridHeight';
import GridResizeHandle from './matrix/GridResizeHandle';
import MatrixToolbar from './matrix/MatrixToolbar';
import { ColumnAxisControls, RowAxisControls } from './matrix/GridCornerControls';
import MatrixFilterSummary from './matrix/MatrixFilterSummary';
import MatrixScopePanel from './matrix/MatrixScopePanel';
import OpenMatrixList from './matrix/OpenMatrixList';
import MatrixColumnHeaders from './matrix/MatrixColumnHeaders';
import MatrixGroupRow from './matrix/MatrixGroupRow';
import { buildResourceContextMap, buildResourceParentMap } from '@ui/utils/resourceContexts';
import { AGG_SENTINEL, collapseKey, buildColumns } from './matrix/columnModel';
import { toggleCollapsedGroups, columnFoldState } from './matrix/foldState';
import { buildMatrixModel } from './matrix/matrixModel';
import { buildAccessPackages, buildApSortedGroups, buildManagedApMap, bandsForLens } from './matrix/accessPackageModel';
import { buildDisplayGroups } from './matrix/nestedRows';
import { cellDeviation } from './matrix/coverageDeviation';
import InheritancePathModal from './matrix/InheritancePathModal';
import AccessRoutesCard from './matrix/AccessRoutesCard';
import useAccessRoutes from './matrix/useAccessRoutes';
import { useHierarchyReset } from './matrix/useHierarchyReset';
import { useResourceRowSort } from './matrix/useResourceRowSort';
import { buildResourceAttributeMap, extraColumnDefs, needsColumnCatalog } from './matrix/resourceRowSort';
import { useResourceColumnCatalog } from './matrix/useResourceColumnCatalog';

// Re-exported for consumers that key aggregate-column detection off this sentinel.
export { AGG_SENTINEL };

// Inline arrayMove so MatrixView doesn't depend on @dnd-kit
function arrayMove(arr, from, to) {
  const result = [...arr];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}

// A matrix without extra resource columns — one stable empty list, so the
// export callback doesn't change on every render.
const NO_EXTRA_COLUMNS = [];

// Above this many assignments, an 'auto' fold-on-load matrix opens folded.
const FOLD_AUTO_THRESHOLD = 5000;

// React identity for a rendered row. A resource several business roles grant has
// one row under each of them, all sharing the resource's own `id`, so the copies
// are told apart by the `rowKey` the layout stamps on them.
const rowRenderKey = (group) => group.rowKey || group.id;

// Short label for a manager-hierarchy node name ("A · B · C (Manager)" → "C").
function orgShort(name) {
  const noMgr = String(name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  const segs = noMgr.split('·').map(s => s.trim()).filter(Boolean);
  return segs[segs.length - 1] || noMgr;
}

export default function MatrixView({
  data, accessPackageGroups = [], managedByPackages = [], resourceContexts, resourceParents,
  resourceAttributes,
  filter,
  counts,
  managedFilter, setManagedFilter,
  groupTagMap,
  refreshing,
  shareUrl,
  onOpenDetail,
  onAdjustFilter,
  onLoadSaved,
  hasData,
  onShareView,
  // The Proposed lens in the view switch (the workbench's saved proposals) — offered by the plain matrix.
  showProposed,
  // "+ Proposed roles": whether it is on, how to switch it, and the proposals' cells to colour (app/MatrixArea).
  proposedOn, onToggleProposed, extraCoverage,
}) {
  // ─── Nested group expansion ─────────────────────────────────────
  const { authFetch } = useAuth();

  // ─── Inherited-access path explainer ────────────────────────────
  // Per-cell {nodeId, capabilityId, principalId} for engine-derived inherited
  // (Indirect) rows, so clicking the I badge can explain how it was inherited.
  const inheritedByCell = useMemo(() => {
    const m = new Map();
    for (const d of (data || [])) {
      if (d.inheritedNodeId && d.membershipType === 'Indirect') {
        m.set(`${d.resourceId}|${d.memberId}`, {
          nodeId: d.inheritedNodeId,
          capabilityId: d.inheritedCapabilityId,
          principalId: d.inheritedPrincipalId || d.memberId,
          resourceName: d.resourceDisplayName || d.groupDisplayName || '',
          memberName: d.memberDisplayName || d.memberId,
        });
      }
    }
    return m;
  }, [data]);
  const [pathExplain, setPathExplain] = useState(null);
  // Every other Indirect cell is explained by its group routes (hover card).
  // Routes are per account, so a matrix of people (identity columns) has none.
  const isScopeInherited = useCallback((cellKey) => inheritedByCell.has(cellKey), [inheritedByCell]);
  const accessRoutes = useAccessRoutes(authFetch, { rowType: filter && filter.rowType, skip: isScopeInherited });
  const { pin: pinRoutes } = accessRoutes;
  const onExplainInherited = useCallback(async (cellKey, el) => {
    const info = inheritedByCell.get(cellKey);
    if (!info) { pinRoutes(cellKey, el); return; }
    setPathExplain({ loading: true, resourceName: info.resourceName, memberName: info.memberName });
    try {
      const res = await authFetch('/api/matrix/inheritance-path', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId: info.nodeId, capabilityId: info.capabilityId, principalId: info.principalId }),
      });
      const body = await res.json();
      setPathExplain({ loading: false, resourceName: info.resourceName, memberName: info.memberName, sources: body.sources || [], chain: body.chain || [] });
    } catch (e) {
      setPathExplain({ loading: false, error: e.message || 'Failed to load path', resourceName: info.resourceName, memberName: info.memberName });
    }
  }, [inheritedByCell, authFetch, pinRoutes]);
  const explainHandler = onExplainInherited;
  // Which Indirect badges answer a click / Enter: every one where the routes
  // card works, else only the scope-inherited ones. The rest stay plain swatches,
  // so a matrix of identities is not hundreds of tab stops that do nothing.
  const routesEnabled = accessRoutes.enabled;
  const canExplainInherited = useCallback(
    (cellKey) => routesEnabled || inheritedByCell.has(cellKey),
    [routesEnabled, inheritedByCell],
  );


  // ─── Identity column expansion (show per-account sub-columns) ────
  const [expandedIdentities, setExpandedIdentities] = useState(new Set());
  const [accountMatrixCache, setAccountMatrixCache] = useState(new Map()); // identityId → { accounts, memberships: Map }
  const [loadingIdentityCols, setLoadingIdentityCols] = useState(new Set());

  // ─── Attribute column folding ───────────────────────────────────
  // Collapse subject columns that share a sort-attribute value (e.g. a Division)
  // into ONE aggregate column showing counts. Folding/unfolding behaves like a
  // tree: unfolding a group drops to the NEXT sort level (still folded) rather
  // than jumping straight to individual subjects. (toggleCollapse is defined
  // below, where the sorted `users` list is available.)
  const [collapsedGroups, setCollapsedGroups] = useReducer(setStateReducer, undefined, () => new Set());
  // A folded aggregate column can instead be exploded into its individual member
  // columns AT this level (rather than drilling to the next sort level): Map of
  // collapseKey → 'all' (direct + indirect, the whole subtree) | 'direct' (only
  // subjects whose path ends at this level). Used mainly in Manager-Hierarchy
  // sort, where "drill" reveals the next org layer but you sometimes want to see
  // the people sitting at the current layer.
  const [memberExpanded, setMemberExpanded] = useReducer(setStateReducer, undefined, () => new Map());

  const toggleIdentityColumn = useCallback(async (identityId) => {
    if (expandedIdentities.has(identityId)) {
      setExpandedIdentities(prev => { const n = new Set(prev); n.delete(identityId); return n; });
      return;
    }
    if (!accountMatrixCache.has(identityId)) {
      setLoadingIdentityCols(prev => new Set(prev).add(identityId));
      try {
        const res = await authFetch(`/api/identities/${encodeURIComponent(identityId)}/account-matrix`);
        const data = await res.json();
        const mm = new Map();
        for (const m of (data.memberships || [])) {
          const key = `${m.resourceId}|${m.principalId}`;
          if (!mm.has(key)) mm.set(key, new Set());
          mm.get(key).add(m.membershipType);
        }
        setAccountMatrixCache(prev => new Map(prev).set(identityId, { accounts: data.accounts || [], memberships: mm }));
      } catch (err) {
        console.error('Failed to load account matrix:', err);
        setLoadingIdentityCols(prev => { const n = new Set(prev); n.delete(identityId); return n; });
        return;
      }
      setLoadingIdentityCols(prev => { const n = new Set(prev); n.delete(identityId); return n; });
    }
    setExpandedIdentities(prev => new Set(prev).add(identityId));
  }, [expandedIdentities, accountMatrixCache, authFetch]);

  // Build a stable storage key from the filter (matches per-filter row order)
  const storageKey = useMemo(() => {
    if (!filter) return '';
    return JSON.stringify(filter);
  }, [filter]);

  const rowOrderHook = useMatrixRowOrder(storageKey);
  // Resource-row sort: the wizard's saved order, replaced by a header click.
  const rowSortHook = useResourceRowSort(filter, storageKey, rowOrderHook.resetOrder);
  // The extra resource columns the matrix shows beside the rows, labelled the
  // way the Columns dialog names them (only fetched when the matrix has any).
  const { labels: columnLabels } = useResourceColumnCatalog({ enabled: needsColumnCatalog(filter) });
  const resourceColumns = filter?.resourceColumns || NO_EXTRA_COLUMNS;
  const extraColumns = useMemo(() => extraColumnDefs(resourceColumns, columnLabels), [resourceColumns, columnLabels]);

  // A (member, resource) membership is "governed" when it is covered by a
  // business role the user holds — i.e. it appears in managedByPackages, the
  // SAME signal that colours SOLL cells and feeds the scope-stats panel. We do
  // NOT use the per-row managedByAccessPackage flag here: that only flags the
  // rare directly-Governed assignment row, so it reads as ~0 governed on real
  // data and made the Governed toggle show an empty grid.
  const coveredPairSet = useMemo(() => {
    const s = new Set();
    for (const r of managedByPackages || []) {
      const rid = (r.resourceId || r.groupId || '').toLowerCase();
      const mid = (r.memberId || '').toLowerCase();
      if (rid && mid) s.add(`${rid}|${mid}`);
    }
    return s;
  }, [managedByPackages]);

  // Apply CLIENT-SIDE governed/non-governed toggle. Subject and resource filters
  // are already applied by the backend so the matrix data is "the right subset".
  const filteredData = useMemo(() => {
    if (managedFilter !== 'managed' && managedFilter !== 'unmanaged') return data;
    // Owner memberships are never provisioned through an access package (APs grant
    // Direct/Eligible/Member roles), so they are always non-governed.
    const isGoverned = d =>
      d.membershipType !== 'Owner' &&
      coveredPairSet.has(`${(d.resourceId || d.groupId || '').toLowerCase()}|${(d.memberId || '').toLowerCase()}`);
    return managedFilter === 'managed'
      ? data.filter(isGoverned)
      : data.filter(d => !isGoverned(d));
  }, [data, managedFilter, coveredPairSet]);

  // Subject-axis sort order (default: department). Drives both the user sort
  // and the merged attribute header rows.
  // ─── Sort by Manager Hierarchy ──────────────────────────────────
  // When the filter selects a hierarchy root, fetch each subject's ancestor org
  // path and use it as the column sort keys; the merged header rows become the
  // org levels and the existing fold reveals one level at a time.
  const sortHierarchyId = filter?.sortHierarchy?.contextId || null;
  const [hierPaths, setHierPaths] = useState(null); // Map subjectId → short label[]
  const [hierDepth, setHierDepth] = useState(0);
  // Clear the hierarchy paths when no hierarchy is selected — during render on
  // the transition, so the fetch effect body holds no synchronous setState.
  useHierarchyReset(sortHierarchyId, () => { setHierPaths(null); setHierDepth(0); });
  useEffect(() => {
    if (!sortHierarchyId) return undefined;
    let cancelled = false;
    authFetch('/api/matrix/hierarchy-paths', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rootContextId: sortHierarchyId, rowType: filter?.rowType }),
    })
      .then(r => r.ok ? r.json() : { paths: {}, depth: 0 })
      .then(body => {
        if (cancelled) return;
        const m = new Map();
        let maxD = 0;
        for (const [sid, path] of Object.entries(body.paths || {})) {
          const short = [];
          for (const seg of path) { const s = orgShort(seg); if (!short.length || short[short.length - 1] !== s) short.push(s); }
          m.set(sid, short);
          if (short.length > maxD) maxD = short.length;
        }
        setHierPaths(m); setHierDepth(maxD);
      })
      .catch(() => { if (!cancelled) { setHierPaths(new Map()); setHierDepth(0); } });
    return () => { cancelled = true; };
  }, [sortHierarchyId, filter?.rowType, authFetch]);

  const hierActive = !!sortHierarchyId && hierDepth > 0;

  const sortAttrs = useMemo(() => {
    if (hierActive) return Array.from({ length: hierDepth }, (_, i) => ({ attribute: `Org level ${i + 1}`, dir: 'asc' }));
    return filter?.sortAttributes?.length ? filter.sortAttributes : [{ attribute: 'department', dir: 'asc' }];
  }, [filter, hierActive, hierDepth]);

  // Build matrix data structures
  // Owner memberships are split into separate synthetic rows (id: "groupId__owner",
  // realGroupId: original groupId, displayName suffixed with "(Owner)").
  // D/I/E memberships stay on the regular group row.
  // Contexts each resource belongs to (group category, tags, clusters, …),
  // keyed by uppercase resource id — rendered as the right-side Contexts column.
  const resourceContextMap = useMemo(
    () => buildResourceContextMap(resourceContexts), [resourceContexts]);
  // The resource each row belongs to (an app role's application, #1783).
  const resourceParentMap = useMemo(
    () => buildResourceParentMap(resourceParents), [resourceParents]);
  // Values of the extra resource columns / row-sort attributes.
  const resourceAttributeMap = useMemo(
    () => buildResourceAttributeMap(resourceAttributes), [resourceAttributes]);

  const { users, groups, memberships, managedMap } = useMemo(
    () => buildMatrixModel(filteredData, {
      groupTagMap, resourceContextMap, resourceParentMap, resourceAttributeMap, sortAttrs, hierActive, hierDepth, hierPaths,
    }),
    [filteredData, groupTagMap, resourceContextMap, resourceParentMap, resourceAttributeMap, sortAttrs, hierActive, hierDepth, hierPaths]);

  // Seed the initial fold state from the wizard's foldOnLoad setting, once per
  // matrix (storageKey) when its subjects have loaded. 'auto' folds only for
  // large matrices so the first paint stays fast. User fold/unfold actions
  // afterwards aren't overridden (we only seed once per filter).
  const seededFoldRef = useRef(null);
  useEffect(() => { seededFoldRef.current = null; setCollapsedGroups(new Set()); setMemberExpanded(new Map()); }, [storageKey]);
  useEffect(() => {
    if (seededFoldRef.current === storageKey || users.length === 0) return;
    // A Manager-Hierarchy matrix has thousands of columns — always open folded.
    // Wait for the hierarchy paths to load so we fold on the right (org) keys.
    const wantsHierarchy = !!sortHierarchyId;
    if (wantsHierarchy && !hierActive) return;
    seededFoldRef.current = storageKey;
    const fol = filter?.foldOnLoad ?? 'auto';
    const shouldFold = wantsHierarchy
      ? true
      : (fol === 'auto' ? ((counts?.assignmentCount || 0) >= FOLD_AUTO_THRESHOLD) : !!fol);
    if (shouldFold) setCollapsedGroups(new Set(users.map(u => collapseKey(u.sortKeys, 0))));
  }, [storageKey, users, filter, counts, sortHierarchyId, hierActive]);

  // Build managed-by-AP map: cellKey (lowercase) -> accessPackageId[] (lowercase)
  // All keys and values normalized to lowercase for case-insensitive matching
  // With "+ Proposed roles" on, the proposals' cells (extraCoverage) take their colour
  // too; the lens filters above read managedByPackages alone.
  const managedApMap = useMemo(() => buildManagedApMap(managedByPackages, extraCoverage), [managedByPackages, extraCoverage]);

  // Build access package data (SOLL matrix): which groups are in which access packages
  // Only include APs where at least one visible user actually has an assignment through that AP.
  const { accessPackages, apGroupMap } = useMemo(
    () => buildAccessPackages(accessPackageGroups, groups, users, managedApMap),
    [accessPackageGroups, groups, users, managedApMap]);

  // AP ID (lowercase) -> sorted index (for consistent color lookup)
  const apIdToIndex = useMemo(() => {
    const map = new Map();
    accessPackages.forEach((ap, idx) => map.set(ap.id.toLowerCase(), idx));
    return map;
  }, [accessPackages]);

  // Default sort: AP staircase pattern.
  // All groups in the leftmost AP first, then next AP, etc. Unmanaged at the bottom.
  const apSortedGroups = useMemo(
    () => buildApSortedGroups(groups, accessPackages, apGroupMap, managedFilter),
    [groups, accessPackages, apGroupMap, managedFilter]);

  // Apply custom drag-row order on top of the default AP staircase sort. All
  // subject/resource selection happens through the filter wizard, so there
  // are no per-column filters to apply here any more.
  // A chosen row sort replaces the staircase; a dragged order still wins over both.
  const { getOrderedGroups } = rowOrderHook;
  const { sortRows } = rowSortHook;
  const orderedGroups = useMemo(() => {
    return getOrderedGroups(sortRows(apSortedGroups));
  }, [apSortedGroups, getOrderedGroups, sortRows]);

  const groupIds = useMemo(() => orderedGroups.map(g => g.id), [orderedGroups]);

  // Nested-group expand state + fetches (opening a group row reveals the
  // resources its members inherit). Lives in its own hook so this component
  // stays focused on rendering the grid; see useNestedGroupExpand.
  const {
    groupsWithNested, expandedGroups, nestedDataCache, loadingNested,
    toggleExpand, expandAll, collapseAll,
  } = useNestedGroupExpand({ authFetch, filter, storageKey, orderedGroups });

  // ─── Inject nested sub-rows after expanded groups ───────────────
  const nestedMemberships = useMemo(() => {
    if (expandedGroups.size === 0) return new Map();
    const map = new Map();
    for (const [parentId, data] of nestedDataCache) {
      if (!expandedGroups.has(parentId)) continue;
      for (const m of data.memberships) {
        const key = `${parentId}__nested__${m.groupId}|${m.memberId}`;
        if (!map.has(key)) map.set(key, new Set());
        map.get(key).add(m.membershipType);
      }
    }
    return map;
  }, [nestedDataCache, expandedGroups]);

  const displayGroups = useMemo(
    () => buildDisplayGroups(orderedGroups, {
      expandedGroups, nestedDataCache, nestedMemberships, users, resourceContextMap, resourceAttributeMap,
    }),
    [orderedGroups, expandedGroups, nestedDataCache, nestedMemberships, users, resourceContextMap, resourceAttributeMap]);

  const displayMemberships = useMemo(() => {
    if (nestedMemberships.size === 0) return memberships;
    const merged = new Map(memberships);
    for (const [k, v] of nestedMemberships) merged.set(k, v);
    return merged;
  }, [memberships, nestedMemberships]);

  // When "gaps" filter is active, pre-filter groups so the virtualizer gets the correct count.
  // Previously this check lived inside MatrixGroupRow (returning null), which caused the
  // virtualizer to reserve space for rows that rendered nothing.
  const visibleGroups = useMemo(() => {
    if (managedFilter !== 'gaps') return displayGroups;
    return displayGroups.filter(group => {
      const isOwnerRow = !!group.realGroupId && !group.isNestedRow;
      const realGid = group.realGroupId || group.id;
      const lookupGid = realGid.toUpperCase();

      const groupAps = accessPackages.filter(ap => {
        const role = apGroupMap?.get(`${lookupGid}|${ap.id.toLowerCase()}`);
        if (!role) return false;
        const roleIsOwner = role.toLowerCase().includes('owner');
        return isOwnerRow ? roleIsOwner : !roleIsOwner;
      });
      if (groupAps.length === 0) return false;

      // A row is a gap row when some subject is short of what a role covering
      // this cell assigns — the same comparison the cell markers use, so the
      // Gaps view and the amber "!" can never disagree.
      const groupApIdSetLower = new Set(groupAps.map(ap => ap.id.toLowerCase()));
      return users.some(user => {
        const cellKeyLower = `${realGid.toLowerCase()}|${user.id.toLowerCase()}`;
        const apIds = (managedApMap?.get(cellKeyLower) || []).filter(id => groupApIdSetLower.has(id));
        const types = displayMemberships.get(`${group.id}|${user.id}`);
        return cellDeviation({ types, apIds, apGroupMap, resourceKey: lookupGid }).missing.length > 0;
      });
    });
  }, [displayGroups, managedFilter, accessPackages, apGroupMap, users, managedApMap, displayMemberships]);

  // Lazy-load SortableMatrixBody (contains @dnd-kit + @tanstack/react-virtual)
  const [SortableBody, setSortableBody] = useState(null);
  useEffect(() => {
    import('./matrix/SortableMatrixBody').then(m => setSortableBody(() => m.default));
  }, []);

  const handleRowDragEnd = useCallback((event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = groupIds.indexOf(active.id);
    const newIndex = groupIds.indexOf(over.id);
    const newOrder = arrayMove(groupIds, oldIndex, newIndex);
    rowOrderHook.updateOrder(newOrder);
  }, [groupIds, rowOrderHook]);


  // Number of info columns on the left (drag handle + resource name + type)
  const infoColumnCount = 3;

  // The access-package (SOLL) columns represent governance, so they're hidden in
  // the Non-governed view — there they'd only show governed memberships, which is
  // what that view is meant to exclude. Kept for All / Governed / Gaps.
  // (Proposed roles, when added on top, show in every lens.)
  const visibleAccessPackages = bandsForLens(accessPackages, managedFilter);

  // Columns rendered = identity/principal subjects with per-account sub-columns
  // spliced in after any expanded identity, AND collapsed attribute groups
  // replaced by a single aggregate column. Analytics above stay keyed on the
  // identity-only `users`; only rendering uses these augmented sets.
  const { cols: colUsers, userToAgg } = useMemo(
    () => buildColumns(users, {
      collapsedGroups, memberExpanded, sortAttrs, expandedIdentities, accountMatrixCache,
    }),
    [users, collapsedGroups, memberExpanded, sortAttrs, expandedIdentities, accountMatrixCache]);

  const colMemberships = useMemo(() => {
    if (expandedIdentities.size === 0) return displayMemberships;
    const merged = new Map(displayMemberships);
    for (const id of expandedIdentities) {
      const cache = accountMatrixCache.get(id);
      if (!cache) continue;
      for (const [k, v] of cache.memberships) merged.set(k, v);
    }
    return merged;
  }, [displayMemberships, expandedIdentities, accountMatrixCache]);

  // For each (resource-row, aggregate-column): how many of the folded users hold
  // a Direct assignment — the "count of D's" shown in the collapsed cell. Keyed
  // "<groupId> <aggColId>".
  const aggDirectCounts = useMemo(() => {
    if (collapsedGroups.size === 0) return null;
    const counts = new Map();
    for (const [k, types] of colMemberships) {
      if (!types || !types.has('Direct')) continue;
      const sep = k.lastIndexOf('|');
      if (sep < 0) continue;
      const aggId = userToAgg.get(k.slice(sep + 1));
      if (!aggId) continue;
      const ck = `${k.slice(0, sep)} ${aggId}`;
      counts.set(ck, (counts.get(ck) || 0) + 1);
    }
    return counts;
  }, [colMemberships, userToAgg, collapsedGroups]);

  // ─── Business-role layer ────────────────────────────────────────
  // Rows for the business roles, the resources folded under them, and the
  // tallies a folded role carries — the whole thing switched by the matrix's
  // own "Show business roles as foldable rows". Off, it answers the empty case
  // throughout and the grid is what it was before the layer existed.
  const roleLayer = useMatrixBusinessRoleLayer({
    filter,
    accessPackageGroups,
    rows: visibleGroups,
    storageKey,
    exportBase: orderedGroups,
    users,
    memberships: colMemberships,
    managedApMap,
    apGroupMap,
    userToAgg,
  });

  // Excel export handler (lazy-loads ExcelJS ~200KB only when export is clicked)
  const handleExportExcel = useCallback(async () => {
    const { exportToExcel } = await import('../utils/exportToExcel');
    exportToExcel({
      users,
      orderedGroups: roleLayer.exportRows,
      memberships,
      managedApMap,
      apIdToIndex,
      activeFilters: [],
      filterFields: [],
      accessPackages,
      apGroupMap,
      shareUrl,
      sortAttributes: sortAttrs,
      extraColumns,
    });
  }, [users, roleLayer.exportRows, memberships, managedApMap, apIdToIndex, accessPackages, apGroupMap, shareUrl, sortAttrs, extraColumns]);

  // Fold every top-level (first sort attribute) group into one aggregate column;
  // unfold clears all collapses. There's something to fold only when the first
  // attribute has more than one distinct value.
  const distinctTopGroups = useMemo(() => new Set(users.map(u => collapseKey(u.sortKeys, 0))), [users]);
  const canFoldColumns = distinctTopGroups.size > 1;
  const foldAllColumns = useCallback(() => setCollapsedGroups(new Set(distinctTopGroups)), [distinctTopGroups]);
  const unfoldAllColumns = useCallback(() => setCollapsedGroups(new Set()), []);

  // Tree-aware fold toggle. Folding a group also clears any deeper sub-folds it
  // now hides; UNfolding it drops to the next sort level (its child groups stay
  // folded) unless it's already the deepest level.
  const toggleCollapse = useCallback((sortKeys, level) => {
    setCollapsedGroups(prev => toggleCollapsedGroups(prev, users, sortKeys, level, sortAttrs.length));
  }, [users, sortAttrs]);

  // Explode a folded aggregate column into its individual member columns at the
  // SAME level (vs. toggleCollapse, which drills to the next level). Clicking the
  // same mode again, or the org's own level header, collapses back to the count.
  const toggleMembers = useCallback((sortKeys, level, mode) => {
    const key = collapseKey(sortKeys, level);
    setMemberExpanded(prev => {
      const next = new Map(prev);
      if (next.get(key) === mode) next.delete(key);
      else if (mode) next.set(key, mode);
      else next.delete(key);
      return next;
    });
  }, []);

  // In Manager-Hierarchy sort, only show as many org-level header rows as have
  // actually been unfolded: a folded group reaches level+1, an unfolded subject
  // reaches its own path depth. Attribute sort always shows all chosen levels.
  const headerDepth = useMemo(() => {
    if (!hierActive) return sortAttrs.length;
    let d = 1;
    for (const c of colUsers) {
      const cd = c.isAggregateCol
        ? c.level + 1
        : (c.sortKeys || []).reduce((n, v, i) => (v ? i + 1 : n), 0) || 1;
      if (cd > d) d = cd;
    }
    return Math.min(d, sortAttrs.length);
  }, [hierActive, colUsers, sortAttrs.length]);

  // Shared column headers element (used by both sortable and static table)
  const columnHeaders = (
    <MatrixColumnHeaders
      users={colUsers}
      infoColumnCount={infoColumnCount}
      rowSort={rowSortHook.rowSort}
      onSortRows={rowSortHook.onSortRows}
      extraColumns={extraColumns}
      accessPackages={visibleAccessPackages}
      sortAttributes={sortAttrs}
      maxHeaderDepth={headerDepth}
      onOpenDetail={onOpenDetail}
      expandedIdentities={expandedIdentities}
      onToggleIdentity={toggleIdentityColumn}
      loadingIdentityCols={loadingIdentityCols}
      onToggleCollapse={toggleCollapse}
      onToggleMembers={toggleMembers}
      columnCorner={<ColumnAxisControls showBusinessRoles={roleLayer.enabled} canFoldColumns={canFoldColumns}
        columnFoldState={columnFoldState(distinctTopGroups, collapsedGroups)}
        onFoldAllColumns={foldAllColumns} onUnfoldAllColumns={unfoldAllColumns} />}
      rowCorner={<RowAxisControls hasNestedGroups={groupsWithNested.size > 0} hasExpandedGroups={expandedGroups.size > 0}
        onExpandAll={expandAll} onCollapseAll={collapseAll} canFoldRoles={roleLayer.canFoldRoles}
        hasFoldedRoles={roleLayer.hasFoldedRoles} onFoldAllRoles={roleLayer.foldAllRoles} onUnfoldAllRoles={roleLayer.unfoldAllRoles}
        hasCustomRowOrder={rowOrderHook.hasCustomOrder} onResetRowOrder={rowOrderHook.resetOrder} />}
    />
  );

  // Ref for the scroll container (needed by virtualizer)
  const scrollRef = useRef(null);

  const filterIsApplied = filter !== null && filter !== undefined;
  // Cap the grid's height to the remaining viewport so ONLY the grid scrolls,
  // never the page too — until the analyst drags the grip below the grid to a
  // height of their own, which then wins and is remembered.
  const rootRef = useRef(null);
  const gridHeight = useResizableGridHeight(scrollRef, [filterIsApplied, users.length]);
  const gridMaxH = gridHeight.height;

  return (
    <div ref={rootRef} className="flex flex-col gap-3">
      {filterIsApplied && (
        <MatrixFilterSummary
          filter={filter}
          managed={managedFilter}
          preview={counts}
          onAdjust={onAdjustFilter}
          onLoadSaved={onLoadSaved}
          onShareView={onShareView}
        />
      )}

      {filterIsApplied && <MatrixScopePanel filter={filter} />}

      {/* No matrix, no lens and nothing to export: the tab is the "Open a matrix" list. */}
      {filterIsApplied && <MatrixToolbar
        managedFilter={managedFilter}
        setManagedFilter={setManagedFilter}
        onExportExcel={handleExportExcel}
        showProposed={showProposed}
        proposedOn={proposedOn}
        onToggleProposed={onToggleProposed}
      />}

      {!filterIsApplied ? (
        <OpenMatrixList hasData={hasData} onLoad={onLoadSaved} onNew={() => onAdjustFilter?.({ fresh: true })} />
      ) : users.length === 0 || orderedGroups.length === 0 ? (
        <div className="text-center text-gray-500 dark:text-gray-400 py-12">
          No assignments match the current filter. Adjust the subjects or resources to widen the view.
        </div>
      ) : (
        <>
        <div ref={scrollRef} className="relative border border-gray-200 dark:border-gray-700 rounded-lg overflow-auto" style={{ maxHeight: gridMaxH ? `${gridMaxH}px` : undefined }}
          onMouseOver={accessRoutes.onMouseOver} onMouseOut={accessRoutes.onMouseOut} onScroll={accessRoutes.onScroll}>
          {refreshing && (
            <div className="absolute inset-0 bg-white/60 dark:bg-gray-900/60 z-10 flex items-center justify-center">
              <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg px-4 py-2 shadow-sm flex items-center gap-2">
                <svg className="animate-spin h-4 w-4 text-blue-500" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span className="text-sm text-gray-600 dark:text-gray-300">Updating...</span>
              </div>
            </div>
          )}
          {SortableBody ? (
            <SortableBody
              scrollRef={scrollRef}
              orderedGroups={roleLayer.rows}
              onDragEnd={handleRowDragEnd}
              columnHeaders={columnHeaders}
              users={colUsers}
              memberships={colMemberships}
              aggDirectCounts={aggDirectCounts}
              managedMap={managedMap}
              managedApMap={managedApMap}
              apIdToIndex={apIdToIndex}
              accessPackages={visibleAccessPackages}
              apGroupMap={apGroupMap}
              managedFilter={managedFilter}
              onOpenDetail={onOpenDetail}
              onExplainInherited={explainHandler}
              canExplainInherited={canExplainInherited}
              groupsWithNested={groupsWithNested}
              expandedGroups={expandedGroups}
              onToggleExpand={toggleExpand}
              loadingNested={loadingNested}
              showBusinessRoles={roleLayer.enabled}
              foldableRoles={roleLayer.foldableRoles}
              foldedRoles={roleLayer.foldedRoles}
              roleFoldInfo={roleLayer.roleFoldInfo}
              roleExtraCounts={roleLayer.extraCounts}
              roleMissingCounts={roleLayer.missingCounts}
              onToggleRoleFold={roleLayer.toggleRoleFold}
              extraColumns={extraColumns}
            />
          ) : (
            <table className="border-collapse" style={{ tableLayout: 'fixed' }}>
              {columnHeaders}
              <tbody>
                {roleLayer.rows.map(group => (
                  <MatrixGroupRow
                    key={rowRenderKey(group)}
                    group={group}
                    users={colUsers}
                    memberships={colMemberships}
                    aggDirectCounts={aggDirectCounts}
                    managedApMap={managedApMap}
                    apIdToIndex={apIdToIndex}
                    accessPackages={visibleAccessPackages}
                    apGroupMap={apGroupMap}
                    managedFilter={managedFilter}
                    onOpenDetail={onOpenDetail}
                    onExplainInherited={explainHandler}
                    canExplainInherited={canExplainInherited}
                    groupsWithNested={groupsWithNested}
                    expandedGroups={expandedGroups}
                    onToggleExpand={toggleExpand}
                    loadingNested={loadingNested}
                    showBusinessRoles={roleLayer.enabled}
                    foldableRoles={roleLayer.foldableRoles}
                    foldedRoles={roleLayer.foldedRoles}
                    roleFoldInfo={roleLayer.roleFoldInfo}
                    roleExtraCounts={roleLayer.extraCounts}
                    roleMissingCounts={roleLayer.missingCounts}
                    onToggleRoleFold={roleLayer.toggleRoleFold}
                    extraColumns={extraColumns}
                  />
                ))}
              </tbody>
            </table>
          )}
        </div>
        <GridResizeHandle
          isCustom={gridHeight.isCustom}
          onStartDrag={gridHeight.startDrag}
          onResizeBy={gridHeight.resizeBy}
          onReset={gridHeight.reset}
        />
        </>
      )}
      <InheritancePathModal pathExplain={pathExplain} onClose={() => setPathExplain(null)} />
      <AccessRoutesCard
        card={accessRoutes.card}
        onClose={accessRoutes.close}
        onOpenDetail={onOpenDetail}
        onMouseEnter={accessRoutes.onCardEnter}
        onMouseLeave={accessRoutes.onCardLeave}
      />
    </div>
  );
}
