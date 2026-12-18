import { useState, useEffect, useReducer, useCallback, useMemo, useRef } from 'react';
import { useDebouncedValue } from './useDebouncedValue';
import usePersistedState from './usePersistedState';
import { useDialog } from '@ui/components/dialogContext';
import { isExtendedSearchActive } from '@ui/utils/matchedOn';
import useListTags from './useListTags';
import { filterFieldsFromColumns } from '@ui/components/listColumns.helpers';

const PAGE_SIZE = 100;

/**
 * Shared hook for entity pages (Users, Groups).
 * Extracts all common state management, data fetching, filtering, sorting,
 * selection, and tag operations into a single reusable hook.
 *
 * @param {object} options
 * @param {Function} options.authFetch - Authenticated fetch function from useAuth()
 * @param {string} options.entityType - 'user' or 'group'
 * @param {string} options.listEndpoint - API endpoint for entity list (e.g., '/api/users')
 * @param {string} options.columnsEndpoint - API endpoint for column discovery
 * @param {string} options.tagFilterKey - Key for tag filter (e.g., '__userTag' or '__groupTag')
 * @param {object} [options.baseFilters] - Page-level filters always applied on top of user-driven ones
 *   (e.g. the Users-page principalType sub-tab). Keys with null/empty values are dropped.
 *   The caller is expected to memoise this object so its identity is stable per intended value.
 * @param {string[]} [options.extraColumns] - Filter-field keys the user added as table columns;
 *   the list endpoint returns their values under row.columns[key] (?columns=).
 */
export default function useEntityPage({ authFetch, entityType, listEndpoint, columnsEndpoint, tagFilterKey, baseFilters, extraColumns }) {
  const dialog = useDialog();
  // Filter/search/sort state is persisted per entity type so it survives the
  // list page unmounting when a result is opened in a detail tab and remounting
  // when the user comes back (issue #192). `entityType` is stable for the life
  // of the page, so these keys are stable across renders.
  const skey = (k) => (entityType ? `iatlas.list.${entityType}.${k}` : null);
  // Data state
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  // loading is flipped synchronously inside fetchItems; a reducer dispatch keeps
  // that clear of set-state-in-effect.
  const [loading, setLoading] = useReducer((_, v) => v, true);
  // Non-null when the items fetch failed (HTTP error or network throw). Lets the
  // list page render a distinct error panel with retry instead of the "No X
  // found" empty state — a failed load previously looked identical to an empty
  // result (audit H6).
  const [error, setError] = useState(null);

  // Column discovery for filters
  const [availableColumns, setAvailableColumns] = useState([]);
  const [columnsLoading, setColumnsLoading] = useState(true);
  const [activeFilters, setActiveFilters] = usePersistedState(skey('filters'), []);

  // Filter state
  const [search, setSearch] = usePersistedState(skey('search'), '');
  const debouncedSearch = useDebouncedValue(search, 400);
  // Search every attribute (a phone number, a CMDB reference) instead of only
  // the identifying columns. Off by default: "IT" or "NL" would otherwise
  // match half the tenant.
  const [extendedSearch, setExtendedSearch] = usePersistedState(skey('extendedSearch'), false);
  const extendedActive = isExtendedSearchActive(extendedSearch, debouncedSearch);
  // Page resets to 0 on return — the persisted filters/search are what matter,
  // and starting at page 1 avoids landing on a now-empty page if the data moved.
  const [page, setPage] = useState(0);
  // Soft-deleted (tombstoned) entities are hidden by default; this reveals them.
  const [includeDeleted, setIncludeDeleted] = usePersistedState(skey('includeDeleted'), false);

  // Selection state (transient — never persisted)
  const [selected, setSelected] = useState(new Set());

  // Sort state
  const [sortCol, setSortCol] = usePersistedState(skey('sortCol'), null);
  const [sortDir, setSortDir] = usePersistedState(skey('sortDir'), 'asc');

  const fetchVersion = useRef(0);
  // A string, so a new-but-equal array from the caller doesn't refetch.
  const columnsParam = extraColumns?.length ? JSON.stringify(extraColumns) : '';

  // Reset page & selection when filters change — during render via a
  // value-signature compare, so no synchronous setState lives in an effect.
  const filterResetSig = JSON.stringify({ debouncedSearch, extendedActive, activeFilters, baseFilters, includeDeleted, sortCol, sortDir });
  const [seenFilterResetSig, setSeenFilterResetSig] = useState(filterResetSig);
  if (filterResetSig !== seenFilterResetSig) {
    setSeenFilterResetSig(filterResetSig);
    setPage(0);
    setSelected(new Set());
  }

  // Fetch available columns for filter dropdowns. The page's active sub-view
  // (baseFilters — e.g. the Users principalType tab) is passed through so the
  // API scopes reference-field discovery to it: a relationship only appears in
  // the dropdown when rows in THIS view actually have it. Refetches on tab change.
  //
  // Callable on demand as well as on mount: the tag filter's values are part of
  // this snapshot, and a tag only enters it once it HAS assignments — so every
  // mutation that changes tag assignments must refresh it, or the filter
  // dropdown can't offer a tag that was assigned in this session (issue #943).
  const fetchColumns = useCallback(() => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(baseFilters || {})) {
      if (v != null && v !== '') qs.set(k, v);
    }
    const url = qs.toString() ? `${columnsEndpoint}?${qs}` : columnsEndpoint;
    return authFetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data) setAvailableColumns(data); })
      .catch((err) => console.error('Failed to fetch columns:', err))
      .finally(() => setColumnsLoading(false));
  }, [authFetch, columnsEndpoint, baseFilters]);

  useEffect(() => { fetchColumns(); }, [fetchColumns]);

  // Build filters object for API: merge user-driven `activeFilters` on top
  // of page-level `baseFilters` (e.g. the Users-page principalType tab). User
  // filters win on key collision — tabs aren't expected to overlap with
  // user-configurable fields, but if they do, the explicit action wins.
  const filtersObj = useMemo(() => {
    const base = Object.fromEntries(
      Object.entries(baseFilters || {}).filter(([, v]) => v != null && v !== '')
    );
    const fromActive = Object.fromEntries(activeFilters.map(f => [f.field, f.value]));
    const merged = { ...base, ...fromActive };
    return Object.keys(merged).length ? merged : null;
  }, [activeFilters, baseFilters]);

  // Fetch items
  const fetchItems = useCallback(() => {
    const version = ++fetchVersion.current;
    setLoading(true);
    const params = new URLSearchParams({ limit: PAGE_SIZE, offset: page * PAGE_SIZE });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (extendedActive) params.set('extendedSearch', 'true');
    if (filtersObj) params.set('filters', JSON.stringify(filtersObj));
    if (includeDeleted) params.set('includeDeleted', 'true');
    if (columnsParam) params.set('columns', columnsParam);
    // Sort is applied server-side over the full result set — a column header
    // sorts every match, not just the rows already on this page (audit H-14).
    if (sortCol) { params.set('sort', sortCol); params.set('dir', sortDir); }
    return authFetch(`${listEndpoint}?${params}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        return res.json();
      })
      .then((json) => {
        if (json && version === fetchVersion.current) {
          setError(null);
          setItems(json.data);
          // The list endpoints only return `total` on the first page (offset 0)
          // and send `total: null` on later pages to skip a redundant COUNT (the
          // Excel export reads the count once and then pages by row count). The
          // total doesn't change while paging, so keep the known value instead of
          // clobbering it with null — otherwise the pager/header crash on
          // `null.toLocaleString()` the moment you click Next.
          if (json.total != null) setTotal(json.total);
        }
      })
      .catch((err) => {
        console.error(`Failed to fetch ${entityType}s:`, err);
        if (version === fetchVersion.current) setError(err);
      })
      .finally(() => { if (version === fetchVersion.current) setLoading(false); });
  }, [page, debouncedSearch, extendedActive, filtersObj, authFetch, listEndpoint, includeDeleted, entityType, sortCol, sortDir, columnsParam]);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  // Selection helpers
  const toggleSelect = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selected.size === items.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(items.map(i => i.id)));
    }
  };

  // Sort helpers
  const toggleSort = (col) => {
    if (sortCol === col) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  // The server returns the page already ordered by sortCol/sortDir across the
  // full result set, so the rendered rows are just `items` in that order. (The
  // old client-side re-sort only reordered the current page — audit H-14.)
  const sortedItems = items;

  // Filter helpers
  const addFilter = useCallback((field, value) => {
    setActiveFilters(prev => [...prev.filter(f => f.field !== field), { field, value }]);
  }, [setActiveFilters]);

  const removeFilter = useCallback((field) => {
    setActiveFilters(prev => prev.filter(f => f.field !== field));
  }, [setActiveFilters]);

  const clearAllFilters = () => {
    setActiveFilters([]);
    setSearch('');
  };

  // Active tag filter
  const activeTagFilter = activeFilters.find(f => f.field === tagFilterKey)?.value || '';

  const tagState = useListTags({
    authFetch,
    entityType,
    selected,
    onTagGone: (tag) => { if (activeTagFilter === tag.name) removeFilter(tagFilterKey); },
    refresh: () => Promise.all([fetchItems(), fetchColumns()]),
  });
  const { actionTag } = tagState;

  // Tags every row the filters match, not only the selected ones.
  const assignTagToAll = async () => {
    if (!actionTag) return;
    await tagState.whileBusy(async () => {
      const res = await authFetch(`/api/tags/${actionTag}/assign-by-filter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType,
          search: debouncedSearch || undefined,
          // Same mode as the list, or "Tag all N matching" tags a different N.
          extendedSearch: extendedActive || undefined,
          // …and the same deleted rows left out, or included.
          includeDeleted: includeDeleted || undefined,
          filters: filtersObj || undefined,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        dialog.toast(`Tagged ${json.inserted} ${entityType}s`, { variant: 'success' });
      }
      tagState.setActionTag('');
      await tagState.reloadAll();
    });
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const allOnPageSelected = items.length > 0 && selected.size === items.length;
  const hasAnyFilter = activeFilters.length > 0 || debouncedSearch;

  // Build filterFields from availableColumns. Reference-field (relationship)
  // columns arrive with an API-supplied `label` and a `rel.` key, and otherwise
  // look exactly like a normal column (a `values` picklist) — so they render as
  // an ordinary filter with no special UI. Keys that start with `ext.` are
  // extended-attribute filters — we strip the prefix and tag "(ext)". Real
  // columns fall through to a humanised label.
  //
  // The same `label` channel now also carries the display name of an Entra
  // directory-extension attribute (#872), so `ext.extension_<appId>_sfTeamID`
  // reads "sfTeamID" while the filter still sends the full stored key. Only
  // relabelled keys get one, which is why `ext.userType` still reads
  // "User Type (ext)".
  const getFilterFields = useCallback((fieldLabels) => filterFieldsFromColumns(availableColumns, fieldLabels), [availableColumns]);

  const getOptionsForField = useCallback((fieldKey) => {
    const col = availableColumns.find(c => c.column === fieldKey);
    return col?.values || [];
  }, [availableColumns]);

  return {
    // Data
    items, total, tags: tagState.tags, loading, error, sortedItems,
    // Pagination
    page, setPage, totalPages, PAGE_SIZE,
    // Search & Filters
    search, setSearch, debouncedSearch,
    extendedSearch, setExtendedSearch, extendedActive,
    includeDeleted, setIncludeDeleted,
    activeFilters, addFilter, removeFilter, clearAllFilters,
    hasAnyFilter, activeTagFilter, filtersObj,
    columnsLoading, getFilterFields, getOptionsForField,
    // Selection
    selected, setSelected, toggleSelect, toggleSelectAll, allOnPageSelected,
    // Sort
    sortCol, sortDir, toggleSort,
    // Tags: the list, "+ New Tag", tagging the selection (useListTags)
    ...tagState,
    assignTagToAll,
    // Refresh
    fetchItems, fetchColumns,
  };
}
