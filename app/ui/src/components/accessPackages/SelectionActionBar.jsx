import { TagSelectionActions } from '@ui/components/tags/ListTagBar';

// Bulk-action bar shown when one or more business roles are selected: tag or
// untag them, or clear the selection.
export default function SelectionActionBar({ selectedCount, tagState, onClear }) {
  if (selectedCount === 0) return null;
  return (
    <div className="flex items-center gap-3 mb-3 p-2 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 rounded-lg text-sm">
      <span className="font-medium text-blue-700 dark:text-blue-300">{selectedCount} selected</span>
      <div className="border-l border-blue-200 dark:border-blue-700 h-5" />
      <TagSelectionActions tagState={tagState} />
      <button
        onClick={onClear}
        className="px-2 py-1 rounded text-xs text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 ml-auto"
      >
        Clear selection
      </button>
    </div>
  );
}
