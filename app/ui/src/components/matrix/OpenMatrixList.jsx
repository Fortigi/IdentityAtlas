// The matrix tab with no matrix on screen: "Open a matrix" (#1202).
//
// It used to be a "Pick a slice to inspect" card with one Create button — and,
// when there was data but no org default, the app skipped it and threw the
// wizard open on arrival. A matrix is a document now, so arriving without one
// shows the documents there are: every saved matrix, one click to open, plus
// New matrix. Loading goes through savedMatrixLoadArgs, the same path as the
// name menu, so an opened matrix is tagged with where it came from.
//
// It is also where saved matrices are tidied up: the table can be searched,
// sorted by maker and age, and rows deleted one by one or several at once.

import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import { useFetch } from '@ui/hooks/useFetch';
import { useIsSharedView } from '@ui/contexts/SharedViewContext';
import { useDialog } from '@ui/components/dialogContext';
import SavedMatrixTable from './SavedMatrixTable';
import { confirmDeleteSavedMatrix, savedMatrixLoadArgs } from './shareState';
import { deleteSavedMatrices, sendJson } from './matrixRequests';
import { checkSummary, tooLargeDefaultNote } from './matrixHealthText';
import { DEFAULT_SORT, UNUSED_AFTER_DAYS, bulkDeleteMessage, nextSort, visibleMatrices } from './openMatrixListModel';

const CARD = 'border border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-10 bg-white dark:bg-gray-800';

function NoData() {
  return (
    <div className={`${CARD} text-center`}>
      <h2 className="text-base font-semibold text-gray-800 dark:text-gray-200 mb-1">No data available yet</h2>
      <p className="text-sm text-gray-600 dark:text-gray-400 max-w-xl mx-auto">
        Run a crawler first to import users and resources. Once data is loaded you can build a matrix here.
      </p>
    </div>
  );
}

const TOGGLE = 'inline-flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300';

// Search, the narrowing toggles, "Check now" and the bulk delete, above the table.
function ListControls({
  search, onSearch, onlyMine, onOnlyMine, onlyUnused, onOnlyUnused, onlyProblems, onOnlyProblems,
  checking, onCheck, selectedCount, onDeleteSelected,
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <input
        type="search"
        value={search}
        onChange={e => onSearch(e.target.value)}
        aria-label="Search saved matrices"
        placeholder="Search by name or person"
        className="w-64 rounded border border-gray-200 bg-white px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200 dark:placeholder-gray-500"
      />
      <label className={TOGGLE}>
        <input type="checkbox" checked={onlyMine} onChange={e => onOnlyMine(e.target.checked)} />
        Only mine
      </label>
      <label className={TOGGLE} title="Includes matrices with no open on record">
        <input type="checkbox" checked={onlyUnused} onChange={e => onOnlyUnused(e.target.checked)} />
        Not opened in {UNUSED_AFTER_DAYS} days
      </label>
      <label className={TOGGLE} title="Broken or empty">
        <input type="checkbox" checked={onlyProblems} onChange={e => onOnlyProblems(e.target.checked)} />
        Only with problems
      </label>
      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onCheck}
          disabled={checking}
          title="Check now whether every saved matrix still works. This also happens after each crawl."
          className="rounded border border-gray-200 px-3 py-1 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-60 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700/50"
        >
          {checking ? 'Checking…' : 'Check now'}
        </button>
        {selectedCount > 0 && (
          <button
            type="button"
            onClick={onDeleteSelected}
            className="rounded border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300 dark:hover:bg-red-900/40"
          >
            Delete selected ({selectedCount})
          </button>
        )}
      </div>
    </div>
  );
}

// Deleting, for one row or for the selection. Returns the two handlers the
// table and the controls call; both ask first and report what happened.
function useDeleteMatrices({ authFetch, dialog, reload, clearSelection }) {
  async function run(rows) {
    const failed = await deleteSavedMatrices(authFetch, rows.map(row => row.id));
    clearSelection();
    reload();
    if (failed > 0) dialog.alert(`Could not delete ${failed} of ${rows.length} matrices.`);
    else dialog.toast(rows.length === 1 ? `Deleted "${rows[0].name}"` : `Deleted ${rows.length} matrices`, { variant: 'success' });
  }

  async function deleteOne(row) {
    if (await confirmDeleteSavedMatrix(dialog, row)) await run([row]);
  }

  async function deleteMany(rows) {
    if (rows.length === 1) return deleteOne(rows[0]);
    const confirmed = await dialog.confirm({
      title: `Delete ${rows.length} saved matrices?`,
      message: bulkDeleteMessage(rows),
      confirmLabel: `Delete ${rows.length} matrices`,
      danger: true,
    });
    if (confirmed) await run(rows);
  }

  return { deleteOne, deleteMany };
}

// "Check now": run the check on every saved matrix, then show what it found.
function useCheckMatrices({ authFetch, dialog, reload }) {
  const [checking, setChecking] = useState(false);
  async function check() {
    setChecking(true);
    try {
      const summary = await sendJson(authFetch, '/api/matrix/saved-filters/check', { fallback: 'Could not check the saved matrices' });
      reload();
      dialog.toast(checkSummary(summary), { variant: summary.broken > 0 || summary.empty > 0 ? 'warning' : 'success' });
    } catch (err) {
      dialog.alert(err.message);
    } finally {
      setChecking(false);
    }
  }
  return { checking, check };
}

function OpenList({ onLoad, onNew }) {
  const { authFetch } = useAuth();
  const dialog = useDialog();
  const { data, loading, reload } = useFetch('/api/matrix/saved-filters', {
    authFetch,
    initialData: [],
    transform: rows => (Array.isArray(rows) ? rows : []),
  });
  const [search, setSearch] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyUnused, setOnlyUnused] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const all = data || [];
  const tooLargeNote = tooLargeDefaultNote(all);
  const rows = visibleMatrices(all, { search, onlyMine, onlyUnused, onlyProblems, sort });
  // Only what is on screen can be deleted: a row ticked and then searched away
  // must not go along with a "Delete selected" the analyst can no longer see.
  const selectedRows = rows.filter(row => selectedIds.has(row.id));
  const { deleteOne, deleteMany } = useDeleteMatrices({
    authFetch, dialog, reload, clearSelection: () => setSelectedIds(new Set()),
  });

  const { checking, check } = useCheckMatrices({ authFetch, dialog, reload });

  function toggle(id) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <section aria-labelledby="open-matrix-heading" className={CARD}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="open-matrix-heading" className="text-base font-semibold text-gray-800 dark:text-gray-200">Open a matrix</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">Pick a saved matrix, or start a new one.</p>
        </div>
        <button
          type="button"
          onClick={() => onNew?.()}
          className="px-4 py-2 rounded text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600"
        >
          New matrix
        </button>
      </div>
      {tooLargeNote && (
        <p role="status" className="mb-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          {tooLargeNote}
        </p>
      )}
      {loading && all.length === 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-400">Loading saved matrices…</p>
      )}
      {!loading && all.length === 0 && (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Nobody has saved a matrix yet. A matrix compares a chosen set of users or identities with a
          chosen set of resources — start a new one, and give it a name at the end to keep it.
        </p>
      )}
      {all.length > 0 && (
        <>
          <ListControls
            search={search}
            onSearch={setSearch}
            onlyMine={onlyMine}
            onOnlyMine={setOnlyMine}
            onlyUnused={onlyUnused}
            onOnlyUnused={setOnlyUnused}
            onlyProblems={onlyProblems}
            onOnlyProblems={setOnlyProblems}
            checking={checking}
            onCheck={check}
            selectedCount={selectedRows.length}
            onDeleteSelected={() => deleteMany(selectedRows)}
          />
          {rows.length === 0 ? (
            <p className="text-sm text-gray-600 dark:text-gray-400">No saved matrix matches.</p>
          ) : (
            <SavedMatrixTable
              rows={rows}
              sort={sort}
              onSort={key => setSort(current => nextSort(current, key))}
              selectedIds={selectedIds}
              onToggle={toggle}
              onToggleAll={on => setSelectedIds(on ? new Set(rows.map(row => row.id)) : new Set())}
              onOpen={row => onLoad?.(...savedMatrixLoadArgs(row))}
              onDelete={deleteOne}
            />
          )}
        </>
      )}
    </section>
  );
}

export default function OpenMatrixList({ hasData, onLoad, onNew }) {
  // A share recipient never lands here without a matrix, and must not be shown
  // (or fetch) the org's saved matrices if they somehow did.
  if (useIsSharedView()) return null;
  if (hasData === false) return <NoData />;
  if (hasData === null) return null;
  return <OpenList onLoad={onLoad} onNew={onNew} />;
}
