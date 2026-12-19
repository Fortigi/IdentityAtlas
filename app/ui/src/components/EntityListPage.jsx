import { Fragment, useMemo, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import useEntityPage from '@ui/hooks/useEntityPage';
import FilterBar from './FilterBar';
import EmptyState from './EmptyState';
import ExtendedSearchToggle from './ExtendedSearchToggle';
import IncludeDeletedToggle from './IncludeDeletedToggle';
import Pagination from './Pagination';
import TagBar from './tags/TagBar';
import TagManager from './tags/TagManager';
import ConvertTagWizard from './tags/ConvertTagWizard';
import InlineCreateForm from './InlineCreateForm';
import { formatMatchedOn } from '@ui/utils/matchedOn';
import { tagPillStyle } from '@ui/utils/colors';
import { useIsDark } from '@ui/contexts/ThemeContext';
import usePersistedState from '@ui/hooks/usePersistedState';
import { formatValue } from '@ui/utils/formatters';
import ColumnPicker from './ColumnPicker';
import Button from './ui/Button';
import TableHeader from './ui/TableHeader';
import { inputClass } from './ui/inputStyles';
import {
  buildColumnCatalog, defaultColumnKeys, visibleColumns, extraColumnKeys, toggleColumnKey,
} from './listColumns.helpers';

// The thin rule between two groups of controls in the filter bar.
const DIVIDER = 'border-l border-border h-5 mx-1';

/**
 * Shared scaffold for Resources, Users, and Identities list pages.
 *
 * Props:
 *   title, entityType, listEndpoint, columnsEndpoint, tagFilterKey
 *   tableColumns        [{key, label, renderCell?, filterKey?}] — the page's default, sortable
 *                       columns. The first is the entity-name column (rendered by renderEntityCell,
 *                       always shown); each other one renders its <td> with renderCell(item).
 *                       filterKey names the filter field the column already shows, when it differs
 *                       from key, so the column picker doesn't offer it twice. Tags are added automatically.
 *   fieldLabels         {column: 'Human Label'} — passed to getFilterFields
 *   renderEntityCell    (item, onOpenDetail) => <td> — the entity-name link cell.
 *                       Its link wears the `primary` token pair rather than
 *                       `info`: that is the pair which reproduces the blue this
 *                       column has always been in both themes, and #1899 is a
 *                       migration that may not move a pixel.
 *
 *   The "Columns" button lets the user hide default columns and add any filter
 *   field as a column (values come from the list endpoint's ?columns=). The
 *   choice is kept per entityType in localStorage.
 *   searchPlaceholder   string
 *   showIncludeDeleted  boolean (default false)
 *   subTabBar           JSX rendered between header and tag bar (optional)
 *   baseFilters         object passed to useEntityPage (optional, for sub-tab driven filters)
 *   customizeFilterFields  (fields) => fields — optional callback to filter/sort the filter dropdown
 *   onOpenDetail        (kind, id, name) => void
 *   renderSelectionActions  (selectedIds: string[]) => JSX — extra buttons in the selection bar (optional)
 */
export default function EntityListPage({
  title,
  entityType,
  listEndpoint,
  columnsEndpoint,
  tagFilterKey,
  tableColumns,
  fieldLabels,
  renderEntityCell,
  searchPlaceholder,
  showIncludeDeleted = false,
  subTabBar = null,
  baseFilters = null,
  customizeFilterFields = null,
  onOpenDetail,
  renderSelectionActions = null,
}) {
  const { authFetch } = useAuth();
  const isDark = useIsDark();
  const [showTagManager, setShowTagManager] = useState(false);
  const [convertingTag, setConvertingTag] = useState(null);

  // The user's column choice: null = the page's defaults.
  const [storedColumns, setStoredColumns] = usePersistedState(
    entityType ? `iatlas.list.${entityType}.columns` : null, null, { local: true });
  const chosenKeys = Array.isArray(storedColumns) ? storedColumns : defaultColumnKeys(tableColumns);
  const extraColumns = extraColumnKeys(chosenKeys, tableColumns);

  const ep = useEntityPage({
    authFetch,
    entityType,
    listEndpoint,
    columnsEndpoint,
    tagFilterKey,
    baseFilters,
    extraColumns,
  });

  const filterFields = useMemo(() => {
    const fields = ep.getFilterFields(fieldLabels);
    return customizeFilterFields ? customizeFilterFields(fields) : fields;
  }, [ep, fieldLabels, customizeFilterFields]);

  const columnCatalog = buildColumnCatalog(tableColumns, filterFields, tagFilterKey);
  const shownColumns = visibleColumns(columnCatalog, chosenKeys);

  const label = title.toLowerCase();

  return (
    // Full width: the page can carry any number of added columns, and a width cap only
    // pushes them into a sideways scroll while the screen has room to spare.
    <div>
      {/* Header */}
      <div className="flex items-center gap-4 mb-4">
        <h2 className="text-lg font-semibold text-text">{title}</h2>
        <span className="text-sm text-text-muted">{ep.total.toLocaleString()} total</span>
      </div>

      {subTabBar}

      {/* Tag bar: the viewer's own tags, everyone else's behind a toggle */}
      <TagBar
        tags={ep.tags}
        activeTagName={ep.activeTagFilter}
        label={label}
        onToggle={(t) => (ep.activeTagFilter === t.name ? ep.removeFilter(tagFilterKey) : ep.addFilter(tagFilterKey, t.name))}
        onDelete={ep.deleteTag}
        onNewTag={() => ep.setShowCreateTag(!ep.showCreateTag)}
        onManage={() => setShowTagManager(true)}
      />
      {showTagManager && (
        <TagManager tags={ep.tags} label={label} busy={ep.busy} onDelete={ep.deleteTag} onConvert={setConvertingTag} onClose={() => setShowTagManager(false)} />
      )}
      {convertingTag && (
        <ConvertTagWizard
          tag={convertingTag}
          onClose={() => setConvertingTag(null)}
          onConverted={(result) => { setConvertingTag(null); ep.tagConverted(convertingTag, result); }}
        />
      )}

      {ep.showCreateTag && (
        <InlineCreateForm
          noun="Tag"
          name={ep.newTagName}
          color={ep.newTagColor}
          busy={ep.busy}
          onNameChange={ep.setNewTagName}
          onColorChange={ep.setNewTagColor}
          onCreate={ep.createTag}
          onCancel={() => ep.setShowCreateTag(false)}
        />
      )}

      {/* Filter bar + search */}
      <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">
        <FilterBar
          label="Filters:"
          filterFields={filterFields}
          activeFilters={ep.activeFilters}
          getOptionsForField={ep.getOptionsForField}
          onAddFilter={ep.addFilter}
          onRemoveFilter={ep.removeFilter}
          loading={ep.columnsLoading}
        />

        <div className={DIVIDER} />

        <input
          type="text"
          value={ep.search}
          onChange={e => ep.setSearch(e.target.value)}
          aria-label={searchPlaceholder}
          placeholder={searchPlaceholder}
          className={inputClass('sm', 'w-64')}
        />
        <ExtendedSearchToggle checked={ep.extendedSearch} onChange={ep.setExtendedSearch} />

        {showIncludeDeleted && (
          <IncludeDeletedToggle checked={ep.includeDeleted} onChange={ep.setIncludeDeleted} noun={label} />
        )}

        {ep.hasAnyFilter && (
          <>
            <div className={DIVIDER} />
            <Button variant="secondary" size="filter" onClick={ep.clearAllFilters}>Clear all</Button>
          </>
        )}

        <div className="ml-auto">
          <ColumnPicker
            catalog={columnCatalog}
            chosenKeys={chosenKeys}
            onToggle={key => setStoredColumns(toggleColumnKey(chosenKeys, key))}
            onReset={() => setStoredColumns(null)}
          />
        </div>
      </div>

      {/* Action bar */}
      {ep.selected.size > 0 && (
        <SelectionBar ep={ep} label={label} renderSelectionActions={renderSelectionActions} />
      )}

      {/* Table */}
      <EntityListTable
        ep={ep}
        label={label}
        entityColumn={tableColumns[0]}
        shownColumns={shownColumns}
        fieldLabels={fieldLabels}
        renderEntityCell={renderEntityCell}
        onOpenDetail={onOpenDetail}
        isDark={isDark}
      />

      {/* Pagination */}
      <Pagination
        page={ep.page}
        setPage={ep.setPage}
        totalPages={ep.totalPages}
        total={ep.total}
        pageSize={ep.PAGE_SIZE}
      />
    </div>
  );
}

// The bar shown while rows are selected: tag them, untag them, tag everything the
// filters match, or clear the selection. Its own component so EntityListPage's
// render stays under the complexity ceiling.
function SelectionBar({ ep, label, renderSelectionActions }) {
  return (
    <div className="flex items-center gap-3 mb-3 p-2 bg-info/10 border border-info/30 rounded-lg text-sm">
      <span className="font-medium text-info">{ep.selected.size} selected</span>
      <div className="border-l border-info/30 h-5" />
      {renderSelectionActions && (
        <>
          {renderSelectionActions([...ep.selected])}
          <div className="border-l border-info/30 h-5" />
        </>
      )}
      <select
        value={ep.actionTag}
        onChange={e => ep.setActionTag(e.target.value)}
        className={inputClass('md')}
      >
        <option value="">Select tag...</option>
        {ep.tags.map(t => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
      <Button size="action" disabled={!ep.actionTag || ep.busy} onClick={ep.assignTag}>Assign Tag</Button>
      <Button variant="danger" size="action" disabled={!ep.actionTag || ep.busy} onClick={ep.removeTagFromSelected}>
        Remove Tag
      </Button>
      {ep.hasAnyFilter && ep.total > ep.selected.size && (
        <>
          <div className="border-l border-info/30 h-5" />
          <Button
            variant="selected"
            size="action"
            disabled={!ep.actionTag || ep.busy}
            onClick={ep.assignTagToAll}
            title={`Tag all ${ep.total} ${label} matching current filters`}
          >
            Tag all {ep.total} matching
          </Button>
        </>
      )}
      <Button variant="ghost" size="filter" className="ml-auto" onClick={() => ep.setSelected(new Set())}>
        Clear selection
      </Button>
    </div>
  );
}

// One header cell. The page's own columns sort server-side; an added column
// (a filter field) has no sort on the API, so its header is plain text.
function ColumnHeader({ col, ep }) {
  const base = 'text-left px-3 py-2 font-medium text-text';
  // An added column's label is a path (Applications › Accountable › Name) over short values:
  // without a floor the column shrinks to its values and the label stacks word by word.
  if (col.builtIn === false) return <th className={`${base} min-w-[8rem]`}>{col.label}</th>;
  return <TableHeader label={col.label} active={ep.sortCol === col.key} dir={ep.sortDir} onSort={() => ep.toggleSort(col.key)} className={base} />;
}

// The list body's four states (loading / error / empty / table) are their
// own component so EntityListPage's render stays under the complexity ceiling.
//
// Only the FIRST load shows the loading line. A refetch — sorting a column,
// paging, changing a filter — keeps the rows that are already on screen,
// because replacing the table with a placeholder unmounts the column header's
// button and drops the keyboard focus back to the document: a reader sorting
// with Enter lost the column after one press and had to tab back to it. The
// wrapper carries `aria-busy` while the new page is in flight instead.
function EntityListTable({ ep, label, entityColumn, shownColumns, fieldLabels, renderEntityCell, onOpenDetail, isDark }) {
  const firstLoad = ep.loading && ep.items.length === 0;
  return (
    firstLoad ? (
        <div className="text-center text-text-muted py-12">Loading {label}...</div>
      ) : ep.error ? (
        <div className="text-center py-12" role="alert">
          <p className="text-danger font-medium">Couldn&apos;t load {label}.</p>
          <p className="text-sm text-text-muted mt-1">
            {ep.error.message || 'The request failed. Check your connection and try again.'}
          </p>
          <Button size="action" className="mt-4" onClick={ep.fetchItems}>Retry</Button>
        </div>
      ) : ep.items.length === 0 ? (
        ep.hasAnyFilter ? (
          <EmptyState
            title={`No ${label} match your filters`}
            hint="Adjust your search or filters — or clear them to see everything."
            actionLabel="Clear filters"
            onAction={ep.clearAllFilters}
          />
        ) : (
          <EmptyState
            title={`No ${label} yet`}
            hint={`${label.charAt(0).toUpperCase()}${label.slice(1)} are imported by a crawler. Add one to connect a source (Entra ID, CSV, …) and import data.`}
            actionLabel="Add a crawler →"
            onAction={() => { window.location.hash = 'admin?sub=crawlers'; }}
          />
        )
      ) : (
        <div className="border border-border rounded-lg overflow-x-auto" aria-busy={ep.loading || undefined}>
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-surface-raised border-b border-border">
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label="Select all rows on this page"
                    checked={ep.allOnPageSelected}
                    onChange={ep.toggleSelectAll}
                    className="rounded"
                  />
                </th>
                {[entityColumn, ...shownColumns].map(col => (
                  <ColumnHeader key={col.key} col={col} ep={ep} />
                ))}
                {ep.extendedActive && (
                  <th className="text-left px-3 py-2 font-medium text-text">Matched on</th>
                )}
                <th className="text-left px-3 py-2 font-medium text-text">Tags</th>
              </tr>
            </thead>
            <tbody>
              {ep.sortedItems.map(item => (
                <tr
                  key={item.id}
                  className={`border-b border-border hover:bg-surface-raised cursor-pointer ${
                    ep.selected.has(item.id) ? 'bg-info/10' : ''
                  }`}
                  onClick={() => ep.toggleSelect(item.id)}
                >
                  <td className="px-3 py-2 text-center" onClick={e => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${item.displayName || item.name || item.id}`}
                      checked={ep.selected.has(item.id)}
                      onChange={() => ep.toggleSelect(item.id)}
                      className="rounded"
                    />
                  </td>
                  {renderEntityCell(item, onOpenDetail)}
                  {shownColumns.map(col => (
                    col.renderCell
                      ? <Fragment key={col.key}>{col.renderCell(item)}</Fragment>
                      : <td key={col.key} className="px-3 py-2 text-text-muted text-xs">
                          {formatValue(item.columns?.[col.key])}
                        </td>
                  ))}
                  {ep.extendedActive && (
                    <td className="px-3 py-2 text-xs text-text-muted">
                      {formatMatchedOn(item.matchedOn, fieldLabels)}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {(item.tags || []).map(t => (
                        <span
                          key={t.id}
                          className="inline-block px-1.5 py-0.5 rounded-full text-3xs font-medium border"
                          style={tagPillStyle(t.color, isDark)}
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
  );
}
