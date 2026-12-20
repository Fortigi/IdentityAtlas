import { useState, useMemo } from 'react';
import Button from './ui/Button';

/**
 * Reusable pill-based filter bar.
 * Renders inline elements (React Fragment) — place inside a flex container.
 *
 * Props:
 *   label          – Section label (e.g. "User Filters:", "Filters:")
 *   filterFields   – [{key, label}] available fields
 *   activeFilters  – [{field, value}] ALL active filters. Every one of them gets
 *                    a pill: a filter on a field missing from `filterFields` is
 *                    still filtering the table, so hiding its pill would leave
 *                    the user unable to see or clear it (issue #943). It falls
 *                    back to the raw field key as its label.
 *   getOptionsForField(fieldKey) → string[]
 *   onAddFilter(field, value)
 *   onRemoveFilter(field)
 *   loading        – (optional) true while filter columns are being fetched
 */
export default function FilterBar({
  label,
  filterFields,
  activeFilters,
  getOptionsForField,
  onAddFilter,
  onRemoveFilter,
  loading = false,
}) {
  const [adding, setAdding] = useState(false);
  const [selectedField, setSelectedField] = useState('');

  // Fields not yet used as active filters
  const availableFields = useMemo(() => {
    const used = new Set(activeFilters.map(f => f.field));
    return filterFields.filter(f => !used.has(f.key));
  }, [filterFields, activeFilters]);

  const newFilterOptions = useMemo(() => {
    if (!selectedField) return [];
    return getOptionsForField(selectedField);
  }, [selectedField, getOptionsForField]);

  // Options for an ACTIVE pill, guaranteed to contain the value that filter is
  // actually applying. A controlled <select> whose value matches no <option>
  // keeps selectedIndex 0, so the browser silently displays the first option —
  // the pill then names a different value than the one filtering the table
  // (issue #943). This happens whenever the value is newer than the discovered
  // options, e.g. a tag created and assigned in the current session.
  const optionsForActive = (field, value) => {
    const options = getOptionsForField(field) || [];
    if (!value || options.includes(value)) return options;
    return [value, ...options];
  };

  const handleAddValue = (value) => {
    if (selectedField && value) onAddFilter(selectedField, value);
    setAdding(false);
    setSelectedField('');
  };

  const handleClearAll = () => {
    activeFilters.forEach(af => onRemoveFilter(af.field));
  };

  return (
    <>
      <span className="font-medium text-text">{label}</span>

      {/* Active filter pills */}
      {activeFilters.map(af => {
        const field = filterFields.find(f => f.key === af.field);
        return (
          <span
            key={af.field}
            className="inline-flex items-center gap-1 px-2 py-1 bg-info/10 border border-info/30 rounded text-xs"
          >
            <span className="font-medium text-info">{field?.label || af.field}:</span>
            <select
              value={af.value}
              onChange={e => onAddFilter(af.field, e.target.value)}
              className="bg-transparent border-none text-info text-xs font-medium cursor-pointer p-0 pr-4"
            >
              {optionsForActive(af.field, af.value).map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
            <button
              onClick={() => onRemoveFilter(af.field)}
              className="text-info hover:opacity-80 font-bold ml-0.5"
              title="Remove filter"
            >
              &times;
            </button>
          </span>
        );
      })}

      {/* Add filter inline selector */}
      {adding ? (
        <span className="inline-flex items-center gap-1 px-2 py-1 bg-surface-raised border border-border rounded text-xs">
          <select
            autoFocus
            value={selectedField}
            onChange={e => setSelectedField(e.target.value)}
            className="bg-transparent border-none text-xs text-text p-0 pr-4"
          >
            <option value="">Select field...</option>
            {availableFields.map(f => (
              <option key={f.key} value={f.key}>{f.label}</option>
            ))}
          </select>
          {selectedField && (
            <>
              <span className="text-text-muted">=</span>
              <select
                value=""
                onChange={e => handleAddValue(e.target.value)}
                className="bg-transparent border-none text-xs text-text p-0 pr-4"
              >
                <option value="">Select value...</option>
                {newFilterOptions.map(v => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </>
          )}
          <button
            onClick={() => { setAdding(false); setSelectedField(''); }}
            className="text-text-muted hover:text-text font-bold"
          >
            &times;
          </button>
        </span>
      ) : loading && filterFields.length === 0 ? (
        <span className="inline-flex items-center gap-1.5 px-2 py-1 text-xs text-text-muted">
          <svg className="animate-spin h-3 w-3" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          Loading filters...
        </span>
      ) : (
        availableFields.length > 0 && (
          <Button variant="dashedInfo" size="filter" onClick={() => setAdding(true)}>+ Add filter</Button>
        )
      )}

      {activeFilters.length > 1 && (
        <Button variant="quiet" size="filter" onClick={handleClearAll} title="Clear all filters">Clear all</Button>
      )}
    </>
  );
}
