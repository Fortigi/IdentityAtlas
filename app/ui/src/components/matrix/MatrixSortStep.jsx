// The Matrix wizard's "Group & sort columns" section (Layout step, #1202) —
// column order, plus whether the matrix OPENS with its first group folded into
// count columns. The trends & breakdown toggle moved to the Layout step's
// "Open with" section.
//
// Extracted from MatrixFilterWizard.jsx, which is over the file-size ceiling and
// may only shrink.

import { useEffect, useState } from 'react';
import { useAuth } from '@ui/auth/AuthGate';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { attributeLabel } from '@ui/utils/formatters';
import { FOLD_AUTO_THRESHOLD } from './MatrixFilterWizard.helpers';
import {
  attributeOptions, sortRows, autoFolds, foldOnLoadChecked,
  canAddSortRow, addSortRow, updateSortRow, removeSortRow, toggleDir,
} from './sortStepState';

export default function MatrixSortStep({
  sortAttributes, columns, onChange,
  foldOnLoad = 'auto', onFoldChange, assignmentCount = 0,
  sortHierarchy, onHierarchyChange,
}) {
  const { authFetch } = useAuth();
  // Any attribute can be sorted on, including ext.* extended attributes — the
  // matrix payload now carries extendedAttributes for the column sort.
  const options = attributeOptions(columns);
  const rows = sortRows(sortAttributes);
  const autoFold = autoFolds(assignmentCount);
  const foldChecked = foldOnLoadChecked(foldOnLoad, assignmentCount);
  const isHierarchy = !!sortHierarchy; // an object (even with empty contextId) = hierarchy mode

  // Manager-Hierarchy roots to sort by.
  const [ctxRoots, setCtxRoots] = useState(null);
  useEffect(() => {
    if (!isHierarchy || ctxRoots !== null) return;
    let cancelled = false;
    authFetch('/api/contexts?sourceAlgorithm=manager-hierarchy')
      .then(r => r.ok ? r.json() : { data: [] })
      .then(body => { if (!cancelled) setCtxRoots(Array.isArray(body.data) ? body.data : []); })
      .catch(() => { if (!cancelled) setCtxRoots([]); });
    return () => { cancelled = true; };
  }, [isHierarchy, ctxRoots, authFetch]);

  // Default to the first hierarchy once the list loads.
  useEffect(() => {
    if (isHierarchy && !sortHierarchy.contextId && Array.isArray(ctxRoots) && ctxRoots.length) {
      onHierarchyChange?.({ contextId: ctxRoots[0].id });
    }
  }, [isHierarchy, sortHierarchy, ctxRoots, onHierarchyChange]);

  const update = (i, patch) => onChange(updateSortRow(rows, i, patch));
  const remove = (i) => onChange(removeSortRow(rows, i));
  const add = () => onChange(addSortRow(rows, options));

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-text mb-1">Group &amp; sort columns</h3>
        <p className="text-xs text-text-muted">
          Order the columns by attributes, or by the Manager Hierarchy tree. The chosen levels appear as
          grouped header rows — click a header value to fold that group into a single count column.
        </p>
      </div>

      {/* Mode: attributes vs Manager Hierarchy */}
      <div className="flex gap-2">
        <Button
          variant={isHierarchy ? 'secondary' : 'selected'}
          onClick={() => onHierarchyChange?.(null)}
        >By attributes</Button>
        <Button
          variant={isHierarchy ? 'selected' : 'secondary'}
          onClick={() => onHierarchyChange?.({ contextId: '' })}
        >By Manager Hierarchy</Button>
      </div>

      {isHierarchy ? (
        <div>
          <label className="block text-xs font-medium text-text mb-1">Hierarchy</label>
          {ctxRoots === null ? (
            <p className="text-xs text-text-muted">Loading hierarchies…</p>
          ) : ctxRoots.length === 0 ? (
            <p className="text-xs text-warning">No Manager Hierarchy context found — run the manager-hierarchy plugin first.</p>
          ) : (
            <select
              value={sortHierarchy.contextId || ''}
              onChange={e => onHierarchyChange?.({ contextId: e.target.value })}
              className={inputClass('md', 'w-full max-w-md')}
            >
              <option value="">Select a hierarchy…</option>
              {ctxRoots.map(c => <option key={c.id} value={c.id}>{c.displayName} ({c.totalMemberCount})</option>)}
            </select>
          )}
          <p className="mt-1 text-2xs text-text-muted">
            Columns are sorted by each subject's place in the org tree. Start folded at the top level, then
            unfold a group to reveal the next level — down to individual people.
          </p>
        </div>
      ) : (
        <>
          {rows.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-2xs text-text-muted w-12">{i === 0 ? 'Sort by' : 'then by'}</span>
              <select
                value={r.attribute}
                onChange={e => update(i, { attribute: e.target.value })}
                className={inputClass('md', 'flex-1 max-w-xs')}
              >
                {/* Option TEXT is the display name; option VALUE stays the stored
                    key (`ext.extension_<appId>_sfTeamID`) so the sort still
                    addresses the real attribute — labels only, never keys (#872). */}
                {!options.includes(r.attribute) && <option value={r.attribute}>{attributeLabel(r.attribute) || r.attribute}</option>}
                {options.map(o => <option key={o} value={o}>{attributeLabel(o) || o}</option>)}
              </select>
              <Button
                variant="secondary"
                onClick={() => update(i, { dir: toggleDir(r.dir) })}
                title="Toggle ascending / descending"
              >{r.dir === 'asc' ? 'A→Z' : 'Z→A'}</Button>
              {rows.length > 1 && (
                <Button variant="quietDanger" size="icon" onClick={() => remove(i)} title="Remove">×</Button>
              )}
            </div>
          ))}
          {canAddSortRow(rows, options) && (
            <Button variant="link" size="sm" onClick={add}>
              + Add attribute
            </Button>
          )}
        </>
      )}

      {/* Whether the matrix opens folded is a property of the matrix, so it is
          saved and shared with it. A hierarchy sort opens at its top level instead. */}
      {!isHierarchy && (
        <div className="mt-3 pt-3 border-t border-border">
          <OpenWithToggle checked={foldChecked} onChange={(v) => onFoldChange?.(v)}>
            Open with the first group folded into count columns
            {foldOnLoad === 'auto' && (
              <span className="text-text-muted"> — auto ({autoFold ? 'on' : 'off'}: {assignmentCount.toLocaleString()} assignments, folds at {FOLD_AUTO_THRESHOLD.toLocaleString()}+ to keep rendering fast)</span>
            )}
          </OpenWithToggle>
        </div>
      )}
    </div>
  );
}

// One "how this matrix opens" checkbox: a real <label>, so the box is reachable
// by the text next to it.
function OpenWithToggle({ checked, onChange, children }) {
  return (
    <label className="flex items-start gap-2 text-xs text-text cursor-pointer">
      <input
        type="checkbox"
        className="mt-0.5 accent-primary"
        checked={checked}
        onChange={e => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}
