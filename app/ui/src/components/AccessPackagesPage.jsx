import { useState, useEffect, useReducer, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useCanExportUi, useHasPermission } from '@ui/auth/usePermissions';
import { useIsDark } from '@ui/contexts/ThemeContext';
import { useDebouncedValue } from '@ui/hooks/useDebouncedValue';
import useListTags from '@ui/hooks/useListTags';
import AccessPackagesHeader from './accessPackages/AccessPackagesHeader';
import ListTagBar from './tags/ListTagBar';
import AccessPackagesFilterBar from './accessPackages/AccessPackagesFilterBar';
import SelectionActionBar from './accessPackages/SelectionActionBar';
import AccessPackagesTable from './accessPackages/AccessPackagesTable';
import Pagination from './Pagination';
import BusinessRoleOwnerImport from './businessRoles/BusinessRoleOwnerImport';
import { matchesAccessFilter } from './businessRoles/accessModel';
import ColumnPicker from './ColumnPicker';
import useBusinessRoleColumns from './accessPackages/useBusinessRoleColumns';

const PAGE_SIZE = 100;

export default function AccessPackagesPage({ onOpenDetail }) {
  const { authFetch } = useAuth();
  const isDark = useIsDark();
  const canExport = useCanExportUi();
  const canImportOwners = useHasPermission('data.write.contexts', 'admin.context-plugins');
  const [importingOwners, setImportingOwners] = useState(false);

  // Data state
  const [packages, setPackages] = useState([]);
  const [total, setTotal] = useState(0);
  // loading is flipped synchronously inside fetchPackages; a reducer dispatch
  // (not a useState setter) keeps that clear of set-state-in-effect.
  const [loading, setLoading] = useReducer((_, v) => v, true);

  // Filter state
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 400);
  const [page, setPage] = useState(0);
  const [tagFilter, setTagFilter] = useState(null); // null = all, else the id of the tag to show
  const [typeFilter, setTypeFilter] = useState(null); // null = all, else "in:Rule" / "out:Review" (accessModel.js)
  // Business roles deleted in the source are hidden unless asked for (soft delete).
  const [includeDeleted, setIncludeDeleted] = useState(false);

  // Selection state
  const [selected, setSelected] = useState(new Set());

  // Sort state
  const [sortCol, setSortCol] = useState(null);
  const [sortDir, setSortDir] = useState('asc');

  // Export state
  const [exportStatus, setExportStatus] = useState(null); // null | string message

  const fetchVersion = useRef(0);

  // Columns: the page's own and any the user added (fetched via ?columns=).
  const roleColumns = useBusinessRoleColumns(authFetch);
  const extraColumnsParam = roleColumns.extraKeys.length ? JSON.stringify(roleColumns.extraKeys) : '';


  // Reset page & selection when filters or sort change — during render via a
  // composite-signature compare, so no synchronous setState lives in an effect.
  const apFilterSig = `${debouncedSearch}|${tagFilter}|${typeFilter}|${includeDeleted}|${sortCol}|${sortDir}`;
  const [seenApFilterSig, setSeenApFilterSig] = useState(apFilterSig);
  if (apFilterSig !== seenApFilterSig) {
    setSeenApFilterSig(apFilterSig);
    setPage(0);
    setSelected(new Set());
  }

  // Fetch access packages — loading flips via reducer; data setStates run in the
  // .then() callback. fetchVersion guards against out-of-order responses.
  const fetchPackages = useCallback(() => {
    const version = ++fetchVersion.current;
    setLoading(true);
    const params = new URLSearchParams({ limit: PAGE_SIZE, offset: page * PAGE_SIZE });
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (tagFilter) params.set('tagId', tagFilter);
    if (includeDeleted) params.set('includeDeleted', 'true');
    if (extraColumnsParam) params.set('columns', extraColumnsParam);
    if (sortCol) {
      params.set('sortCol', sortCol);
      params.set('sortDir', sortDir);
    }
    return authFetch(`/api/access-packages?${params}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json && version === fetchVersion.current) {
          setPackages(json.data);
          setTotal(json.total);
        }
      })
      .catch((err) => console.error('Failed to fetch access packages:', err))
      .finally(() => { if (version === fetchVersion.current) setLoading(false); });
  }, [page, debouncedSearch, tagFilter, includeDeleted, extraColumnsParam, sortCol, sortDir, authFetch]);

  useEffect(() => { fetchPackages(); }, [fetchPackages]);

  // Business roles are resources, so they carry resource tags; the page shows
  // the ones on business roles (and new, unused ones), not every group's tag.
  const tagState = useListTags({
    authFetch,
    entityType: 'resource',
    resourceType: 'BusinessRole',
    selected,
    onTagGone: (tag) => setTagFilter(f => (f === tag.id ? null : f)),
    refresh: fetchPackages,
  });
  const activeTagName = tagState.tags.find(t => t.id === tagFilter)?.name || '';

  // Selection helpers
  const toggleSelect = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selected.size === packages.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(packages.map(p => p.id)));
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

  // Apply client-side type filter only (sorting is server-side)
  const sortedPackages = useMemo(() => {
    if (!typeFilter) return packages;
    return packages.filter(p => matchesAccessFilter(p, typeFilter));
  }, [packages, typeFilter]);

  const handleExportExcel = useCallback(async () => {
    setExportStatus('Fetching business roles...');
    try {
      const { exportAccessPackagesToExcel } = await import('../utils/exportAccessPackagesToExcel');
      await exportAccessPackagesToExcel({
        authFetch,
        search: debouncedSearch,
        tagFilter,
        sortCol,
        sortDir,
        typeFilter,
        includeDeleted,
        onProgress: setExportStatus,
      });
    } catch (err) {
      console.error('Export failed:', err);
    } finally {
      setExportStatus(null);
    }
  }, [authFetch, debouncedSearch, tagFilter, sortCol, sortDir, typeFilter, includeDeleted]);

  const totalPages = Math.ceil(total / PAGE_SIZE);
  const allOnPageSelected = packages.length > 0 && selected.size === packages.length;
  const hasAnyFilter = tagFilter !== null || typeFilter !== null || debouncedSearch;

  return (
    // Full width, like the other list pages: a wide screen shows the table without a sideways scroll.
    <div>
      <AccessPackagesHeader
        total={total}
        canExport={canExport}
        exportStatus={exportStatus}
        onExport={handleExportExcel}
      />

      <ListTagBar
        tagState={tagState}
        activeTagName={activeTagName}
        label="items"
        onToggleTag={(t) => setTagFilter(tagFilter === t.id ? null : t.id)}
      />

      <AccessPackagesFilterBar
        search={search}
        setSearch={setSearch}
        typeFilter={typeFilter}
        setTypeFilter={setTypeFilter}
        includeDeleted={includeDeleted}
        setIncludeDeleted={setIncludeDeleted}
        hasAnyFilter={hasAnyFilter}
        onClearAll={() => { setTagFilter(null); setTypeFilter(null); setSearch(''); }}
        onImportOwners={canImportOwners ? () => setImportingOwners(true) : undefined}
        columnPicker={(
          <ColumnPicker
            catalog={roleColumns.catalog}
            chosenKeys={roleColumns.chosenKeys}
            onToggle={roleColumns.toggle}
            onReset={roleColumns.reset}
          />
        )}
      />
      {importingOwners && <BusinessRoleOwnerImport onClose={() => setImportingOwners(false)} />}

      <SelectionActionBar
        selectedCount={selected.size}
        tagState={tagState}
        onClear={() => setSelected(new Set())}
      />

      {/* Table */}
      {loading ? (
        <div className="text-center text-gray-500 dark:text-gray-400 py-12">Loading business roles...</div>
      ) : packages.length === 0 ? (
        <div className="text-center text-gray-500 dark:text-gray-400 py-12">
          {hasAnyFilter ? 'No business roles match the current filters.' : 'No business roles found.'}
        </div>
      ) : (
        <AccessPackagesTable
          packages={sortedPackages}
          columns={roleColumns.shownColumns}
          selected={selected}
          allOnPageSelected={allOnPageSelected}
          sortCol={sortCol}
          sortDir={sortDir}
          isDark={isDark}
          onToggleSelectAll={toggleSelectAll}
          onToggleSort={toggleSort}
          onToggleSelect={toggleSelect}
          onOpenDetail={onOpenDetail}
        />
      )}

      <Pagination
        page={page}
        setPage={setPage}
        totalPages={totalPages}
        total={total}
        pageSize={PAGE_SIZE}
      />
    </div>
  );
}
