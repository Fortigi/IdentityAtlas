import Button from '@ui/components/ui/Button';
import { inputClass } from '@ui/components/ui/inputStyles';

// Bulk-action bar shown when one or more business roles are selected: assign or
// remove a category, or clear the selection.
export default function SelectionActionBar({
  selectedCount, categories, actionCategory, setActionCategory, onAssign, onRemove, onClear, busy,
}) {
  if (selectedCount === 0) return null;
  return (
    <div className="flex items-center gap-3 mb-3 p-2 bg-info/10 border border-info/30 rounded-lg text-sm">
      <span className="font-medium text-info">{selectedCount} selected</span>
      <div className="border-l border-info/30 h-5" />
      <select
        aria-label="Assign category to selected"
        value={actionCategory}
        onChange={e => setActionCategory(e.target.value)}
        className={inputClass('md')}
      >
        <option value="">Select category...</option>
        {categories.map(c => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
      <Button size="action" disabled={!actionCategory || busy} onClick={onAssign}>Set Category</Button>
      <Button variant="danger" size="action" disabled={busy} onClick={onRemove}>Remove Category</Button>
      <Button variant="quiet" size="filter" className="ml-auto" onClick={onClear}>Clear selection</Button>
    </div>
  );
}
