import IncludeDeletedToggle from '@ui/components/IncludeDeletedToggle';
import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';
import { ACCESS_FILTERS, WAYS } from '@ui/components/businessRoles/accessModel';


// Search box + how-gained-or-lost filter + "Include deleted" + "Clear all" (shown only when filtering);
// on the right "Import owners" (when allowed) and the Columns button (`columnPicker`).
export default function AccessPackagesFilterBar({
  search, setSearch, typeFilter, setTypeFilter, includeDeleted, setIncludeDeleted, hasAnyFilter, onClearAll, onImportOwners, columnPicker,
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">
      <input
        type="text"
        value={search}
        onChange={e => setSearch(e.target.value)}
        aria-label="Search business roles by name or role portfolio"
        placeholder="Search by name or role portfolio..."
        className={inputClass('sm', 'w-56')}
      />
      <select
        aria-label="Filter by how the role is gained or lost"
        value={typeFilter || ''}
        onChange={e => setTypeFilter(e.target.value || null)}
        className={inputClass('sm')}
      >
        <option value="">All types</option>
        {ACCESS_FILTERS.map(({ label, direction, ways }) => (
          <optgroup key={direction} label={label}>
            {ways.map(way => <option key={way} value={`${direction}:${way}`}>{WAYS[direction][way].label}</option>)}
          </optgroup>
        ))}
      </select>
      <IncludeDeletedToggle checked={includeDeleted} onChange={setIncludeDeleted} noun="business roles" />
      {hasAnyFilter && (
        <>
          <div className="border-l border-border h-5 mx-1" />
          <Button variant="secondary" size="filter" onClick={onClearAll}>Clear all</Button>
        </>
      )}
      <div className="ml-auto flex items-center gap-2">
        {onImportOwners && (
          <Button variant="secondary" size="filter" onClick={onImportOwners}>Import owners</Button>
        )}
        {columnPicker}
      </div>
    </div>
  );
}
