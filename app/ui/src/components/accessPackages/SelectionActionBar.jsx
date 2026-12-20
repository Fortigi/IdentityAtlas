import Button from '@ui/components/ui/Button';
import { TagSelectionActions } from '@ui/components/tags/ListTagBar';

// Bulk-action bar shown when one or more business roles are selected: tag or
// untag them, or clear the selection.
export default function SelectionActionBar({ selectedCount, tagState, onClear }) {
  if (selectedCount === 0) return null;
  return (
    <div className="flex items-center gap-3 mb-3 p-2 bg-info/10 border border-info/30 rounded-lg text-sm">
      <span className="font-medium text-info">{selectedCount} selected</span>
      <div className="border-l border-info/30 h-5" />
      <TagSelectionActions tagState={tagState} />
      <Button variant="quiet" size="filter" className="ml-auto" onClick={onClear}>Clear selection</Button>
    </div>
  );
}
